import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser, ROLE_CODES, formatDateISO, generateCode } from '../../common/constants';

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private roleToRequestorType(roleCode: string): 'PATIENT' | 'DOCTOR' | 'RECEPTIONIST' | 'SYSTEM' {
    if (roleCode === ROLE_CODES.PATIENT) return 'PATIENT';
    if (roleCode === ROLE_CODES.DOCTOR) return 'DOCTOR';
    if (roleCode === ROLE_CODES.RECEPTIONIST) return 'RECEPTIONIST';
    return 'SYSTEM';
  }

  // ==================== FR09: QUẢN LÝ YÊU CẦU TÁI KHÁM (QT01) ====================
  async listFollowupRequests(
    actor: AuthUser,
    query: { status?: string; branchId?: string; doctorId?: string; search?: string; onlyNeedsSupport?: boolean },
  ) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (actor.roleCode === ROLE_CODES.PATIENT) {
      wheres.push(`fr.patient_id = $${p++}`);
      params.push(actor.patientId);
    } else if (actor.roleCode === ROLE_CODES.DOCTOR) {
      wheres.push(`fr.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER || actor.roleCode === ROLE_CODES.RECEPTIONIST) {
      wheres.push(`fr.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`fr.branch_id = $${p++}`);
      params.push(query.branchId);
    }

    if (query.status) {
      wheres.push(`fr.status = $${p++}`);
      params.push(query.status);
    }
    if (query.doctorId) {
      wheres.push(`fr.doctor_id = $${p++}`);
      params.push(query.doctorId);
    }
    if (query.onlyNeedsSupport) {
      wheres.push(`fr.needs_reception_support = true`);
    }
    if (query.search) {
      wheres.push(`(fr.request_code ILIKE $${p} OR pat.full_name ILIKE $${p} OR pat.phone ILIKE $${p})`);
      params.push(`%${query.search.trim()}%`);
      p++;
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT fr.*, TO_CHAR(fr.expected_date, 'YYYY-MM-DD') AS expected_date_str,
              pat.full_name AS patient_name, pat.phone AS patient_phone, pat.email AS patient_email, pat.patient_code,
              b.name AS branch_name, b.code AS branch_code,
              u.full_name AS doctor_name, d.specialty,
              s.name AS service_name, s.default_duration_min,
              (SELECT a.appointment_code FROM appointments a
               WHERE a.request_id = fr.id AND a.status IN ('BOOKED', 'CONFIRMED') LIMIT 1) AS active_appointment_code,
              (SELECT a.id FROM appointments a
               WHERE a.request_id = fr.id AND a.status IN ('BOOKED', 'CONFIRMED') LIMIT 1) AS active_appointment_id,
              (fr.status = 'IN_PROGRESS' AND fr.expected_date < CURRENT_DATE) AS is_overdue
       FROM followup_requests fr
       JOIN patients pat ON pat.id = fr.patient_id
       JOIN branches b ON b.id = fr.branch_id
       JOIN doctors d ON d.id = fr.doctor_id
       JOIN users u ON u.id = d.user_id
       JOIN services s ON s.id = fr.service_id
       ${whereSql}
       ORDER BY fr.created_at DESC`,
      params,
    );
    return res.rows;
  }

  async createFollowupRequest(
    actor: AuthUser,
    dto: {
      patientId: string;
      serviceId: string;
      expectedDate: string;
      allowedOffsetDays?: number;
      clinicalNote?: string;
      doctorId?: string;
      directBooking?: { branchId?: string; appointmentDate: string; timeSlotId: string };
    },
    ip?: string,
  ) {
    const todayStr = formatDateISO(new Date());
    // BR05: Ngày tái khám dự kiến phải lớn hơn ngày hiện tại
    if (!dto.expectedDate || dto.expectedDate <= todayStr) {
      throw new BadRequestException('Ngày tái khám dự kiến phải lớn hơn ngày hiện tại (BR05).');
    }

    const pat = (await this.db.query(`SELECT * FROM patients WHERE id = $1 AND is_active = true`, [dto.patientId])).rows[0];
    if (!pat) throw new NotFoundException('Không tìm thấy hồ sơ bệnh nhân.');

    // BR01: Bác sĩ chỉ tạo chỉ định cho bệnh nhân thuộc chi nhánh mình
    const docId = actor.roleCode === ROLE_CODES.DOCTOR ? actor.doctorId : dto.doctorId;
    if (!docId) throw new BadRequestException('Thiếu thông tin bác sĩ chỉ định.');
    const doc = (await this.db.query(`SELECT * FROM doctors WHERE id = $1 AND status = 'ACTIVE'`, [docId])).rows[0];
    if (!doc) throw new NotFoundException('Không tìm thấy bác sĩ đang hoạt động.');
    if (pat.branch_id !== doc.branch_id) {
      throw new ForbiddenException('Bệnh nhân không thuộc chi nhánh công tác của bác sĩ (BR01).');
    }

    // BR02: Kiểm tra dịch vụ đang hoạt động
    const svc = (await this.db.query(`SELECT * FROM services WHERE id = $1 AND is_active = true`, [dto.serviceId])).rows[0];
    if (!svc) throw new BadRequestException('Dịch vụ tái khám không tồn tại hoặc đã ngừng áp dụng (BR02).');

    const offset = Math.max(0, Number(dto.allowedOffsetDays ?? 3));

    // Kiểm tra xem bác sĩ có lịch làm việc trong khoảng [expectedDate - offset, expectedDate + offset] không (QT01-HĐ11)
    const schedCheck = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM doctor_schedules
       WHERE doctor_id = $1 AND is_day_off = false
         AND work_date BETWEEN ($2::date - ($3 || ' days')::interval) AND ($2::date + ($3 || ' days')::interval)`,
      [doc.id, dto.expectedDate, offset],
    );
    const needsSupport = Number(schedCheck.rows[0]?.cnt || 0) === 0;

    const reqCode = generateCode('YC');
    let autoCreatedWebAccount = false;

    const created = await this.db.transaction(async (tx) => {
      // QT01-HĐ6: Hệ thống tự động khởi tạo tài khoản Web cho bệnh nhân nếu chưa có
      if (!pat.user_id) {
        const acctEmail = pat.email || `${pat.phone}@patient.nhakhoasing.vn`;
        const existU = await tx.query(`SELECT id FROM users WHERE LOWER(email) = $1 OR phone = $2`, [acctEmail, pat.phone]);
        let uid: string;
        if (existU.rows.length > 0) {
          uid = existU.rows[0].id;
        } else {
          const roleRow = (await tx.query(`SELECT id FROM roles WHERE code = 'PATIENT'`)).rows[0];
          const hash = await bcrypt.hash('Sing@2026', 10);
          const uRes = await tx.query(
            `INSERT INTO users (role_id, branch_id, full_name, email, phone, password_hash, status)
             VALUES ($1, NULL, $2, $3, $4, $5, 'ACTIVE') RETURNING id`,
            [roleRow.id, pat.full_name, acctEmail, pat.phone, hash],
          );
          uid = uRes.rows[0].id;
          autoCreatedWebAccount = true;
        }
        await tx.query(`UPDATE patients SET user_id = $1 WHERE id = $2`, [uid, pat.id]);
      }

      const r = await tx.query(
        `INSERT INTO followup_requests
         (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, needs_reception_support, created_by)
         VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, 'IN_PROGRESS', $9, $10)
         RETURNING *`,
        [
          reqCode,
          pat.id,
          doc.branch_id,
          doc.id,
          svc.id,
          dto.expectedDate,
          offset,
          dto.clinicalNote || null,
          needsSupport,
          actor.userId,
        ],
      );
      const fr = r.rows[0];

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: doc.branch_id,
          action: 'CREATE_REQUEST',
          entityName: 'followup_requests',
          entityId: fr.id,
          afterData: { request_code: reqCode, expected_date: dto.expectedDate, needs_reception_support: needsSupport, autoCreatedWebAccount },
          ipAddress: ip,
        },
        tx,
      );
      return fr;
    });

    // Nếu Bác sĩ đặt lịch trực tiếp tại ghế khám (QT01 — UC-11)
    let bookedAppt: any = null;
    if (dto.directBooking?.appointmentDate && dto.directBooking?.timeSlotId) {
      bookedAppt = await this.bookAppointment(
        actor,
        {
          requestId: created.id,
          branchId: dto.directBooking.branchId || doc.branch_id,
          doctorId: doc.id,
          appointmentDate: dto.directBooking.appointmentDate,
          timeSlotId: dto.directBooking.timeSlotId,
        },
        ip,
      );
    } else if (pat.email) {
      // Gửi Email thông báo tạo yêu cầu (tách rời transaction — BR11)
      await this.notifications.enqueueAndSend({
        requestId: created.id,
        recipientEmail: pat.email,
        notificationType: 'REQUEST_CREATED',
        subject: `[Nha khoa Sing] Chỉ định tái khám mới — ${reqCode}`,
        bodyPreview: `Kính chào ${pat.full_name}, bác sĩ đã tạo chỉ định tái khám dịch vụ "${svc.name}" (dự kiến ${dto.expectedDate}). Vui lòng đăng nhập Website Nha khoa Sing để chọn khung giờ phù hợp.`,
      });
    }

    return {
      request: created,
      appointment: bookedAppt,
      autoCreatedWebAccount,
      needsReceptionSupport: needsSupport,
      warning: needsSupport
        ? 'Bác sĩ không có lịch làm việc trong khoảng ngày dự kiến — đã tự động gắn cờ ưu tiên cho lễ tân hỗ trợ sắp xếp (QT01-HĐ11).'
        : null,
    };
  }

  async updateFollowupRequest(
    actor: AuthUser,
    id: string,
    dto: { expectedDate?: string; allowedOffsetDays?: number; clinicalNote?: string; status?: 'CANCELLED' | 'REJECTED'; needsReceptionSupport?: boolean },
    ip?: string,
  ) {
    const existing = (await this.db.query(`SELECT * FROM followup_requests WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy yêu cầu tái khám.');

    // Bệnh nhân chỉ được bấm bật cờ "Cần lễ tân hỗ trợ" trên yêu cầu của mình
    if (actor.roleCode === ROLE_CODES.PATIENT) {
      if (existing.patient_id !== actor.patientId) throw new ForbiddenException('Không có quyền thao tác yêu cầu của người khác.');
      if (dto.needsReceptionSupport !== undefined) {
        const r = await this.db.query(
          `UPDATE followup_requests SET needs_reception_support = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
          [Boolean(dto.needsReceptionSupport), id],
        );
        return r.rows[0];
      }
      throw new ForbiddenException('Bệnh nhân không có quyền sửa nội dung chỉ định chuyên môn (BR05).');
    }

    // BR05: Chỉ đúng bác sĩ đã tạo chỉ định (hoặc Admin) mới được sửa/hủy chỉ định chuyên môn
    if (actor.roleCode === ROLE_CODES.DOCTOR && existing.doctor_id !== actor.doctorId) {
      throw new ForbiddenException('Chỉ bác sĩ đã tạo chỉ định mới có quyền sửa/hủy chỉ định này (BR05).');
    }
    if (actor.roleCode !== ROLE_CODES.DOCTOR && actor.roleCode !== ROLE_CODES.ADMIN) {
      throw new ForbiddenException('Chỉ bác sĩ chỉ định mới có quyền sửa nội dung chuyên môn (BR05).');
    }
    if (existing.status === 'COMPLETED') {
      throw new BadRequestException('Không thể chỉnh sửa yêu cầu tái khám đã hoàn thành (BR08).');
    }

    // UC-09 ngoại lệ: Nếu đang SCHEDULED thì yêu cầu hủy lịch hẹn trước khi hủy/từ chối yêu cầu
    if ((dto.status === 'CANCELLED' || dto.status === 'REJECTED') && existing.status === 'SCHEDULED') {
      throw new BadRequestException('Yêu cầu đang có lịch hẹn hiệu lực (Đã đặt lịch). Vui lòng hủy lịch hẹn trước khi hủy yêu cầu (BR08).');
    }

    const nextDate = dto.expectedDate || formatDateISO(new Date(existing.expected_date));
    if (dto.expectedDate && dto.expectedDate <= formatDateISO(new Date())) {
      throw new BadRequestException('Ngày tái khám dự kiến phải lớn hơn ngày hiện tại (BR05).');
    }

    const r = await this.db.query(
      `UPDATE followup_requests
       SET expected_date = $1::date,
           allowed_offset_days = $2,
           clinical_note = $3,
           status = $4,
           needs_reception_support = $5,
           updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [
        nextDate,
        dto.allowedOffsetDays !== undefined ? Number(dto.allowedOffsetDays) : existing.allowed_offset_days,
        dto.clinicalNote !== undefined ? dto.clinicalNote : existing.clinical_note,
        dto.status || existing.status,
        dto.needsReceptionSupport !== undefined ? dto.needsReceptionSupport : existing.needs_reception_support,
        id,
      ],
    );

    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: existing.branch_id,
      action: dto.status ? `REQUEST_${dto.status}` : 'UPDATE_REQUEST',
      entityName: 'followup_requests',
      entityId: id,
      beforeData: existing,
      afterData: r.rows[0],
      ipAddress: ip,
    });
    return r.rows[0];
  }

  // ==================== FR11 & FR12: LỊCH HẸN TÁI KHÁM (ACID BR06, BR07, BR09) ====================
  async listAppointments(
    actor: AuthUser,
    query: { branchId?: string; doctorId?: string; status?: string; date?: string; fromDate?: string; toDate?: string; search?: string },
  ) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (actor.roleCode === ROLE_CODES.PATIENT) {
      wheres.push(`a.patient_id = $${p++}`);
      params.push(actor.patientId);
    } else if (actor.roleCode === ROLE_CODES.DOCTOR) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(actor.branchId);
      if (query.doctorId) {
        wheres.push(`a.doctor_id = $${p++}`);
        params.push(query.doctorId);
      }
    } else if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER || actor.roleCode === ROLE_CODES.RECEPTIONIST) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(query.branchId);
    }

    if (query.doctorId && actor.roleCode !== ROLE_CODES.DOCTOR) {
      wheres.push(`a.doctor_id = $${p++}`);
      params.push(query.doctorId);
    }
    if (query.status) {
      wheres.push(`a.status = $${p++}`);
      params.push(query.status);
    }
    if (query.date) {
      wheres.push(`a.appointment_date = $${p++}::date`);
      params.push(query.date);
    }
    if (query.fromDate) {
      wheres.push(`a.appointment_date >= $${p++}::date`);
      params.push(query.fromDate);
    }
    if (query.toDate) {
      wheres.push(`a.appointment_date <= $${p++}::date`);
      params.push(query.toDate);
    }
    if (query.search) {
      wheres.push(`(a.appointment_code ILIKE $${p} OR pat.full_name ILIKE $${p} OR pat.phone ILIKE $${p} OR fr.request_code ILIKE $${p})`);
      params.push(`%${query.search.trim()}%`);
      p++;
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT a.*,
              TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date_str,
              TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
              TO_CHAR(a.end_time, 'HH24:MI') AS end_time_str,
              pat.full_name AS patient_name, pat.phone AS patient_phone, pat.email AS patient_email, pat.patient_code,
              b.name AS branch_name, b.code AS branch_code,
              u.full_name AS doctor_name, d.specialty,
              fr.request_code, TO_CHAR(fr.expected_date, 'YYYY-MM-DD') AS expected_date_str, fr.allowed_offset_days,
              s.name AS service_name,
              ts.slot_code
       FROM appointments a
       JOIN patients pat ON pat.id = a.patient_id
       JOIN branches b ON b.id = a.branch_id
       JOIN followup_requests fr ON fr.id = a.request_id
       JOIN services s ON s.id = fr.service_id
       JOIN time_slots ts ON ts.id = a.time_slot_id
       LEFT JOIN doctors d ON d.id = a.doctor_id
       LEFT JOIN users u ON u.id = d.user_id
       ${whereSql}
       ORDER BY a.appointment_date DESC, a.start_time ASC`,
      params,
    );
    return res.rows;
  }

  async bookAppointment(
    actor: AuthUser,
    dto: {
      requestId: string;
      branchId: string;
      doctorId?: string | null;
      appointmentDate: string;
      timeSlotId: string;
      isSameDayWalkin?: boolean;
    },
    ip?: string,
  ) {
    if (!dto.requestId || !dto.branchId || !dto.appointmentDate || !dto.timeSlotId) {
      throw new BadRequestException('Thiếu thông tin bắt buộc để đặt lịch tái khám.');
    }

    const apptCode = generateCode('LH');
    let emailInfo: { email: string | null; patientName: string; branchName: string; startTime: string } = {
      email: null,
      patientName: '',
      branchName: '',
      startTime: '',
    };

    try {
      const created = await this.db.transaction(async (tx) => {
        // 1. Khóa dòng yêu cầu tái khám (SELECT ... FOR UPDATE — ADR-006)
        const reqRes = await tx.query(
          `SELECT fr.*, pat.full_name AS patient_name, pat.email AS patient_email
           FROM followup_requests fr
           JOIN patients pat ON pat.id = fr.patient_id
           WHERE fr.id = $1 FOR UPDATE OF fr`,
          [dto.requestId],
        );
        const fr = reqRes.rows[0];
        if (!fr) throw new NotFoundException('Không tìm thấy yêu cầu tái khám.');

        if (actor.roleCode === ROLE_CODES.PATIENT && fr.patient_id !== actor.patientId) {
          throw new ForbiddenException('Bạn không có quyền đặt lịch cho yêu cầu của bệnh nhân khác.');
        }

        if (fr.status !== 'IN_PROGRESS') {
          throw new ConflictException(
            `Yêu cầu tái khám đang ở trạng thái "${fr.status}", không thể đặt thêm lịch hẹn hiệu lực (BR06).`,
          );
        }

        // Kiểm tra slot thuộc đúng chi nhánh & đang hoạt động
        const slotRes = await tx.query(
          `SELECT ts.*, b.name AS branch_name FROM time_slots ts JOIN branches b ON b.id = ts.branch_id
           WHERE ts.id = $1 AND ts.branch_id = $2 AND ts.is_active = true`,
          [dto.timeSlotId, dto.branchId],
        );
        const slot = slotRes.rows[0];
        if (!slot) throw new BadRequestException('Khung giờ không hợp lệ hoặc không thuộc chi nhánh đã chọn.');

        const stStr = String(slot.start_time).slice(0, 5);
        const etStr = String(slot.end_time).slice(0, 5);

        // Nếu có chỉ định bác sĩ -> kiểm tra bác sĩ thuộc chi nhánh & không nghỉ & nằm trong giờ làm (BR06)
        if (dto.doctorId) {
          const docRes = await tx.query(
            `SELECT d.*, ds.is_day_off, TO_CHAR(ds.start_time, 'HH24:MI') AS ds_start, TO_CHAR(ds.end_time, 'HH24:MI') AS ds_end
             FROM doctors d
             LEFT JOIN doctor_schedules ds ON ds.doctor_id = d.id AND ds.work_date = $2::date
             WHERE d.id = $1 AND d.status = 'ACTIVE'`,
            [dto.doctorId, dto.appointmentDate],
          );
          const doc = docRes.rows[0];
          if (!doc) throw new BadRequestException('Bác sĩ không tồn tại hoặc đã ngừng công tác.');
          if (doc.branch_id !== dto.branchId) {
            throw new BadRequestException('Bác sĩ không thuộc chi nhánh đã chọn (BR01).');
          }
          if (!doc.ds_start || doc.is_day_off) {
            throw new ConflictException('Bác sĩ nghỉ hoặc chưa có lịch làm việc vào ngày này (BR06).');
          }
          if (stStr < doc.ds_start || etStr > doc.ds_end) {
            throw new ConflictException('Khung giờ nằm ngoài ca làm việc của bác sĩ (BR06).');
          }
        }

        // Thực thi INSERT nguyên tử — 3 Partial Unique Indexes tự động chặn 100% Race Condition (BR06)!
        const initialStatus = dto.doctorId ? 'CONFIRMED' : 'BOOKED';
        const ins = await tx.query(
          `INSERT INTO appointments
           (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::time, $9::time, $10, $11)
           RETURNING *`,
          [
            apptCode,
            fr.id,
            fr.patient_id,
            dto.branchId,
            dto.doctorId || null,
            slot.id,
            dto.appointmentDate,
            stStr,
            etStr,
            initialStatus,
            actor.userId,
          ],
        );
        const appt = ins.rows[0];

        // Chuyển trạng thái yêu cầu sang SCHEDULED trong cùng transaction (BR08)
        await tx.query(
          `UPDATE followup_requests SET status = 'SCHEDULED', needs_reception_support = false, updated_at = NOW() WHERE id = $1`,
          [fr.id],
        );

        await tx.query(
          `INSERT INTO appointment_histories (appointment_id, action_type, new_data, reason, requested_by_type, performed_by)
           VALUES ($1, 'CREATE', $2, $3, $4, $5)`,
          [
            appt.id,
            JSON.stringify({ branchId: dto.branchId, doctorId: dto.doctorId || null, appointmentDate: dto.appointmentDate, startTime: stStr }),
            dto.isSameDayWalkin ? 'Lễ tân đặt thay lịch trong ngày (BR18)' : 'Đặt lịch tái khám mới',
            this.roleToRequestorType(actor.roleCode),
            actor.userId,
          ],
        );

        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: dto.branchId,
            action: 'BOOK_APPT',
            entityName: 'appointments',
            entityId: appt.id,
            afterData: { appointment_code: apptCode, request_id: fr.id, doctor_id: dto.doctorId || null, date: dto.appointmentDate, start_time: stStr },
            ipAddress: ip,
          },
          tx,
        );

        emailInfo = {
          email: fr.patient_email,
          patientName: fr.patient_name,
          branchName: slot.branch_name,
          startTime: stStr,
        };
        return appt;
      });

      // Gửi Email xác nhận bất đồng bộ sau khi commit (BR11, ADR-008)
      if (emailInfo.email) {
        await this.notifications.enqueueAndSend({
          appointmentId: created.id,
          requestId: dto.requestId,
          recipientEmail: emailInfo.email,
          notificationType: 'BOOKING_CONFIRMED',
          subject: `[Nha khoa Sing] Xác nhận lịch hẹn tái khám — ${apptCode}`,
          bodyPreview: `Kính chào ${emailInfo.patientName}, lịch tái khám mã ${apptCode} đã được xác nhận lúc ${emailInfo.startTime} ngày ${dto.appointmentDate} tại ${emailInfo.branchName}.`,
        });
      }

      return created;
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException(
          'Khung giờ vừa được người khác đặt trước hoặc bệnh nhân/yêu cầu đã có lịch hẹn trùng khung giờ (BR06). Vui lòng tải lại danh sách khung giờ trống.',
        );
      }
      throw e;
    }
  }

  async rescheduleAppointment(
    actor: AuthUser,
    id: string,
    dto: {
      branchId?: string;
      doctorId?: string | null;
      appointmentDate: string;
      timeSlotId: string;
      reason?: string;
      doctorApprovedOutsideRange?: boolean;
      exemptRescheduleLimit?: boolean;
    },
    ip?: string,
  ) {
    let emailInfo: { email: string | null; patientName: string; code: string; startTime: string; branchName: string } = {
      email: null,
      patientName: '',
      code: '',
      startTime: '',
      branchName: '',
    };

    try {
      const updated = await this.db.transaction(async (tx) => {
        const res = await tx.query(
          `SELECT a.*, pat.full_name AS patient_name, pat.email AS patient_email,
                  fr.expected_date, fr.allowed_offset_days
           FROM appointments a
           JOIN patients pat ON pat.id = a.patient_id
           JOIN followup_requests fr ON fr.id = a.request_id
           WHERE a.id = $1 FOR UPDATE OF a`,
          [id],
        );
        const appt = res.rows[0];
        if (!appt) throw new NotFoundException('Không tìm thấy lịch hẹn.');
        if (!['BOOKED', 'CONFIRMED'].includes(appt.status)) {
          throw new BadRequestException('Chỉ được đổi lịch hẹn đang ở trạng thái Đã đặt hoặc Đã xác nhận.');
        }

        const isPatient = actor.roleCode === ROLE_CODES.PATIENT;
        if (isPatient && appt.patient_id !== actor.patientId) {
          throw new ForbiddenException('Không có quyền đổi lịch hẹn của bệnh nhân khác.');
        }
        if (
          (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.DOCTOR) &&
          appt.branch_id !== actor.branchId
        ) {
          throw new ForbiddenException('Không có quyền đổi lịch hẹn thuộc chi nhánh khác (BR01).');
        }

        // BR07: Kiểm tra >= 24h & tối đa 2 lần đổi đối với Bệnh nhân
        if (isPatient && !dto.exemptRescheduleLimit) {
          const apptDateTime = new Date(`${formatDateISO(new Date(appt.appointment_date))}T${String(appt.start_time).slice(0, 8)}`);
          const diffHours = (apptDateTime.getTime() - Date.now()) / 3600_000;
          if (diffHours < 24) {
            throw new BadRequestException('Bệnh nhân chỉ được phép đổi lịch trước giờ hẹn tối thiểu 24 giờ (BR07). Vui lòng liên hệ lễ tân để được hỗ trợ.');
          }
          if (Number(appt.reschedule_count || 0) >= 2) {
            throw new BadRequestException('Lịch hẹn đã đạt giới hạn đổi lịch tối đa 2 lần (BR07).');
          }
        }

        if (actor.roleCode === ROLE_CODES.DOCTOR && !(dto.reason || '').trim()) {
          throw new BadRequestException('Bác sĩ chủ động đổi lịch bắt buộc nhập lý do (QT03).');
        }

        // Kiểm tra ngoài khoảng chỉ định tái khám (QT03)
        const expMs = new Date(formatDateISO(new Date(appt.expected_date))).getTime();
        const newMs = new Date(dto.appointmentDate).getTime();
        const diffDays = Math.abs(Math.round((newMs - expMs) / 86400_000));
        const outsideRange = diffDays > Number(appt.allowed_offset_days || 3);
        if (outsideRange && isPatient && !dto.doctorApprovedOutsideRange) {
          throw new BadRequestException(
            `Ngày hẹn mới (${dto.appointmentDate}) nằm ngoài khoảng chỉ định tái khám (±${appt.allowed_offset_days} ngày). Vui lòng chọn ngày trong khoảng chỉ định hoặc liên hệ bác sĩ/lễ tân xác nhận chuyên môn.`,
          );
        }

        const nextBranch = dto.branchId || appt.branch_id;
        const nextDoc = dto.doctorId !== undefined ? dto.doctorId : appt.doctor_id;

        const slotRes = await tx.query(
          `SELECT ts.*, b.name AS branch_name FROM time_slots ts JOIN branches b ON b.id = ts.branch_id
           WHERE ts.id = $1 AND ts.branch_id = $2 AND ts.is_active = true`,
          [dto.timeSlotId, nextBranch],
        );
        const slot = slotRes.rows[0];
        if (!slot) throw new BadRequestException('Khung giờ mới không hợp lệ.');

        const stStr = String(slot.start_time).slice(0, 5);
        const etStr = String(slot.end_time).slice(0, 5);

        if (nextDoc) {
          const docRes = await tx.query(
            `SELECT d.*, ds.is_day_off, TO_CHAR(ds.start_time, 'HH24:MI') AS ds_start, TO_CHAR(ds.end_time, 'HH24:MI') AS ds_end
             FROM doctors d
             LEFT JOIN doctor_schedules ds ON ds.doctor_id = d.id AND ds.work_date = $2::date
             WHERE d.id = $1 AND d.status = 'ACTIVE'`,
            [nextDoc, dto.appointmentDate],
          );
          const doc = docRes.rows[0];
          if (!doc || doc.branch_id !== nextBranch || !doc.ds_start || doc.is_day_off || stStr < doc.ds_start || etStr > doc.ds_end) {
            throw new ConflictException('Bác sĩ không có lịch trống hợp lệ vào khung giờ mới (BR06).');
          }
        }

        const nextCount = isPatient && !dto.exemptRescheduleLimit ? Number(appt.reschedule_count || 0) + 1 : Number(appt.reschedule_count || 0);

        const upd = await tx.query(
          `UPDATE appointments
           SET branch_id = $1, doctor_id = $2, time_slot_id = $3,
               appointment_date = $4::date, start_time = $5::time, end_time = $6::time,
               reschedule_count = $7, updated_at = NOW()
           WHERE id = $8 RETURNING *`,
          [nextBranch, nextDoc || null, slot.id, dto.appointmentDate, stStr, etStr, nextCount, id],
        );

        // Hủy mốc nhắc 24h PENDING của lịch cũ để tránh gửi nhầm (ADR-008)
        await tx.query(
          `UPDATE email_notifications SET status = 'CANCELLED'
           WHERE appointment_id = $1 AND notification_type = 'REMINDER_24H' AND status = 'PENDING'`,
          [id],
        );

        await tx.query(
          `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
           VALUES ($1, 'RESCHEDULE', $2, $3, $4, $5, $6)`,
          [
            id,
            JSON.stringify({ branchId: appt.branch_id, doctorId: appt.doctor_id, date: formatDateISO(new Date(appt.appointment_date)), startTime: String(appt.start_time).slice(0, 5) }),
            JSON.stringify({ branchId: nextBranch, doctorId: nextDoc || null, date: dto.appointmentDate, startTime: stStr }),
            dto.reason || 'Thay đổi lịch tái khám',
            this.roleToRequestorType(actor.roleCode),
            actor.userId,
          ],
        );

        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: nextBranch,
            action: 'RESCHEDULE_APPT',
            entityName: 'appointments',
            entityId: id,
            beforeData: { date: appt.appointment_date, start_time: appt.start_time, reschedule_count: appt.reschedule_count },
            afterData: { date: dto.appointmentDate, start_time: stStr, reschedule_count: nextCount, reason: dto.reason },
            ipAddress: ip,
          },
          tx,
        );

        emailInfo = {
          email: appt.patient_email,
          patientName: appt.patient_name,
          code: appt.appointment_code,
          startTime: stStr,
          branchName: slot.branch_name,
        };
        return upd.rows[0];
      });

      if (emailInfo.email) {
        await this.notifications.enqueueAndSend({
          appointmentId: id,
          requestId: updated.request_id,
          recipientEmail: emailInfo.email,
          notificationType: 'RESCHEDULED',
          subject: `[Nha khoa Sing] Thông báo thay đổi lịch hẹn — ${emailInfo.code}`,
          bodyPreview: `Kính chào ${emailInfo.patientName}, lịch tái khám ${emailInfo.code} đã được cập nhật sang ${emailInfo.startTime} ngày ${dto.appointmentDate} tại ${emailInfo.branchName}.`,
        });
      }

      return updated;
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException('Khung giờ mới đã có lịch trùng với bác sĩ hoặc bệnh nhân (BR06).');
      }
      throw e;
    }
  }

  async cancelAppointment(actor: AuthUser, id: string, cancelReason: string, ip?: string) {
    // BR07: Bắt buộc nhập lý do hủy
    if (!cancelReason || !cancelReason.trim()) {
      throw new BadRequestException('Thao tác hủy lịch hẹn bắt buộc phải nhập lý do hủy (BR07).');
    }

    let emailInfo: { email: string | null; patientName: string; code: string; requestId: string } = {
      email: null,
      patientName: '',
      code: '',
      requestId: '',
    };

    const cancelled = await this.db.transaction(async (tx) => {
      const res = await tx.query(
        `SELECT a.*, pat.full_name AS patient_name, pat.email AS patient_email
         FROM appointments a
         JOIN patients pat ON pat.id = a.patient_id
         WHERE a.id = $1 FOR UPDATE OF a`,
        [id],
      );
      const appt = res.rows[0];
      if (!appt) throw new NotFoundException('Không tìm thấy lịch hẹn.');
      if (!['BOOKED', 'CONFIRMED'].includes(appt.status)) {
        throw new BadRequestException('Chỉ được hủy lịch hẹn đang hiệu lực (Đã đặt / Đã xác nhận).');
      }

      const isPatient = actor.roleCode === ROLE_CODES.PATIENT;
      if (isPatient && appt.patient_id !== actor.patientId) {
        throw new ForbiddenException('Không có quyền hủy lịch hẹn của bệnh nhân khác.');
      }
      if (
        (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.DOCTOR) &&
        appt.branch_id !== actor.branchId
      ) {
        throw new ForbiddenException('Không có quyền hủy lịch hẹn thuộc chi nhánh khác (BR01).');
      }

      // BR07: Bệnh nhân hủy trước giờ hẹn >= 24h
      if (isPatient) {
        const apptDateTime = new Date(`${formatDateISO(new Date(appt.appointment_date))}T${String(appt.start_time).slice(0, 8)}`);
        const diffHours = (apptDateTime.getTime() - Date.now()) / 3600_000;
        if (diffHours < 24) {
          throw new BadRequestException('Bệnh nhân chỉ được hủy lịch trước giờ hẹn tối thiểu 24 giờ (BR07). Vui lòng liên hệ quầy lễ tân.');
        }
      }

      // Chuyển lịch sang CANCELLED (không xóa vật lý — BR03)
      const upd = await tx.query(
        `UPDATE appointments SET status = 'CANCELLED', cancel_reason = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [cancelReason.trim(), id],
      );

      // BR09: Hoàn trạng thái yêu cầu tái khám về IN_PROGRESS để có thể đặt lại
      await tx.query(
        `UPDATE followup_requests SET status = 'IN_PROGRESS', updated_at = NOW() WHERE id = $1`,
        [appt.request_id],
      );

      // Hủy mốc nhắc Email 24h chưa gửi
      await tx.query(
        `UPDATE email_notifications SET status = 'CANCELLED'
         WHERE appointment_id = $1 AND notification_type = 'REMINDER_24H' AND status = 'PENDING'`,
        [id],
      );

      await tx.query(
        `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
         VALUES ($1, 'CANCEL', $2, $3, $4, $5, $6)`,
        [
          id,
          JSON.stringify({ status: appt.status }),
          JSON.stringify({ status: 'CANCELLED', cancel_reason: cancelReason.trim() }),
          cancelReason.trim(),
          this.roleToRequestorType(actor.roleCode),
          actor.userId,
        ],
      );

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: appt.branch_id,
          action: 'CANCEL_APPT',
          entityName: 'appointments',
          entityId: id,
          beforeData: { status: appt.status },
          afterData: { status: 'CANCELLED', cancel_reason: cancelReason.trim(), request_rolled_back: 'IN_PROGRESS' },
          ipAddress: ip,
        },
        tx,
      );

      emailInfo = {
        email: appt.patient_email,
        patientName: appt.patient_name,
        code: appt.appointment_code,
        requestId: appt.request_id,
      };
      return upd.rows[0];
    });

    if (emailInfo.email) {
      await this.notifications.enqueueAndSend({
        appointmentId: id,
        requestId: emailInfo.requestId,
        recipientEmail: emailInfo.email,
        notificationType: 'CANCELLED',
        subject: `[Nha khoa Sing] Xác nhận hủy lịch hẹn — ${emailInfo.code}`,
        bodyPreview: `Kính chào ${emailInfo.patientName}, lịch hẹn ${emailInfo.code} đã được hủy (Lý do: ${cancelReason.trim()}). Yêu cầu tái khám của quý khách đã chuyển về trạng thái Đang xử lý để đặt lại lịch mới.`,
      });
    }

    return cancelled;
  }

  async assignDoctor(actor: AuthUser, id: string, doctorId: string, ip?: string) {
    try {
      return await this.db.transaction(async (tx) => {
        const appt = (await tx.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [id])).rows[0];
        if (!appt) throw new NotFoundException('Không tìm thấy lịch hẹn.');
        if (actor.roleCode === ROLE_CODES.RECEPTIONIST && appt.branch_id !== actor.branchId) {
          throw new ForbiddenException('Không có quyền gán bác sĩ cho lịch thuộc chi nhánh khác (BR01).');
        }
        const doc = (await tx.query(`SELECT * FROM doctors WHERE id = $1 AND status = 'ACTIVE'`, [doctorId])).rows[0];
        if (!doc || doc.branch_id !== appt.branch_id) {
          throw new BadRequestException('Bác sĩ phải đang hoạt động và thuộc cùng chi nhánh của lịch hẹn (BR16).');
        }

        const upd = await tx.query(
          `UPDATE appointments SET doctor_id = $1, status = 'CONFIRMED', updated_at = NOW() WHERE id = $2 RETURNING *`,
          [doctorId, id],
        );

        await tx.query(
          `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
           VALUES ($1, 'ASSIGN_DOCTOR', $2, $3, 'Gán bác sĩ phụ trách và xác nhận lịch (BR16)', $4, $5)`,
          [id, JSON.stringify({ doctorId: appt.doctor_id, status: appt.status }), JSON.stringify({ doctorId, status: 'CONFIRMED' }), this.roleToRequestorType(actor.roleCode), actor.userId],
        );

        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: appt.branch_id,
            action: 'ASSIGN_DOCTOR',
            entityName: 'appointments',
            entityId: id,
            beforeData: { doctor_id: appt.doctor_id },
            afterData: { doctor_id: doctorId, status: 'CONFIRMED' },
            ipAddress: ip,
          },
          tx,
        );
        return upd.rows[0];
      });
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException('Bác sĩ đã có lịch hẹn khác vào đúng khung giờ này (BR06).');
      }
      throw e;
    }
  }

  async getHistories(id: string) {
    const res = await this.db.query(
      `SELECT h.*, u.full_name AS performed_by_name
       FROM appointment_histories h
       JOIN users u ON u.id = h.performed_by
       WHERE h.appointment_id = $1
       ORDER BY h.created_at DESC`,
      [id],
    );
    return res.rows;
  }
}

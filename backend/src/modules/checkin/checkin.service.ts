import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser, ROLE_CODES, formatDateISO, generateCode } from '../../common/constants';

@Injectable()
export class CheckinService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /**
   * FR13 & BR15: Tra cứu lịch hẹn trong ngày tại quầy lễ tân.
   * - Nếu có ở chi nhánh hiện tại -> trả đầy đủ thông tin để tiếp nhận.
   * - Nếu KHÔNG có ở chi nhánh hiện tại nhưng có ở chi nhánh khác -> CHỈ trả DTO tối giản
   *   { hasAppointmentOtherBranch: true, appointmentId, branchName, startTime, message: "Có lịch tại X lúc Y" }
   *   TUYỆT ĐỐI KHÔNG LỘ PII (họ tên, SĐT, ngày sinh, bác sĩ, dịch vụ — BR15, ADR-005)!
   * - Đồng thời trả về yêu cầu IN_PROGRESS đến hạn hôm nay / quá hạn thuộc chi nhánh hiện tại để hỗ trợ đặt thay trong ngày (BR18).
   */
  async lookupForCheckin(actor: AuthUser, queryStr: string, overrideBranchId?: string) {
    const q = (queryStr || '').trim();
    const myBranchId = actor.branchId || overrideBranchId;
    if (!myBranchId) throw new BadRequestException('Vui lòng xác định chi nhánh tiếp nhận.');

    const todayStr = formatDateISO(new Date());

    // 1. Tìm lịch hẹn trong ngày tại chi nhánh hiện tại
    const params: any[] = [myBranchId, todayStr];
    let qFilter = '';
    if (q) {
      qFilter = `AND (a.appointment_code ILIKE $3 OR pat.full_name ILIKE $3 OR pat.phone ILIKE $3 OR pat.patient_code ILIKE $3)`;
      params.push(`%${q}%`);
    }

    const localAppts = (
      await this.db.query(
        `SELECT a.*,
                TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date_str,
                TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
                TO_CHAR(a.end_time, 'HH24:MI') AS end_time_str,
                pat.full_name AS patient_name, pat.phone AS patient_phone, pat.patient_code,
                TO_CHAR(pat.date_of_birth, 'YYYY-MM-DD') AS patient_dob,
                b.name AS branch_name,
                u.full_name AS doctor_name,
                s.name AS service_name,
                fr.request_code,
                (SELECT la.decision FROM late_approvals la WHERE la.appointment_id = a.id ORDER BY la.created_at DESC LIMIT 1) AS late_approval_decision,
                (SELECT la.id FROM late_approvals la WHERE la.appointment_id = a.id ORDER BY la.created_at DESC LIMIT 1) AS late_approval_id
         FROM appointments a
         JOIN patients pat ON pat.id = a.patient_id
         JOIN branches b ON b.id = a.branch_id
         JOIN followup_requests fr ON fr.id = a.request_id
         JOIN services s ON s.id = fr.service_id
         LEFT JOIN doctors d ON d.id = a.doctor_id
         LEFT JOIN users u ON u.id = d.user_id
         WHERE a.branch_id = $1
           AND a.appointment_date = $2::date
           AND a.status IN ('BOOKED', 'CONFIRMED', 'CHECKED_IN')
           ${qFilter}
         ORDER BY a.start_time ASC`,
        params,
      )
    ).rows;

    // 2. Nếu người dùng gõ từ khóa tìm kiếm cụ thể mà KHÔNG thấy ở chi nhánh hiện tại -> kiểm tra 3 chi nhánh khác theo BR15!
    let wrongBranchAlert: {
      hasAppointmentOtherBranch: boolean;
      appointmentId: string;
      branchName: string;
      startTime: string;
      message: string;
    } | null = null;

    if (q && localAppts.length === 0) {
      const otherRes = await this.db.query(
        `SELECT a.id, b.name AS branch_name, TO_CHAR(a.start_time, 'HH24:MI') AS start_time
         FROM appointments a
         JOIN patients pat ON pat.id = a.patient_id
         JOIN branches b ON b.id = a.branch_id
         WHERE a.branch_id <> $1
           AND a.appointment_date = $2::date
           AND a.status IN ('BOOKED', 'CONFIRMED')
           AND (a.appointment_code ILIKE $3 OR pat.phone = $4 OR pat.full_name ILIKE $3)
         LIMIT 1`,
        [myBranchId, todayStr, `%${q}%`, q],
      );
      if (otherRes.rows[0]) {
        const hit = otherRes.rows[0];
        // BR15 + ADR-005: DTO tối giản tuyệt đối không chứa bất kỳ PII nào!
        wrongBranchAlert = {
          hasAppointmentOtherBranch: true,
          appointmentId: hit.id,
          branchName: hit.branch_name,
          startTime: hit.start_time,
          message: `Có lịch tại ${hit.branch_name} lúc ${hit.start_time}`,
        };
      }
    }

    // 3. Tìm yêu cầu IN_PROGRESS đến hạn hôm nay hoặc quá hạn (BR10, BR18) trong chi nhánh hiện tại để hỗ trợ đặt thay trong ngày
    let eligibleSameDayRequests: any[] = [];
    if (q) {
      eligibleSameDayRequests = (
        await this.db.query(
          `SELECT fr.id, fr.request_code, TO_CHAR(fr.expected_date, 'YYYY-MM-DD') AS expected_date_str,
                  pat.full_name AS patient_name, pat.phone AS patient_phone, pat.patient_code,
                  s.name AS service_name, u.full_name AS doctor_name, fr.doctor_id, fr.branch_id
           FROM followup_requests fr
           JOIN patients pat ON pat.id = fr.patient_id
           JOIN services s ON s.id = fr.service_id
           JOIN doctors d ON d.id = fr.doctor_id
           JOIN users u ON u.id = d.user_id
           WHERE fr.branch_id = $1
             AND fr.status = 'IN_PROGRESS'
             AND fr.expected_date <= $2::date
             AND (pat.full_name ILIKE $3 OR pat.phone ILIKE $3 OR fr.request_code ILIKE $3)
           ORDER BY fr.expected_date ASC`,
          [myBranchId, todayStr, `%${q}%`],
        )
      ).rows;
    }

    return {
      branchId: myBranchId,
      date: todayStr,
      localAppointments: localAppts,
      wrongBranchAlert,
      eligibleSameDayRequests,
    };
  }

  /**
   * BR19: Chuyển cơ sở nguyên tử trong ngày (ACID Transaction)
   * - Kiểm tra chi nhánh hiện tại còn ít nhất 1 bác sĩ trống đúng giờ hẹn đó hay không
   * - Hủy lịch cũ (cancel_reason = 'Chuyển cơ sở') + Tạo lịch mới tại chi nhánh hiện tại (doctor_id = NULL, status = 'BOOKED')
   *   trong CÙNG 1 transaction (miễn giới hạn BR01/BR07!)
   */
  async transferBranchAtomic(actor: AuthUser, oldAppointmentId: string, overrideBranchId?: string, ip?: string) {
    const targetBranchId = actor.branchId || overrideBranchId;
    if (!targetBranchId) throw new BadRequestException('Không xác định được chi nhánh chuyển đến.');

    const newCode = generateCode('LH');

    return this.db.transaction(async (tx) => {
      const oldRes = await tx.query(
        `SELECT * FROM appointments WHERE id = $1 FOR UPDATE`,
        [oldAppointmentId],
      );
      const oldAppt = oldRes.rows[0];
      if (!oldAppt) throw new NotFoundException('Không tìm thấy lịch hẹn gốc.');
      if (!['BOOKED', 'CONFIRMED'].includes(oldAppt.status)) {
        throw new BadRequestException('Lịch hẹn gốc không còn ở trạng thái hiệu lực để chuyển cơ sở.');
      }
      if (oldAppt.branch_id === targetBranchId) {
        throw new BadRequestException('Lịch hẹn này đã thuộc chi nhánh hiện tại.');
      }

      const stStr = String(oldAppt.start_time).slice(0, 5);
      const etStr = String(oldAppt.end_time).slice(0, 5);
      const apptDateStr = formatDateISO(new Date(oldAppt.appointment_date));

      // Tìm khung giờ tương ứng ở chi nhánh đích
      const slotRes = await tx.query(
        `SELECT id FROM time_slots
         WHERE branch_id = $1 AND TO_CHAR(start_time, 'HH24:MI') = $2 AND is_active = true LIMIT 1`,
        [targetBranchId, stStr],
      );
      const targetSlot = slotRes.rows[0];
      if (!targetSlot) {
        throw new ConflictException(`Chi nhánh hiện tại không có khung giờ ${stStr} đang hoạt động để chuyển cơ sở (BR19).`);
      }

      // Kiểm tra chi nhánh đích có ít nhất 1 bác sĩ đang làm việc và trống đúng giờ hẹn đó
      const freeDocRes = await tx.query(
        `SELECT d.id, u.full_name AS doctor_name
         FROM doctors d
         JOIN users u ON u.id = d.user_id
         JOIN doctor_schedules ds ON ds.doctor_id = d.id AND ds.work_date = $2::date AND ds.is_day_off = false
         WHERE d.branch_id = $1
           AND d.status = 'ACTIVE'
           AND TO_CHAR(ds.start_time, 'HH24:MI') <= $3
           AND TO_CHAR(ds.end_time, 'HH24:MI') >= $4
           AND NOT EXISTS (
             SELECT 1 FROM appointments a2
             WHERE a2.doctor_id = d.id
               AND a2.appointment_date = $2::date
               AND a2.time_slot_id = $5
               AND a2.status IN ('BOOKED', 'CONFIRMED')
           )
         LIMIT 1`,
        [targetBranchId, apptDateStr, stStr, etStr, targetSlot.id],
      );
      if (freeDocRes.rows.length === 0) {
        throw new ConflictException(
          `Chi nhánh hiện tại đã hết bác sĩ trống vào khung giờ ${stStr}. Không thể thực hiện chuyển cơ sở (BR19).`,
        );
      }

      // 1. Hủy lịch cũ với lý do "Chuyển cơ sở" (giải phóng uq_appt_active_request & uq_appt_active_patient_slot)
      await tx.query(
        `UPDATE appointments SET status = 'CANCELLED', cancel_reason = 'Chuyển cơ sở', updated_at = NOW() WHERE id = $1`,
        [oldAppt.id],
      );

      // 2. Tạo lịch mới tại chi nhánh hiện tại (chưa gán bác sĩ — doctor_id = NULL, giữ nguyên reschedule_count miễn giới hạn BR07!)
      const newIns = await tx.query(
        `INSERT INTO appointments
         (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, reschedule_count, created_by)
         VALUES ($1, $2, $3, $4, NULL, $5, $6::date, $7::time, $8::time, 'BOOKED', $9, $10)
         RETURNING *`,
        [
          newCode,
          oldAppt.request_id,
          oldAppt.patient_id,
          targetBranchId,
          targetSlot.id,
          apptDateStr,
          stStr,
          etStr,
          oldAppt.reschedule_count,
          actor.userId,
        ],
      );
      const newAppt = newIns.rows[0];

      // 3. Ghi lịch sử BRANCH_TRANSFER & Audit Log
      await tx.query(
        `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
         VALUES ($1, 'BRANCH_TRANSFER', $2, $3, 'Chuyển cơ sở nguyên tử trong ngày (BR19)', 'RECEPTIONIST', $4)`,
        [
          newAppt.id,
          JSON.stringify({ oldAppointmentId: oldAppt.id, oldBranchId: oldAppt.branch_id }),
          JSON.stringify({ newAppointmentId: newAppt.id, newBranchId: targetBranchId, startTime: stStr }),
          actor.userId,
        ],
      );

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: targetBranchId,
          action: 'TRANSFER_BRANCH',
          entityName: 'appointments',
          entityId: newAppt.id,
          beforeData: { old_appointment_id: oldAppt.id, old_branch_id: oldAppt.branch_id },
          afterData: { new_appointment_id: newAppt.id, new_code: newCode, target_branch_id: targetBranchId },
          ipAddress: ip,
        },
        tx,
      );

      return {
        message: 'Chuyển cơ sở nguyên tử thành công (BR19). Vui lòng gán bác sĩ trống tại chi nhánh hiện tại để tiếp nhận!',
        cancelledAppointmentId: oldAppt.id,
        newAppointment: newAppt,
        suggestedDoctor: freeDocRes.rows[0],
      };
    });
  }

  /**
   * FR13 & BR13, BR14, BR16, BR17, BR20: Thực hiện Check-in bệnh nhân tại quầy lễ tân
   */
  async performCheckin(
    actor: AuthUser,
    appointmentId: string,
    dto: { simulatedOffsetMinutes?: number; doctorId?: string } = {},
    ip?: string,
  ) {
    return this.db.transaction(async (tx) => {
      const res = await tx.query(
        `SELECT a.*, fr.id AS req_id
         FROM appointments a
         JOIN followup_requests fr ON fr.id = a.request_id
         WHERE a.id = $1 FOR UPDATE OF a`,
        [appointmentId],
      );
      const appt = res.rows[0];
      if (!appt) throw new NotFoundException('Không tìm thấy lịch hẹn.');

      if (actor.roleCode === ROLE_CODES.RECEPTIONIST && appt.branch_id !== actor.branchId) {
        throw new ForbiddenException('Không có quyền check-in lịch hẹn của chi nhánh khác (BR01).');
      }

      // BR17: Chặn check-in lặp
      if (appt.status === 'CHECKED_IN') {
        throw new ConflictException('Lịch hẹn này đã được tiếp nhận (Check-in) trước đó (BR17).');
      }
      if (!['BOOKED', 'CONFIRMED'].includes(appt.status)) {
        throw new BadRequestException(`Không thể check-in lịch hẹn đang ở trạng thái "${appt.status}" (BR17).`);
      }

      // Nếu truyền doctorId kèm theo khi check-in -> gán luôn (BR16)
      let assignedDocId = appt.doctor_id;
      if (!assignedDocId && dto.doctorId) {
        await tx.query(`UPDATE appointments SET doctor_id = $1, status = 'CONFIRMED' WHERE id = $2`, [dto.doctorId, appt.id]);
        assignedDocId = dto.doctorId;
      }
      // BR16: Bắt buộc phải đã gán bác sĩ trước khi ghi nhận Đã đến
      if (!assignedDocId) {
        throw new BadRequestException('Lịch hẹn chưa được gán bác sĩ phụ trách. Vui lòng gán bác sĩ trống cùng giờ trước khi tiếp nhận (BR16).');
      }

      // BR13 & BR14: Kiểm tra khung tiếp nhận [-30 phút, +15 phút]
      // Cho phép truyền simulatedOffsetMinutes khi demo/kiểm thử để test chính xác 3 trường hợp: sớm >30p, đúng khung, trễ >15p!
      let diffMinutes: number;
      if (dto.simulatedOffsetMinutes !== undefined && dto.simulatedOffsetMinutes !== null) {
        diffMinutes = Number(dto.simulatedOffsetMinutes);
      } else {
        const apptTime = new Date(`${formatDateISO(new Date(appt.appointment_date))}T${String(appt.start_time).slice(0, 8)}`);
        diffMinutes = Math.round((Date.now() - apptTime.getTime()) / 60000);
      }

      if (diffMinutes < -30) {
        throw new BadRequestException(
          `Bệnh nhân đến sớm hơn 30 phút (sớm ${Math.abs(diffMinutes)} phút — BR13). Vui lòng mời bệnh nhân chờ đến khung giờ tiếp nhận.`,
        );
      }

      if (diffMinutes > 15) {
        // BR14: Kiểm tra xem bác sĩ đã phê duyệt khám muộn chưa
        const approval = (
          await tx.query(
            `SELECT * FROM late_approvals WHERE appointment_id = $1 ORDER BY created_at DESC LIMIT 1`,
            [appt.id],
          )
        ).rows[0];
        if (!approval || approval.decision !== 'APPROVED') {
          throw new ConflictException({
            code: 'LATE_APPROVAL_REQUIRED',
            lateMinutes: diffMinutes,
            message: `Bệnh nhân đến trễ ${diffMinutes} phút (> 15 phút — BR14). Bắt buộc gửi yêu cầu bác sĩ phê duyệt khám muộn trước khi tiếp nhận!`,
          });
        }
      }

      // BR20: Chuyển lịch -> CHECKED_IN, yêu cầu tái khám -> COMPLETED, đưa vào hàng chờ bác sĩ
      const upd = await tx.query(
        `UPDATE appointments
         SET status = 'CHECKED_IN', checkin_at = NOW(), checkin_by = $1, updated_at = NOW()
         WHERE id = $2 RETURNING *`,
        [actor.userId, appt.id],
      );
      await tx.query(
        `UPDATE followup_requests SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
        [appt.request_id],
      );

      await tx.query(
        `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
         VALUES ($1, 'CHECKIN', $2, $3, 'Tiếp nhận bệnh nhân thành công (BR20)', 'RECEPTIONIST', $4)`,
        [appt.id, JSON.stringify({ status: appt.status }), JSON.stringify({ status: 'CHECKED_IN', doctorId: assignedDocId }), actor.userId],
      );

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: appt.branch_id,
          action: 'CHECKIN',
          entityName: 'appointments',
          entityId: appt.id,
          beforeData: { status: appt.status },
          afterData: { status: 'CHECKED_IN', followup_status: 'COMPLETED', offset_minutes: diffMinutes },
          ipAddress: ip,
        },
        tx,
      );

      return {
        message: 'Tiếp nhận bệnh nhân thành công! Yêu cầu đã chuyển Hoàn thành và bệnh nhân đã vào hàng chờ khám của bác sĩ (BR20).',
        appointment: upd.rows[0],
      };
    });
  }

  // ==================== BR14: PHÊ DUYỆT KHÁM MUỘN > 15 PHÚT ====================
  async requestLateApproval(actor: AuthUser, appointmentId: string, lateMinutes: number, note?: string, ip?: string) {
    const appt = (await this.db.query(`SELECT * FROM appointments WHERE id = $1`, [appointmentId])).rows[0];
    if (!appt) throw new NotFoundException('Không tìm thấy lịch hẹn.');
    if (!appt.doctor_id) throw new BadRequestException('Lịch hẹn chưa gán bác sĩ để xin phê duyệt khám muộn.');
    const mins = Math.max(16, Number(lateMinutes || 20));

    const ins = await this.db.query(
      `INSERT INTO late_approvals (appointment_id, requested_by, doctor_id, late_minutes, decision, note)
       VALUES ($1, $2, $3, $4, 'PENDING', $5) RETURNING *`,
      [appt.id, actor.userId, appt.doctor_id, mins, note || `Bệnh nhân đến trễ ${mins} phút, đề nghị bác sĩ xem xét nhận khám muộn.`],
    );
    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: appt.branch_id,
      action: 'REQUEST_LATE_APPROVAL',
      entityName: 'late_approvals',
      entityId: ins.rows[0].id,
      afterData: ins.rows[0],
      ipAddress: ip,
    });
    return ins.rows[0];
  }

  async listLateApprovals(actor: AuthUser) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;
    if (actor.roleCode === ROLE_CODES.DOCTOR) {
      wheres.push(`la.doctor_id = $${p++}`);
      params.push(actor.doctorId);
    } else if (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(actor.branchId);
    }
    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT la.*, a.appointment_code, TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
              pat.full_name AS patient_name, pat.phone AS patient_phone,
              u_doc.full_name AS doctor_name, u_req.full_name AS requested_by_name,
              s.name AS service_name
       FROM late_approvals la
       JOIN appointments a ON a.id = la.appointment_id
       JOIN patients pat ON pat.id = a.patient_id
       JOIN followup_requests fr ON fr.id = a.request_id
       JOIN services s ON s.id = fr.service_id
       JOIN doctors d ON d.id = la.doctor_id
       JOIN users u_doc ON u_doc.id = d.user_id
       JOIN users u_req ON u_req.id = la.requested_by
       ${whereSql}
       ORDER BY la.created_at DESC`,
      params,
    );
    return res.rows;
  }

  async decideLateApproval(actor: AuthUser, id: string, decision: 'APPROVED' | 'REJECTED', note?: string, ip?: string) {
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new BadRequestException('Quyết định phải là APPROVED hoặc REJECTED.');
    }
    return this.db.transaction(async (tx) => {
      const la = (await tx.query(`SELECT * FROM late_approvals WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!la) throw new NotFoundException('Không tìm thấy yêu cầu phê duyệt khám muộn.');
      if (actor.roleCode === ROLE_CODES.DOCTOR && la.doctor_id !== actor.doctorId) {
        throw new ForbiddenException('Chỉ bác sĩ phụ trách lịch hẹn mới có quyền phê duyệt khám muộn này (BR14).');
      }

      const upd = await tx.query(
        `UPDATE late_approvals SET decision = $1, note = COALESCE($2, note), decided_at = NOW() WHERE id = $3 RETURNING *`,
        [decision, note || null, id],
      );

      const appt = (await tx.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [la.appointment_id])).rows[0];

      // BR14: Nếu bác sĩ TỪ CHỐI -> tự động chuyển lịch sang NO_SHOW và trả yêu cầu về IN_PROGRESS (BR09)
      if (decision === 'REJECTED' && appt && ['BOOKED', 'CONFIRMED'].includes(appt.status)) {
        await tx.query(`UPDATE appointments SET status = 'NO_SHOW', cancel_reason = 'Bác sĩ từ chối nhận khám muộn >15p (BR14)', updated_at = NOW() WHERE id = $1`, [appt.id]);
        await tx.query(`UPDATE followup_requests SET status = 'IN_PROGRESS', updated_at = NOW() WHERE id = $1`, [appt.request_id]);
        await tx.query(
          `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
           VALUES ($1, 'NO_SHOW', $2, $3, 'Bác sĩ từ chối nhận khám muộn >15p (BR14)', 'DOCTOR', $4)`,
          [appt.id, JSON.stringify({ status: appt.status }), JSON.stringify({ status: 'NO_SHOW' }), actor.userId],
        );
      }

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: appt?.branch_id || actor.branchId,
          action: decision === 'APPROVED' ? 'APPROVE_LATE_CHECKIN' : 'REJECT_LATE_CHECKIN',
          entityName: 'late_approvals',
          entityId: id,
          afterData: { decision, note, appointment_id: la.appointment_id },
          ipAddress: ip,
        },
        tx,
      );

      return upd.rows[0];
    });
  }

  // ==================== BR20: HÀNG CHỜ KHÁM CỦA BÁC SĨ ====================
  async getWaitingQueue(actor: AuthUser, branchId?: string, doctorId?: string) {
    const todayStr = formatDateISO(new Date());
    const wheres = [`a.appointment_date = $1::date`, `a.status = 'CHECKED_IN'`];
    const params: any[] = [todayStr];
    let p = 2;

    if (actor.roleCode === ROLE_CODES.DOCTOR) {
      wheres.push(`a.doctor_id = $${p++}`);
      params.push(actor.doctorId);
    } else if (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (branchId) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(branchId);
    }
    if (doctorId && actor.roleCode !== ROLE_CODES.DOCTOR) {
      wheres.push(`a.doctor_id = $${p++}`);
      params.push(doctorId);
    }

    const res = await this.db.query(
      `SELECT a.id, a.appointment_code, TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
              a.checkin_at, pat.full_name AS patient_name, pat.phone AS patient_phone, pat.patient_code,
              s.name AS service_name, fr.clinical_note, u.full_name AS doctor_name, b.name AS branch_name
       FROM appointments a
       JOIN patients pat ON pat.id = a.patient_id
       JOIN followup_requests fr ON fr.id = a.request_id
       JOIN services s ON s.id = fr.service_id
       JOIN branches b ON b.id = a.branch_id
       LEFT JOIN doctors d ON d.id = a.doctor_id
       LEFT JOIN users u ON u.id = d.user_id
       WHERE ${wheres.join(' AND ')}
       ORDER BY a.start_time ASC, a.checkin_at ASC`,
      params,
    );
    return res.rows;
  }

  // ==================== BR21: CHỐT KHÔNG ĐẾN (NO_SHOW) CUỐI NGÀY ====================
  async listEndOfDayPending(actor: AuthUser, date?: string) {
    const targetDate = date || formatDateISO(new Date());
    const wheres = [`a.appointment_date <= $1::date`, `a.status IN ('BOOKED', 'CONFIRMED')`];
    const params: any[] = [targetDate];
    if (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      wheres.push(`a.branch_id = $2`);
      params.push(actor.branchId);
    }
    const res = await this.db.query(
      `SELECT a.*, TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date_str,
              TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
              pat.full_name AS patient_name, pat.phone AS patient_phone,
              u.full_name AS doctor_name, b.name AS branch_name, s.name AS service_name
       FROM appointments a
       JOIN patients pat ON pat.id = a.patient_id
       JOIN branches b ON b.id = a.branch_id
       JOIN followup_requests fr ON fr.id = a.request_id
       JOIN services s ON s.id = fr.service_id
       LEFT JOIN doctors d ON d.id = a.doctor_id
       LEFT JOIN users u ON u.id = d.user_id
       WHERE ${wheres.join(' AND ')}
       ORDER BY a.appointment_date ASC, a.start_time ASC`,
      params,
    );
    return res.rows;
  }

  async markNoShow(actor: AuthUser, appointmentIds: string[], note?: string, ip?: string) {
    if (!appointmentIds || appointmentIds.length === 0) {
      throw new BadRequestException('Vui lòng chọn ít nhất 1 lịch hẹn để chốt Không đến.');
    }
    const updatedIds: string[] = [];
    await this.db.transaction(async (tx) => {
      for (const id of appointmentIds) {
        const appt = (await tx.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [id])).rows[0];
        if (!appt || !['BOOKED', 'CONFIRMED'].includes(appt.status)) continue;
        if (actor.roleCode === ROLE_CODES.RECEPTIONIST && appt.branch_id !== actor.branchId) continue;

        await tx.query(
          `UPDATE appointments SET status = 'NO_SHOW', cancel_reason = $1, updated_at = NOW() WHERE id = $2`,
          [note || 'Chốt Không đến cuối ngày (BR21)', id],
        );
        // BR09: Yêu cầu tái khám quay về IN_PROGRESS để theo dõi quá hạn / gọi lại
        await tx.query(`UPDATE followup_requests SET status = 'IN_PROGRESS', updated_at = NOW() WHERE id = $1`, [appt.request_id]);

        await tx.query(
          `INSERT INTO appointment_histories (appointment_id, action_type, old_data, new_data, reason, requested_by_type, performed_by)
           VALUES ($1, 'NO_SHOW', $2, $3, $4, 'RECEPTIONIST', $5)`,
          [id, JSON.stringify({ status: appt.status }), JSON.stringify({ status: 'NO_SHOW' }), note || 'Chốt Không đến cuối ngày (BR21)', actor.userId],
        );

        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: appt.branch_id,
            action: 'MARK_NO_SHOW',
            entityName: 'appointments',
            entityId: id,
            beforeData: { status: appt.status },
            afterData: { status: 'NO_SHOW', followup_status: 'IN_PROGRESS' },
            ipAddress: ip,
          },
          tx,
        );
        updatedIds.push(id);
      }
    });
    return { count: updatedIds.length, updatedIds };
  }

  // ==================== FR14 & BR10: DANH SÁCH QUÁ HẠN & NHẬT KÝ GỌI ĐIỆN THỦ CÔNG ====================
  async listOverdue(actor: AuthUser, query: { branchId?: string; doctorId?: string }) {
    const wheres = [
      `fr.status = 'IN_PROGRESS'`,
      `(fr.expected_date < CURRENT_DATE OR EXISTS (SELECT 1 FROM appointments a WHERE a.request_id = fr.id AND a.status = 'NO_SHOW'))`,
    ];
    const params: any[] = [];
    let p = 1;

    if (actor.roleCode === ROLE_CODES.RECEPTIONIST || actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      wheres.push(`fr.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`fr.branch_id = $${p++}`);
      params.push(query.branchId);
    }
    if (query.doctorId) {
      wheres.push(`fr.doctor_id = $${p++}`);
      params.push(query.doctorId);
    }

    const res = await this.db.query(
      `SELECT fr.*,
              TO_CHAR(fr.expected_date, 'YYYY-MM-DD') AS expected_date_str,
              GREATEST(0, (CURRENT_DATE - fr.expected_date))::int AS overdue_days,
              pat.full_name AS patient_name, pat.phone AS patient_phone, pat.email AS patient_email, pat.patient_code,
              b.name AS branch_name, b.code AS branch_code,
              u.full_name AS doctor_name,
              s.name AS service_name,
              (SELECT COUNT(*)::int FROM manual_call_logs mc WHERE mc.request_id = fr.id) AS call_attempts,
              (SELECT COALESCE(json_agg(json_build_object(
                 'id', mc.id, 'attempt_no', mc.attempt_no, 'call_result', mc.call_result,
                 'next_followup_date', TO_CHAR(mc.next_followup_date, 'YYYY-MM-DD'),
                 'note', mc.note, 'called_at', mc.called_at, 'caller_name', uc.full_name
               ) ORDER BY mc.called_at DESC), '[]'::json)
               FROM manual_call_logs mc JOIN users uc ON uc.id = mc.caller_id WHERE mc.request_id = fr.id) AS call_logs
       FROM followup_requests fr
       JOIN patients pat ON pat.id = fr.patient_id
       JOIN branches b ON b.id = fr.branch_id
       JOIN doctors d ON d.id = fr.doctor_id
       JOIN users u ON u.id = d.user_id
       JOIN services s ON s.id = fr.service_id
       WHERE ${wheres.join(' AND ')}
       ORDER BY overdue_days DESC, fr.expected_date ASC`,
      params,
    );
    return res.rows;
  }

  async addManualCallLog(
    actor: AuthUser,
    dto: {
      requestId: string;
      appointmentId?: string | null;
      callResult: 'CONNECTED_BOOKED' | 'CONNECTED_LATER' | 'NO_ANSWER' | 'WRONG_NUMBER' | 'NOTIFIED';
      nextFollowupDate?: string | null;
      note?: string;
    },
    ip?: string,
  ) {
    const fr = (await this.db.query(`SELECT * FROM followup_requests WHERE id = $1`, [dto.requestId])).rows[0];
    if (!fr) throw new NotFoundException('Không tìm thấy yêu cầu tái khám.');

    const cntRes = await this.db.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM manual_call_logs WHERE request_id = $1`, [dto.requestId]);
    const nextAttempt = Number(cntRes.rows[0]?.cnt || 0) + 1;
    if (nextAttempt > 3) {
      throw new BadRequestException('Đã đạt tối đa 3 lần gọi điện liên hệ thủ công cho yêu cầu này (QT02).');
    }

    const ins = await this.db.query(
      `INSERT INTO manual_call_logs (request_id, appointment_id, caller_id, attempt_no, call_result, next_followup_date, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        dto.requestId,
        dto.appointmentId || null,
        actor.userId,
        nextAttempt,
        dto.callResult,
        dto.nextFollowupDate || null,
        dto.note || null,
      ],
    );

    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: fr.branch_id,
      action: 'LOG_MANUAL_CALL',
      entityName: 'manual_call_logs',
      entityId: ins.rows[0].id,
      afterData: ins.rows[0],
      ipAddress: ip,
    });
    return ins.rows[0];
  }
}

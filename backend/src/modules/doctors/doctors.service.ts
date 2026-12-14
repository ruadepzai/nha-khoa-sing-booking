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
import { AuthUser, ROLE_CODES } from '../../common/constants';

@Injectable()
export class DoctorsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ==================== FR06: HỒ SƠ BÁC SĨ ====================
  async listDoctors(query: { branchId?: string; status?: string }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;
    if (query.branchId) {
      wheres.push(`d.branch_id = $${p++}`);
      params.push(query.branchId);
    }
    if (query.status) {
      wheres.push(`d.status = $${p++}`);
      params.push(query.status);
    }
    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT d.id, d.user_id, d.branch_id, d.specialty, d.license_number, d.status, d.created_at,
              u.full_name, u.email, u.phone,
              b.name AS branch_name, b.code AS branch_code
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN branches b ON b.id = d.branch_id
       ${whereSql}
       ORDER BY b.code, u.full_name`,
      params,
    );
    return res.rows;
  }

  async createDoctor(
    actor: AuthUser,
    dto: {
      fullName: string;
      email: string;
      phone: string;
      branchId: string;
      specialty: string;
      licenseNumber?: string;
      password?: string;
    },
    ip?: string,
  ) {
    const targetBranch = actor.roleCode === ROLE_CODES.BRANCH_MANAGER ? actor.branchId : dto.branchId;
    if (!targetBranch) throw new BadRequestException('Bác sĩ bắt buộc thuộc đúng 1 chi nhánh (BR01).');
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && dto.branchId && dto.branchId !== actor.branchId) {
      throw new ForbiddenException('Quản lý chi nhánh chỉ được thêm bác sĩ thuộc chi nhánh mình (BR01).');
    }

    const roleRow = (await this.db.query(`SELECT id FROM roles WHERE code = 'DOCTOR'`)).rows[0];
    const hash = await bcrypt.hash(dto.password || 'Sing@2026', 10);

    try {
      return await this.db.transaction(async (tx) => {
        const uRes = await tx.query(
          `INSERT INTO users (role_id, branch_id, full_name, email, phone, password_hash, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE') RETURNING id`,
          [roleRow.id, targetBranch, dto.fullName.trim(), dto.email.trim().toLowerCase(), dto.phone.trim(), hash],
        );
        const uid = uRes.rows[0].id;
        const dRes = await tx.query(
          `INSERT INTO doctors (user_id, branch_id, specialty, license_number, status)
           VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING *`,
          [uid, targetBranch, dto.specialty.trim(), dto.licenseNumber || null],
        );
        const doc = dRes.rows[0];
        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: targetBranch,
            action: 'CREATE_DOCTOR',
            entityName: 'doctors',
            entityId: doc.id,
            afterData: { ...doc, fullName: dto.fullName, email: dto.email },
            ipAddress: ip,
          },
          tx,
        );
        return doc;
      });
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Email hoặc số điện thoại bác sĩ đã tồn tại.');
      throw e;
    }
  }

  async updateDoctor(
    actor: AuthUser,
    id: string,
    dto: { specialty?: string; licenseNumber?: string; branchId?: string; status?: string },
    ip?: string,
  ) {
    const existing = (await this.db.query(`SELECT * FROM doctors WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy hồ sơ bác sĩ.');

    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Không có quyền cập nhật bác sĩ của chi nhánh khác (BR01).');
    }

    const nextBranch =
      actor.roleCode === ROLE_CODES.ADMIN && dto.branchId ? dto.branchId : existing.branch_id;
    const nextStatus = dto.status || existing.status;

    let affectedFuture = 0;
    if (nextStatus === 'INACTIVE' && existing.status === 'ACTIVE') {
      const cnt = await this.db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM appointments
         WHERE doctor_id = $1 AND status IN ('BOOKED', 'CONFIRMED') AND appointment_date >= CURRENT_DATE`,
        [id],
      );
      affectedFuture = Number(cnt.rows[0]?.cnt || 0);
    }

    const updated = await this.db.transaction(async (tx) => {
      const r = await tx.query(
        `UPDATE doctors SET specialty = $1, license_number = $2, branch_id = $3, status = $4
         WHERE id = $5 RETURNING *`,
        [
          dto.specialty?.trim() || existing.specialty,
          dto.licenseNumber !== undefined ? dto.licenseNumber : existing.license_number,
          nextBranch,
          nextStatus,
          id,
        ],
      );
      if (nextBranch !== existing.branch_id) {
        await tx.query(`UPDATE users SET branch_id = $1, updated_at = NOW() WHERE id = $2`, [nextBranch, existing.user_id]);
      }
      if (nextStatus === 'INACTIVE') {
        await tx.query(`UPDATE users SET status = 'INACTIVE', updated_at = NOW() WHERE id = $1`, [existing.user_id]);
      }
      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: nextBranch,
          action: nextStatus === 'INACTIVE' ? 'DEACTIVATE_DOCTOR' : 'UPDATE_DOCTOR',
          entityName: 'doctors',
          entityId: id,
          beforeData: existing,
          afterData: r.rows[0],
          ipAddress: ip,
        },
        tx,
      );
      return r.rows[0];
    });

    return {
      ...updated,
      warning:
        affectedFuture > 0
          ? `Cảnh báo (BR03): Bác sĩ đang còn ${affectedFuture} lịch hẹn tương lai cần lễ tân điều phối đổi/hủy.`
          : null,
    };
  }

  // ==================== FR07: LỊCH LÀM VIỆC & NGÀY NGHỈ BÁC SĨ ====================
  async listSchedules(actor: AuthUser, query: { branchId?: string; doctorId?: string; fromDate?: string; toDate?: string }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (actor.roleCode === ROLE_CODES.DOCTOR) {
      wheres.push(`ds.doctor_id = $${p++}`);
      params.push(actor.doctorId);
    } else if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER || actor.roleCode === ROLE_CODES.RECEPTIONIST) {
      wheres.push(`ds.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`ds.branch_id = $${p++}`);
      params.push(query.branchId);
    }

    if (query.doctorId && actor.roleCode !== ROLE_CODES.DOCTOR) {
      wheres.push(`ds.doctor_id = $${p++}`);
      params.push(query.doctorId);
    }
    if (query.fromDate) {
      wheres.push(`ds.work_date >= $${p++}::date`);
      params.push(query.fromDate);
    }
    if (query.toDate) {
      wheres.push(`ds.work_date <= $${p++}::date`);
      params.push(query.toDate);
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT ds.*, TO_CHAR(ds.work_date, 'YYYY-MM-DD') AS work_date_str,
              u.full_name AS doctor_name, d.specialty,
              b.name AS branch_name, b.code AS branch_code
       FROM doctor_schedules ds
       JOIN doctors d ON d.id = ds.doctor_id
       JOIN users u ON u.id = d.user_id
       JOIN branches b ON b.id = ds.branch_id
       ${whereSql}
       ORDER BY ds.work_date ASC, u.full_name ASC`,
      params,
    );
    return res.rows;
  }

  async upsertSchedule(
    actor: AuthUser,
    dto: {
      doctorId: string;
      workDate: string;
      startTime?: string | null;
      endTime?: string | null;
      isDayOff?: boolean;
      note?: string;
    },
    ip?: string,
  ) {
    const targetDocId = actor.roleCode === ROLE_CODES.DOCTOR ? actor.doctorId : dto.doctorId;
    if (!targetDocId) throw new BadRequestException('Thiếu thông tin bác sĩ.');
    const doc = (await this.db.query(`SELECT * FROM doctors WHERE id = $1`, [targetDocId])).rows[0];
    if (!doc) throw new NotFoundException('Không tìm thấy bác sĩ.');

    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && doc.branch_id !== actor.branchId) {
      throw new ForbiddenException('Không có quyền cấu hình lịch bác sĩ thuộc chi nhánh khác (BR01).');
    }

    const isDayOff = Boolean(dto.isDayOff);
    const st = isDayOff ? null : dto.startTime || '08:00';
    const et = isDayOff ? null : dto.endTime || '18:30';
    if (!isDayOff && st && et && st >= et) {
      throw new BadRequestException('Giờ bắt đầu ca phải nhỏ hơn giờ kết thúc ca.');
    }

    // Kiểm tra lịch hẹn BOOKED/CONFIRMED bị ảnh hưởng nếu bác sĩ nghỉ hoặc thu hẹp ca (FR07, BR06)
    const conflicts = await this.db.query(
      `SELECT a.id, a.appointment_code, TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.start_time, a.end_time, p.full_name AS patient_name, p.phone AS patient_phone
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       WHERE a.doctor_id = $1
         AND a.appointment_date = $2::date
         AND a.status IN ('BOOKED', 'CONFIRMED')
         AND ($3::boolean = true OR a.start_time < $4::time OR a.end_time > $5::time)`,
      [targetDocId, dto.workDate, isDayOff, st || '00:00', et || '23:59'],
    );

    const existing = (
      await this.db.query(
        `SELECT * FROM doctor_schedules WHERE doctor_id = $1 AND work_date = $2::date LIMIT 1`,
        [targetDocId, dto.workDate],
      )
    ).rows[0];

    let saved: any;
    if (existing) {
      saved = (
        await this.db.query(
          `UPDATE doctor_schedules SET start_time = $1, end_time = $2, is_day_off = $3, note = $4
           WHERE id = $5 RETURNING *`,
          [st, et, isDayOff, dto.note || null, existing.id],
        )
      ).rows[0];
    } else {
      saved = (
        await this.db.query(
          `INSERT INTO doctor_schedules (doctor_id, branch_id, work_date, start_time, end_time, is_day_off, note)
           VALUES ($1, $2, $3::date, $4, $5, $6, $7) RETURNING *`,
          [targetDocId, doc.branch_id, dto.workDate, st, et, isDayOff, dto.note || null],
        )
      ).rows[0];
    }

    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: doc.branch_id,
      action: isDayOff ? 'REGISTER_DAY_OFF' : 'UPSERT_SCHEDULE',
      entityName: 'doctor_schedules',
      entityId: saved.id,
      beforeData: existing || null,
      afterData: saved,
      ipAddress: ip,
    });

    return {
      schedule: saved,
      affectedAppointments: conflicts.rows,
      warning:
        conflicts.rows.length > 0
          ? `Cảnh báo (BR06): Ngày ${dto.workDate} có ${conflicts.rows.length} lịch hẹn đã đặt bị ảnh hưởng cần lễ tân điều phối đổi/hủy lịch!`
          : null,
    };
  }

  // ==================== FR10: TRA CỨU KHUNG GIỜ TRỐNG LIÊN THÔNG 4 CHI NHÁNH (ẨN PII — BR01) ====================
  async getAvailableSlots(query: { branchId: string; date: string; doctorId?: string }) {
    if (!query.branchId || !query.date) {
      throw new BadRequestException('Vui lòng chọn chi nhánh và ngày cần tra cứu.');
    }

    // Lấy toàn bộ khung giờ hoạt động của chi nhánh
    const slotsRes = await this.db.query(
      `SELECT id, slot_code, TO_CHAR(start_time, 'HH24:MI') AS start_time, TO_CHAR(end_time, 'HH24:MI') AS end_time
       FROM time_slots
       WHERE branch_id = $1 AND is_active = true
       ORDER BY start_time`,
      [query.branchId],
    );

    // Lấy bác sĩ đang hoạt động tại chi nhánh
    const docParams: any[] = [query.branchId];
    let docFilter = '';
    if (query.doctorId) {
      docFilter = 'AND d.id = $2';
      docParams.push(query.doctorId);
    }
    const docsRes = await this.db.query(
      `SELECT d.id, d.specialty, u.full_name AS doctor_name
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.branch_id = $1 AND d.status = 'ACTIVE' ${docFilter}
       ORDER BY u.full_name`,
      docParams,
    );

    // Lấy lịch làm việc ngày đó
    const schedRes = await this.db.query(
      `SELECT doctor_id, TO_CHAR(start_time, 'HH24:MI') AS start_time, TO_CHAR(end_time, 'HH24:MI') AS end_time, is_day_off
       FROM doctor_schedules
       WHERE branch_id = $1 AND work_date = $2::date`,
      [query.branchId, query.date],
    );
    const schedByDoc = new Map<string, any>();
    for (const s of schedRes.rows) schedByDoc.set(s.doctor_id, s);

    // Lấy các slot đã bị đặt hiệu lực (CHỈ LẤY doctor_id + time_slot_id, TUYỆT ĐỐI KHÔNG SELECT PII BỆNH NHÂN — BR01!)
    const busyRes = await this.db.query(
      `SELECT doctor_id, time_slot_id
       FROM appointments
       WHERE branch_id = $1 AND appointment_date = $2::date AND status IN ('BOOKED', 'CONFIRMED') AND doctor_id IS NOT NULL`,
      [query.branchId, query.date],
    );
    const busySet = new Set(busyRes.rows.map((r) => `${r.doctor_id}|${r.time_slot_id}`));

    // Tổ hợp DTO tối giản: { timeSlotId, slotCode, startTime, endTime, status, availableDoctors: [{doctorId, doctorName, specialty}] }
    const result = slotsRes.rows.map((slot) => {
      const availableDoctors: { doctorId: string; doctorName: string; specialty: string }[] = [];
      for (const doc of docsRes.rows) {
        const sc = schedByDoc.get(doc.id);
        if (!sc || sc.is_day_off) continue;
        if (slot.start_time < sc.start_time || slot.end_time > sc.end_time) continue;
        if (busySet.has(`${doc.id}|${slot.id}`)) continue;
        availableDoctors.push({
          doctorId: doc.id,
          doctorName: doc.doctor_name,
          specialty: doc.specialty,
        });
      }
      return {
        timeSlotId: slot.id,
        slotCode: slot.slot_code,
        startTime: slot.start_time,
        endTime: slot.end_time,
        status: availableDoctors.length > 0 ? 'AVAILABLE' : 'BUSY',
        availableDoctors,
      };
    });

    return {
      branchId: query.branchId,
      date: query.date,
      totalAvailableSlots: result.filter((s) => s.status === 'AVAILABLE').length,
      slots: result,
    };
  }
}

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
import { AuthUser, ROLE_CODES, generateCode } from '../../common/constants';

@Injectable()
export class PatientsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async listPatients(actor: AuthUser, query: { search?: string; branchId?: string }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    // BR01: Cách ly PII bệnh nhân theo chi nhánh (Bệnh nhân chỉ xem chính mình)
    if (actor.roleCode === ROLE_CODES.PATIENT) {
      wheres.push(`p.id = $${p++}`);
      params.push(actor.patientId);
    } else if (
      actor.roleCode === ROLE_CODES.BRANCH_MANAGER ||
      actor.roleCode === ROLE_CODES.RECEPTIONIST ||
      actor.roleCode === ROLE_CODES.DOCTOR
    ) {
      wheres.push(`p.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`p.branch_id = $${p++}`);
      params.push(query.branchId);
    }

    if (query.search) {
      wheres.push(`(p.full_name ILIKE $${p} OR p.phone ILIKE $${p} OR p.patient_code ILIKE $${p} OR p.email ILIKE $${p})`);
      params.push(`%${query.search.trim()}%`);
      p++;
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT p.*, TO_CHAR(p.date_of_birth, 'YYYY-MM-DD') AS dob_str,
              b.name AS branch_name, b.code AS branch_code,
              u.email AS account_email, u.status AS account_status,
              (SELECT COUNT(*)::int FROM followup_requests fr WHERE fr.patient_id = p.id) AS total_requests,
              (SELECT COUNT(*)::int FROM appointments a WHERE a.patient_id = p.id) AS total_appointments
       FROM patients p
       JOIN branches b ON b.id = p.branch_id
       LEFT JOIN users u ON u.id = p.user_id
       ${whereSql}
       ORDER BY p.created_at DESC`,
      params,
    );
    return res.rows;
  }

  async getPatientDetail(actor: AuthUser, id: string) {
    const targetId = actor.roleCode === ROLE_CODES.PATIENT ? actor.patientId : id;
    const pat = (
      await this.db.query(
        `SELECT p.*, TO_CHAR(p.date_of_birth, 'YYYY-MM-DD') AS dob_str,
                b.name AS branch_name, b.code AS branch_code,
                u.email AS account_email, u.status AS account_status
         FROM patients p
         JOIN branches b ON b.id = p.branch_id
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.id = $1`,
        [targetId],
      )
    ).rows[0];

    if (!pat) throw new NotFoundException('Không tìm thấy hồ sơ bệnh nhân.');

    // BR01: Chặn truy vấn chi tiết PII bệnh nhân chi nhánh khác
    if (
      (actor.roleCode === ROLE_CODES.BRANCH_MANAGER ||
        actor.roleCode === ROLE_CODES.RECEPTIONIST ||
        actor.roleCode === ROLE_CODES.DOCTOR) &&
      pat.branch_id !== actor.branchId
    ) {
      throw new ForbiddenException('Không có quyền truy cập chi tiết hồ sơ bệnh nhân của chi nhánh khác (BR01).');
    }
    if (actor.roleCode === ROLE_CODES.PATIENT && pat.id !== actor.patientId) {
      throw new ForbiddenException('Bệnh nhân chỉ được xem hồ sơ cá nhân của chính mình (NF04).');
    }

    const requests = (
      await this.db.query(
        `SELECT fr.*, TO_CHAR(fr.expected_date, 'YYYY-MM-DD') AS expected_date_str,
                s.name AS service_name, b.name AS branch_name, u.full_name AS doctor_name
         FROM followup_requests fr
         JOIN services s ON s.id = fr.service_id
         JOIN branches b ON b.id = fr.branch_id
         JOIN doctors d ON d.id = fr.doctor_id
         JOIN users u ON u.id = d.user_id
         WHERE fr.patient_id = $1
         ORDER BY fr.created_at DESC`,
        [pat.id],
      )
    ).rows;

    const appointments = (
      await this.db.query(
        `SELECT a.*, TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date_str,
                TO_CHAR(a.start_time, 'HH24:MI') AS start_time_str,
                TO_CHAR(a.end_time, 'HH24:MI') AS end_time_str,
                b.name AS branch_name, u.full_name AS doctor_name, s.name AS service_name
         FROM appointments a
         JOIN branches b ON b.id = a.branch_id
         JOIN followup_requests fr ON fr.id = a.request_id
         JOIN services s ON s.id = fr.service_id
         LEFT JOIN doctors d ON d.id = a.doctor_id
         LEFT JOIN users u ON u.id = d.user_id
         WHERE a.patient_id = $1
         ORDER BY a.appointment_date DESC, a.start_time DESC`,
        [pat.id],
      )
    ).rows;

    return { patient: pat, requests, appointments };
  }

  async createPatient(
    actor: AuthUser,
    dto: {
      fullName: string;
      phone: string;
      email?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      address?: string | null;
      branchId?: string;
      createWebAccount?: boolean;
    },
    ip?: string,
  ) {
    const targetBranch = actor.branchId || dto.branchId;
    if (!targetBranch) throw new BadRequestException('Vui lòng chọn chi nhánh quản lý hồ sơ.');
    const phone = (dto.phone || '').trim();
    if (!/^0\d{8,10}$/.test(phone)) {
      throw new BadRequestException('Số điện thoại không đúng định dạng Việt Nam (bắt đầu bằng 0, 9–11 chữ số).');
    }
    const email = dto.email ? dto.email.trim().toLowerCase() : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Địa chỉ Email không đúng định dạng.');
    }

    // Chống trùng SĐT trong cùng chi nhánh (UC-07)
    const dup = await this.db.query(
      `SELECT id FROM patients WHERE branch_id = $1 AND phone = $2`,
      [targetBranch, phone],
    );
    if (dup.rows.length > 0) {
      throw new ConflictException('Số điện thoại bệnh nhân này đã tồn tại trong chi nhánh.');
    }

    const pCode = generateCode('BN');
    const created = await this.db.transaction(async (tx) => {
      let userId: string | null = null;
      if (dto.createWebAccount) {
        const acctEmail = email || `${phone}@patient.nhakhoasing.vn`;
        const existUser = await tx.query(`SELECT id FROM users WHERE LOWER(email) = $1 OR phone = $2`, [acctEmail, phone]);
        if (existUser.rows.length > 0) {
          userId = existUser.rows[0].id;
        } else {
          const roleRow = (await tx.query(`SELECT id FROM roles WHERE code = 'PATIENT'`)).rows[0];
          const hash = await bcrypt.hash('Sing@2026', 10);
          const uRes = await tx.query(
            `INSERT INTO users (role_id, branch_id, full_name, email, phone, password_hash, status)
             VALUES ($1, NULL, $2, $3, $4, $5, 'ACTIVE') RETURNING id`,
            [roleRow.id, dto.fullName.trim(), acctEmail, phone, hash],
          );
          userId = uRes.rows[0].id;
        }
      }

      const r = await tx.query(
        `INSERT INTO patients (branch_id, user_id, patient_code, full_name, phone, email, date_of_birth, gender, address)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          targetBranch,
          userId,
          pCode,
          dto.fullName.trim(),
          phone,
          email,
          dto.dateOfBirth || null,
          dto.gender || null,
          dto.address || null,
        ],
      );
      const pat = r.rows[0];
      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: targetBranch,
          action: 'CREATE_PATIENT',
          entityName: 'patients',
          entityId: pat.id,
          afterData: pat,
          ipAddress: ip,
        },
        tx,
      );
      return pat;
    });

    return {
      ...created,
      warning: !email
        ? 'Cảnh báo (BR11): Hồ sơ chưa có Email — bệnh nhân sẽ không nhận được Email nhắc lịch tự động, lễ tân cần theo dõi gọi điện thủ công.'
        : null,
    };
  }

  async updatePatient(
    actor: AuthUser,
    id: string,
    dto: {
      fullName?: string;
      phone?: string;
      email?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      address?: string | null;
    },
    ip?: string,
  ) {
    const existing = (await this.db.query(`SELECT * FROM patients WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy hồ sơ bệnh nhân.');

    if (actor.roleCode === ROLE_CODES.RECEPTIONIST && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Không có quyền sửa hồ sơ bệnh nhân thuộc chi nhánh khác (BR01).');
    }

    const email = dto.email !== undefined ? (dto.email ? dto.email.trim().toLowerCase() : null) : existing.email;
    const r = await this.db.query(
      `UPDATE patients
       SET full_name = $1, phone = $2, email = $3, date_of_birth = $4, gender = $5, address = $6
       WHERE id = $7 RETURNING *`,
      [
        dto.fullName?.trim() || existing.full_name,
        dto.phone?.trim() || existing.phone,
        email,
        dto.dateOfBirth !== undefined ? dto.dateOfBirth || null : existing.date_of_birth,
        dto.gender !== undefined ? dto.gender || null : existing.gender,
        dto.address !== undefined ? dto.address || null : existing.address,
        id,
      ],
    );
    const updated = r.rows[0];
    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: existing.branch_id,
      action: 'UPDATE_PATIENT',
      entityName: 'patients',
      entityId: id,
      beforeData: existing,
      afterData: updated,
      ipAddress: ip,
    });
    return {
      ...updated,
      warning: !email
        ? 'Cảnh báo (BR11): Hồ sơ chưa có Email — bệnh nhân sẽ không nhận được Email nhắc lịch tự động.'
        : null,
    };
  }
}

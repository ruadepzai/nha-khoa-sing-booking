import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser, ROLE_CODES, RoleCode } from '../../common/constants';

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async issueTokens(userId: string, roleCode: string, branchId: string | null) {
    const accessToken = this.jwt.sign(
      { sub: userId, role: roleCode, branchId },
      {
        secret: process.env.JWT_ACCESS_SECRET || 'nhakhoasing_access_secret_2026_strong_key',
        expiresIn: process.env.JWT_ACCESS_EXPIRES || '4h',
      },
    );
    const rawRefresh = crypto.randomBytes(40).toString('hex');
    const tokenHash = this.hashToken(rawRefresh);
    const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);
    const expiresAt = new Date(Date.now() + days * 86400_000);
    await this.db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt.toISOString()],
    );
    return { accessToken, refreshToken: rawRefresh };
  }

  async login(identifier: string, password: string, ip?: string) {
    const idTrim = (identifier || '').trim().toLowerCase();
    if (!idTrim || !password) {
      throw new BadRequestException('Vui lòng nhập Email/Số điện thoại và mật khẩu.');
    }

    const res = await this.db.query(
      `SELECT u.*, r.code AS role_code, r.name AS role_name, b.name AS branch_name,
              d.id AS doctor_id, p.id AS patient_id
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN branches b ON b.id = u.branch_id
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN patients p ON p.user_id = u.id
       WHERE LOWER(u.email) = $1 OR u.phone = $2`,
      [idTrim, (identifier || '').trim()],
    );
    const user = res.rows[0];
    if (!user) {
      await this.audit.log({
        actorRole: 'ANONYMOUS',
        action: 'LOGIN_FAILED',
        entityName: 'users',
        afterData: { identifier: idTrim, reason: 'USER_NOT_FOUND' },
        ipAddress: ip,
      });
      throw new UnauthorizedException('Email/SĐT hoặc mật khẩu không chính xác.');
    }

    // BR03: Kiểm tra trạng thái tài khoản
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ Quản trị hệ thống.');
    }

    // BR04: Kiểm tra khóa tạm thời 15 phút sau 5 lần nhập sai liên tiếp
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const remainMin = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000);
      throw new ForbiddenException(
        `Tài khoản đang bị tạm khóa do nhập sai mật khẩu 5 lần liên tiếp (BR04). Vui lòng thử lại sau khoảng ${remainMin} phút.`,
      );
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      const nextCount = Number(user.failed_login_count || 0) + 1;
      if (nextCount >= 5) {
        const lockUntil = new Date(Date.now() + 15 * 60 * 1000);
        await this.db.query(
          `UPDATE users SET failed_login_count = $1, locked_until = $2, updated_at = NOW() WHERE id = $3`,
          [nextCount, lockUntil.toISOString(), user.id],
        );
        await this.audit.log({
          actorId: user.id,
          actorRole: user.role_code,
          branchId: user.branch_id,
          action: 'LOCK_ACCOUNT',
          entityName: 'users',
          entityId: user.id,
          afterData: { failed_login_count: nextCount, locked_until: lockUntil.toISOString() },
          ipAddress: ip,
        });
        throw new ForbiddenException(
          'Bạn đã nhập sai mật khẩu 5 lần liên tiếp. Tài khoản bị khóa tạm thời trong 15 phút (BR04).',
        );
      } else {
        await this.db.query(
          `UPDATE users SET failed_login_count = $1, updated_at = NOW() WHERE id = $2`,
          [nextCount, user.id],
        );
        await this.audit.log({
          actorId: user.id,
          actorRole: user.role_code,
          branchId: user.branch_id,
          action: 'LOGIN_FAILED',
          entityName: 'users',
          entityId: user.id,
          afterData: { failed_login_count: nextCount },
          ipAddress: ip,
        });
        throw new UnauthorizedException(
          `Mật khẩu không chính xác (đã sai ${nextCount}/5 lần — sai 5 lần tài khoản sẽ khóa 15 phút).`,
        );
      }
    }

    // Đăng nhập thành công: reset bộ đếm sai
    await this.db.query(
      `UPDATE users SET failed_login_count = 0, locked_until = NULL, updated_at = NOW() WHERE id = $1`,
      [user.id],
    );
    const tokens = await this.issueTokens(user.id, user.role_code, user.branch_id);

    await this.audit.log({
      actorId: user.id,
      actorRole: user.role_code,
      branchId: user.branch_id,
      action: 'LOGIN_SUCCESS',
      entityName: 'users',
      entityId: user.id,
      afterData: { email: user.email, role: user.role_code },
      ipAddress: ip,
    });

    return {
      ...tokens,
      user: {
        userId: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.full_name,
        roleCode: user.role_code,
        roleName: user.role_name,
        branchId: user.branch_id,
        branchName: user.branch_name,
        doctorId: user.doctor_id,
        patientId: user.patient_id,
      },
    };
  }

  async refresh(refreshToken: string) {
    if (!refreshToken) throw new UnauthorizedException('Thiếu Refresh Token.');
    const hash = this.hashToken(refreshToken);
    const res = await this.db.query(
      `SELECT rt.*, u.status, u.branch_id, r.code AS role_code
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > NOW()`,
      [hash],
    );
    const row = res.rows[0];
    if (!row || row.status !== 'ACTIVE') {
      throw new UnauthorizedException('Phiên làm việc đã hết hạn hoặc bị thu hồi.');
    }
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);
    return this.issueTokens(row.user_id, row.role_code, row.branch_id);
  }

  async logout(user: AuthUser, refreshToken?: string, ip?: string) {
    if (refreshToken) {
      await this.db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND user_id = $2`,
        [this.hashToken(refreshToken), user.userId],
      );
    } else {
      await this.db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [user.userId],
      );
    }
    await this.audit.log({
      actorId: user.userId,
      actorRole: user.roleCode,
      branchId: user.branchId,
      action: 'LOGOUT',
      entityName: 'users',
      entityId: user.userId,
      ipAddress: ip,
    });
    return { message: 'Đăng xuất và thu hồi phiên làm việc thành công.' };
  }

  async updateProfile(user: AuthUser, dto: { fullName?: string; phone?: string }, ip?: string) {
    const cur = (await this.db.query(`SELECT full_name, phone FROM users WHERE id = $1`, [user.userId])).rows[0];
    const nextName = (dto.fullName || cur.full_name).trim();
    const nextPhone = (dto.phone || cur.phone).trim();
    try {
      await this.db.query(
        `UPDATE users SET full_name = $1, phone = $2, updated_at = NOW() WHERE id = $3`,
        [nextName, nextPhone, user.userId],
      );
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Số điện thoại đã được sử dụng bởi tài khoản khác.');
      throw e;
    }
    await this.audit.log({
      actorId: user.userId,
      actorRole: user.roleCode,
      branchId: user.branchId,
      action: 'UPDATE_PROFILE',
      entityName: 'users',
      entityId: user.userId,
      beforeData: cur,
      afterData: { full_name: nextName, phone: nextPhone },
      ipAddress: ip,
    });
    return { fullName: nextName, phone: nextPhone };
  }

  async changePassword(user: AuthUser, oldPassword: string, newPassword: string, ip?: string) {
    if (!newPassword || newPassword.length < 6) {
      throw new BadRequestException('Mật khẩu mới phải có tối thiểu 6 ký tự.');
    }
    const row = (await this.db.query(`SELECT password_hash FROM users WHERE id = $1`, [user.userId])).rows[0];
    const ok = await bcrypt.compare(oldPassword || '', row.password_hash);
    if (!ok) {
      throw new BadRequestException('Mật khẩu hiện tại không chính xác.');
    }
    const nextHash = await bcrypt.hash(newPassword, 10);
    await this.db.query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [nextHash, user.userId]);
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [user.userId]);
    await this.audit.log({
      actorId: user.userId,
      actorRole: user.roleCode,
      branchId: user.branchId,
      action: 'CHANGE_PASSWORD',
      entityName: 'users',
      entityId: user.userId,
      ipAddress: ip,
    });
    return { message: 'Đổi mật khẩu thành công.' };
  }

  // ==================== FR02: QUẢN LÝ NGƯỜI DÙNG & PHÂN QUYỀN ====================
  async listRoles() {
    const res = await this.db.query(
      `SELECT r.*,
              COALESCE(
                (SELECT json_agg(p.code ORDER BY p.code)
                 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                 WHERE rp.role_id = r.id), '[]'::json
              ) AS permissions
       FROM roles r ORDER BY r.code`,
    );
    return res.rows;
  }

  async listUsers(actor: AuthUser, query: { roleCode?: string; branchId?: string; status?: string; search?: string }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    // BR01: Quản lý chi nhánh chỉ xem nhân sự thuộc chi nhánh mình
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      wheres.push(`u.branch_id = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`u.branch_id = $${p++}`);
      params.push(query.branchId);
    }

    if (query.roleCode) {
      wheres.push(`r.code = $${p++}`);
      params.push(query.roleCode);
    }
    if (query.status) {
      wheres.push(`u.status = $${p++}`);
      params.push(query.status);
    }
    if (query.search) {
      wheres.push(`(u.full_name ILIKE $${p} OR u.email ILIKE $${p} OR u.phone ILIKE $${p})`);
      params.push(`%${query.search}%`);
      p++;
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.branch_id, u.failed_login_count, u.locked_until, u.created_at,
              r.id AS role_id, r.code AS role_code, r.name AS role_name,
              b.name AS branch_name, b.code AS branch_code
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN branches b ON b.id = u.branch_id
       ${whereSql}
       ORDER BY u.created_at DESC`,
      params,
    );
    return res.rows;
  }

  async createUser(
    actor: AuthUser,
    dto: {
      fullName: string;
      email: string;
      phone: string;
      password?: string;
      roleCode: RoleCode;
      branchId?: string | null;
      patientId?: string | null;
    },
    ip?: string,
  ) {
    // BR01: Lễ tân chỉ được cấp tài khoản cho Bệnh nhân (FR02-02)
    if (actor.roleCode === ROLE_CODES.RECEPTIONIST && dto.roleCode !== ROLE_CODES.PATIENT) {
      throw new ForbiddenException('Lễ tân chỉ được phép cấp tài khoản cho vai trò Bệnh nhân.');
    }
    // BR01: Quản lý chi nhánh chỉ được tạo nhân sự thuộc chi nhánh mình (không được tạo Admin/QL chuỗi)
    let targetBranchId = dto.branchId || null;
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER) {
      if (dto.roleCode === ROLE_CODES.ADMIN || dto.roleCode === ROLE_CODES.CHAIN_MANAGER) {
        throw new ForbiddenException('Quản lý chi nhánh không được phép tạo tài khoản Admin hoặc Quản lý chuỗi.');
      }
      if (dto.roleCode !== ROLE_CODES.PATIENT) {
        targetBranchId = actor.branchId;
      }
    }

    // Bắt buộc branchId với Quản lý chi nhánh, Bác sĩ, Lễ tân (BR01)
    if (
      ([ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.DOCTOR, ROLE_CODES.RECEPTIONIST] as string[]).includes(dto.roleCode) &&
      !targetBranchId
    ) {
      throw new BadRequestException('Vai trò Quản lý chi nhánh, Bác sĩ và Lễ tân bắt buộc phải gắn với một chi nhánh (BR01).');
    }

    const roleRow = (await this.db.query(`SELECT id FROM roles WHERE code = $1`, [dto.roleCode])).rows[0];
    if (!roleRow) throw new BadRequestException('Vai trò không hợp lệ.');

    const rawPassword = dto.password || 'Sing@2026';
    const hash = await bcrypt.hash(rawPassword, 10);

    try {
      const created = await this.db.transaction(async (tx) => {
        const uRes = await tx.query(
          `INSERT INTO users (role_id, branch_id, full_name, email, phone, password_hash, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
           RETURNING id, full_name, email, phone, status, branch_id, created_at`,
          [roleRow.id, targetBranchId, dto.fullName.trim(), dto.email.trim().toLowerCase(), dto.phone.trim(), hash],
        );
        const u = uRes.rows[0];

        if (dto.patientId) {
          await tx.query(`UPDATE patients SET user_id = $1 WHERE id = $2`, [u.id, dto.patientId]);
        }

        await this.audit.log(
          {
            actorId: actor.userId,
            actorRole: actor.roleCode,
            branchId: targetBranchId || actor.branchId,
            action: 'CREATE_USER',
            entityName: 'users',
            entityId: u.id,
            afterData: { email: u.email, roleCode: dto.roleCode, branchId: targetBranchId },
            ipAddress: ip,
          },
          tx,
        );
        return u;
      });
      return { ...created, roleCode: dto.roleCode, initialPassword: rawPassword };
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException('Email hoặc Số điện thoại đã tồn tại trong hệ thống.');
      }
      throw e;
    }
  }

  async updateUser(
    actor: AuthUser,
    id: string,
    dto: { fullName?: string; phone?: string; roleCode?: RoleCode; branchId?: string | null; status?: string; unlock?: boolean },
    ip?: string,
  ) {
    const existing = (
      await this.db.query(
        `SELECT u.*, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
        [id],
      )
    ).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy tài khoản.');

    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Không thể cập nhật tài khoản thuộc chi nhánh khác (BR01).');
    }

    let nextRoleId = existing.role_id;
    let nextRoleCode = existing.role_code;
    if (dto.roleCode && actor.roleCode === ROLE_CODES.ADMIN) {
      const rRow = (await this.db.query(`SELECT id FROM roles WHERE code = $1`, [dto.roleCode])).rows[0];
      if (!rRow) throw new BadRequestException('Vai trò không hợp lệ.');
      nextRoleId = rRow.id;
      nextRoleCode = dto.roleCode;
    }

    const nextBranchId = dto.branchId !== undefined ? dto.branchId : existing.branch_id;
    const nextStatus = dto.status || existing.status;
    const nextName = dto.fullName ? dto.fullName.trim() : existing.full_name;
    const nextPhone = dto.phone ? dto.phone.trim() : existing.phone;

    await this.db.transaction(async (tx) => {
      await tx.query(
        `UPDATE users
         SET full_name = $1, phone = $2, role_id = $3, branch_id = $4, status = $5,
             failed_login_count = CASE WHEN $6 THEN 0 ELSE failed_login_count END,
             locked_until = CASE WHEN $6 THEN NULL ELSE locked_until END,
             updated_at = NOW()
         WHERE id = $7`,
        [nextName, nextPhone, nextRoleId, nextBranchId, nextStatus, Boolean(dto.unlock), id],
      );

      // BR03: Khi vô hiệu hóa tài khoản -> thu hồi toàn bộ refresh_tokens đang hoạt động
      if (nextStatus === 'INACTIVE') {
        await tx.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
      }

      await this.audit.log(
        {
          actorId: actor.userId,
          actorRole: actor.roleCode,
          branchId: nextBranchId || actor.branchId,
          action: nextStatus === 'INACTIVE' ? 'DEACTIVATE_USER' : 'UPDATE_USER',
          entityName: 'users',
          entityId: id,
          beforeData: { full_name: existing.full_name, status: existing.status, role_code: existing.role_code, branch_id: existing.branch_id },
          afterData: { full_name: nextName, status: nextStatus, role_code: nextRoleCode, branch_id: nextBranchId, unlocked: Boolean(dto.unlock) },
          ipAddress: ip,
        },
        tx,
      );
    });

    return { id, fullName: nextName, phone: nextPhone, roleCode: nextRoleCode, branchId: nextBranchId, status: nextStatus };
  }
}

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DatabaseService } from '../../database/database.service';
import { AuthUser, RoleCode } from '../../common/constants';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly db: DatabaseService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_ACCESS_SECRET || 'nhakhoasing_access_secret_2026_strong_key',
    });
  }

  async validate(payload: { sub: string }): Promise<AuthUser> {
    const res = await this.db.query(
      `SELECT u.id, u.email, u.phone, u.full_name, u.status, u.branch_id,
              r.code AS role_code, r.name AS role_name,
              b.name AS branch_name,
              d.id AS doctor_id,
              p.id AS patient_id
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN branches b ON b.id = u.branch_id
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN patients p ON p.user_id = u.id
       WHERE u.id = $1`,
      [payload.sub],
    );
    const row = res.rows[0];
    if (!row || row.status !== 'ACTIVE') {
      throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.');
    }
    return {
      userId: row.id,
      email: row.email,
      phone: row.phone,
      fullName: row.full_name,
      roleCode: row.role_code as RoleCode,
      roleName: row.role_name,
      branchId: row.branch_id,
      branchName: row.branch_name,
      doctorId: row.doctor_id,
      patientId: row.patient_id,
    };
  }
}

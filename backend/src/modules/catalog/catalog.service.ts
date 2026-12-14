import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ==================== FR03: CHI NHÁNH ====================
  async listBranches(onlyActive = false) {
    const res = await this.db.query(
      `SELECT b.*,
              (SELECT COUNT(*)::int FROM doctors d WHERE d.branch_id = b.id AND d.status = 'ACTIVE') AS active_doctors,
              (SELECT COUNT(*)::int FROM time_slots ts WHERE ts.branch_id = b.id AND ts.is_active = true) AS active_slots
       FROM branches b
       ${onlyActive ? 'WHERE b.is_active = true' : ''}
       ORDER BY b.code`,
    );
    return res.rows;
  }

  async createBranch(
    actor: AuthUser,
    dto: { code: string; name: string; address: string; phone: string; openTime?: string; closeTime?: string },
    ip?: string,
  ) {
    const openTime = dto.openTime || '08:00';
    const closeTime = dto.closeTime || '19:00';
    if (openTime >= closeTime) {
      throw new BadRequestException('Giờ mở cửa phải nhỏ hơn giờ đóng cửa.');
    }
    try {
      const res = await this.db.query(
        `INSERT INTO branches (code, name, address, phone, open_time, close_time)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [dto.code.trim().toUpperCase(), dto.name.trim(), dto.address.trim(), dto.phone.trim(), openTime, closeTime],
      );
      const b = res.rows[0];
      await this.audit.log({
        actorId: actor.userId,
        actorRole: actor.roleCode,
        branchId: b.id,
        action: 'CREATE_BRANCH',
        entityName: 'branches',
        entityId: b.id,
        afterData: b,
        ipAddress: ip,
      });
      return b;
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Mã chi nhánh đã tồn tại.');
      throw e;
    }
  }

  async updateBranch(
    actor: AuthUser,
    id: string,
    dto: { name?: string; address?: string; phone?: string; openTime?: string; closeTime?: string; isActive?: boolean },
    ip?: string,
  ) {
    const existing = (await this.db.query(`SELECT * FROM branches WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy chi nhánh.');

    // BR01: Quản lý chi nhánh chỉ được sửa chi nhánh mình phụ trách
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && actor.branchId !== id) {
      throw new ForbiddenException('Bạn chỉ được phép chỉnh sửa thông tin chi nhánh mình phụ trách (BR01).');
    }

    const openTime = dto.openTime || existing.open_time;
    const closeTime = dto.closeTime || existing.close_time;
    if (String(openTime) >= String(closeTime)) {
      throw new BadRequestException('Giờ mở cửa phải nhỏ hơn giờ đóng cửa.');
    }

    let affectedFutureAppointments = 0;
    if (dto.isActive === false && existing.is_active === true) {
      if (actor.roleCode !== ROLE_CODES.ADMIN) {
        throw new ForbiddenException('Chỉ Quản trị hệ thống mới được ngừng hoạt động chi nhánh.');
      }
      const cnt = await this.db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM appointments
         WHERE branch_id = $1 AND status IN ('BOOKED', 'CONFIRMED') AND appointment_date >= CURRENT_DATE`,
        [id],
      );
      affectedFutureAppointments = Number(cnt.rows[0]?.cnt || 0);
    }

    const res = await this.db.query(
      `UPDATE branches
       SET name = $1, address = $2, phone = $3, open_time = $4, close_time = $5, is_active = $6
       WHERE id = $7 RETURNING *`,
      [
        dto.name?.trim() || existing.name,
        dto.address?.trim() || existing.address,
        dto.phone?.trim() || existing.phone,
        openTime,
        closeTime,
        dto.isActive !== undefined ? dto.isActive : existing.is_active,
        id,
      ],
    );
    const updated = res.rows[0];

    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: id,
      action: dto.isActive === false ? 'DEACTIVATE_BRANCH' : 'UPDATE_BRANCH',
      entityName: 'branches',
      entityId: id,
      beforeData: existing,
      afterData: updated,
      ipAddress: ip,
    });

    return {
      ...updated,
      warning:
        affectedFutureAppointments > 0
          ? `Lưu ý (BR03): Chi nhánh hiện còn ${affectedFutureAppointments} lịch hẹn tương lai đang mở cần điều phối.`
          : null,
    };
  }

  // ==================== FR04: KHUNG GIỜ KHÁM CHUẨN ====================
  async listTimeSlots(branchId?: string) {
    const res = await this.db.query(
      `SELECT ts.*, b.name AS branch_name, b.code AS branch_code
       FROM time_slots ts
       JOIN branches b ON b.id = ts.branch_id
       ${branchId ? 'WHERE ts.branch_id = $1' : ''}
       ORDER BY b.code, ts.start_time`,
      branchId ? [branchId] : [],
    );
    return res.rows;
  }

  async createTimeSlot(
    actor: AuthUser,
    dto: { branchId: string; slotCode: string; startTime: string; endTime: string },
    ip?: string,
  ) {
    const targetBranch = actor.roleCode === ROLE_CODES.BRANCH_MANAGER ? actor.branchId : dto.branchId;
    if (!targetBranch) throw new BadRequestException('Vui lòng chọn chi nhánh.');
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && dto.branchId && dto.branchId !== actor.branchId) {
      throw new ForbiddenException('Quản lý chi nhánh chỉ được cấu hình khung giờ của chi nhánh mình (BR01).');
    }
    if (dto.startTime >= dto.endTime) {
      throw new BadRequestException('Giờ bắt đầu phải nhỏ hơn giờ kết thúc.');
    }
    try {
      const res = await this.db.query(
        `INSERT INTO time_slots (branch_id, slot_code, start_time, end_time)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [targetBranch, dto.slotCode.trim().toUpperCase(), dto.startTime, dto.endTime],
      );
      const slot = res.rows[0];
      await this.audit.log({
        actorId: actor.userId,
        actorRole: actor.roleCode,
        branchId: targetBranch,
        action: 'CREATE_TIME_SLOT',
        entityName: 'time_slots',
        entityId: slot.id,
        afterData: slot,
        ipAddress: ip,
      });
      return slot;
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Mã khung giờ hoặc khoảng giờ này đã tồn tại tại chi nhánh.');
      throw e;
    }
  }

  async updateTimeSlot(actor: AuthUser, id: string, dto: { isActive?: boolean; startTime?: string; endTime?: string }, ip?: string) {
    const existing = (await this.db.query(`SELECT * FROM time_slots WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy khung giờ.');
    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Không có quyền chỉnh sửa khung giờ của chi nhánh khác (BR01).');
    }

    const st = dto.startTime || existing.start_time;
    const et = dto.endTime || existing.end_time;
    if (String(st) >= String(et)) throw new BadRequestException('Giờ bắt đầu phải nhỏ hơn giờ kết thúc.');

    let affected = 0;
    if (dto.isActive === false) {
      const cnt = await this.db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM appointments
         WHERE time_slot_id = $1 AND status IN ('BOOKED', 'CONFIRMED') AND appointment_date >= CURRENT_DATE`,
        [id],
      );
      affected = Number(cnt.rows[0]?.cnt || 0);
    }

    const res = await this.db.query(
      `UPDATE time_slots SET start_time = $1, end_time = $2, is_active = $3 WHERE id = $4 RETURNING *`,
      [st, et, dto.isActive !== undefined ? dto.isActive : existing.is_active, id],
    );
    const updated = res.rows[0];
    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: existing.branch_id,
      action: 'UPDATE_TIME_SLOT',
      entityName: 'time_slots',
      entityId: id,
      beforeData: existing,
      afterData: updated,
      ipAddress: ip,
    });
    return {
      ...updated,
      warning: affected > 0 ? `Cảnh báo (BR03): Khung giờ đang có ${affected} lịch hẹn tương lai bị ảnh hưởng.` : null,
    };
  }

  // ==================== FR05: DANH MỤC DỊCH VỤ TOÀN CHUỖI (BR02) ====================
  async listServices(onlyActive = false) {
    const res = await this.db.query(
      `SELECT * FROM services ${onlyActive ? 'WHERE is_active = true' : ''} ORDER BY code`,
    );
    return res.rows;
  }

  async createService(
    actor: AuthUser,
    dto: { code: string; name: string; defaultDurationMin: number; description?: string },
    ip?: string,
  ) {
    if (!dto.defaultDurationMin || Number(dto.defaultDurationMin) <= 0) {
      throw new BadRequestException('Thời lượng dự kiến của dịch vụ phải lớn hơn 0 phút.');
    }
    try {
      const res = await this.db.query(
        `INSERT INTO services (code, name, default_duration_min, description)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [dto.code.trim().toUpperCase(), dto.name.trim(), Number(dto.defaultDurationMin), dto.description || null],
      );
      const svc = res.rows[0];
      await this.audit.log({
        actorId: actor.userId,
        actorRole: actor.roleCode,
        action: 'CREATE_SERVICE',
        entityName: 'services',
        entityId: svc.id,
        afterData: svc,
        ipAddress: ip,
      });
      return svc;
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Mã hoặc tên dịch vụ đã tồn tại.');
      throw e;
    }
  }

  async updateService(
    actor: AuthUser,
    id: string,
    dto: { name?: string; defaultDurationMin?: number; description?: string; isActive?: boolean },
    ip?: string,
  ) {
    const existing = (await this.db.query(`SELECT * FROM services WHERE id = $1`, [id])).rows[0];
    if (!existing) throw new NotFoundException('Không tìm thấy dịch vụ.');

    const dur = dto.defaultDurationMin !== undefined ? Number(dto.defaultDurationMin) : existing.default_duration_min;
    if (dur <= 0) throw new BadRequestException('Thời lượng dự kiến phải lớn hơn 0 phút.');

    try {
      const res = await this.db.query(
        `UPDATE services SET name = $1, default_duration_min = $2, description = $3, is_active = $4
         WHERE id = $5 RETURNING *`,
        [
          dto.name?.trim() || existing.name,
          dur,
          dto.description !== undefined ? dto.description : existing.description,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
          id,
        ],
      );
      const updated = res.rows[0];
      await this.audit.log({
        actorId: actor.userId,
        actorRole: actor.roleCode,
        action: dto.isActive === false ? 'DEACTIVATE_SERVICE' : 'UPDATE_SERVICE',
        entityName: 'services',
        entityId: id,
        beforeData: existing,
        afterData: updated,
        ipAddress: ip,
      });
      return updated;
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Tên dịch vụ đã tồn tại.');
      throw e;
    }
  }
}

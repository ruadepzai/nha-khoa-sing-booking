import { Injectable } from '@nestjs/common';
import { DatabaseService, DbExecutor } from '../../database/database.service';
import { normalizeIp } from '../../common/constants';

export interface AuditInput {
  actorId?: string | null;
  actorRole: string;
  branchId?: string | null;
  action: string;
  entityName: string;
  entityId?: string | null;
  beforeData?: any;
  afterData?: any;
  ipAddress?: string | null;
}

function sanitize(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj ?? null;
  const copy: any = Array.isArray(obj) ? [...obj] : { ...obj };
  for (const key of ['password', 'password_hash', 'passwordHash', 'token_hash', 'refreshToken', 'accessToken']) {
    if (key in copy) copy[key] = '[REDACTED]';
  }
  return copy;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async log(input: AuditInput, executor?: DbExecutor): Promise<void> {
    const exec = executor || this.db;
    await exec.query(
      `INSERT INTO audit_logs
       (actor_id, actor_role, branch_id, action, entity_name, entity_id, before_data, after_data, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        input.actorId || null,
        input.actorRole,
        input.branchId || null,
        input.action,
        input.entityName,
        input.entityId || null,
        input.beforeData ? JSON.stringify(sanitize(input.beforeData)) : null,
        input.afterData ? JSON.stringify(sanitize(input.afterData)) : null,
        normalizeIp(input.ipAddress),
      ],
    );
  }

  async findAll(query: {
    action?: string;
    entityName?: string;
    branchId?: string;
    actorId?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
    limit?: number;
  }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (query.action) {
      wheres.push(`a.action = $${p++}`);
      params.push(query.action);
    }
    if (query.entityName) {
      wheres.push(`a.entity_name = $${p++}`);
      params.push(query.entityName);
    }
    if (query.branchId) {
      wheres.push(`a.branch_id = $${p++}`);
      params.push(query.branchId);
    }
    if (query.actorId) {
      wheres.push(`a.actor_id = $${p++}`);
      params.push(query.actorId);
    }
    if (query.fromDate) {
      wheres.push(`a.created_at >= $${p++}::timestamptz`);
      params.push(query.fromDate);
    }
    if (query.toDate) {
      wheres.push(`a.created_at <= ($${p++}::date + INTERVAL '1 day')`);
      params.push(query.toDate);
    }
    if (query.search) {
      wheres.push(`(a.action ILIKE $${p} OR a.entity_name ILIKE $${p} OR u.full_name ILIKE $${p} OR a.after_data::text ILIKE $${p})`);
      params.push(`%${query.search}%`);
      p++;
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(10, Number(query.limit) || 100));

    const res = await this.db.query(
      `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email, b.name AS branch_name
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       LEFT JOIN branches b ON b.id = a.branch_id
       ${whereSql}
       ORDER BY a.created_at DESC
       LIMIT ${limit}`,
      params,
    );
    return res.rows;
  }
}

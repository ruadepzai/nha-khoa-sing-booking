import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './decorators';
import { AuthUser, RoleCode, normalizeIp } from './constants';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const req = context.switchToHttp().getRequest();
    const user: AuthUser | undefined = req.user;
    if (!user || !requiredRoles.includes(user.roleCode)) {
      // BR12: Ghi nhận truy cập bị từ chối vào audit_logs
      if (user) {
        await this.db
          .query(
            `INSERT INTO audit_logs (actor_id, actor_role, branch_id, action, entity_name, after_data, ip_address)
             VALUES ($1, $2, $3, 'ACCESS_DENIED', 'HTTP_ENDPOINT', $4, $5)`,
            [
              user.userId,
              user.roleCode,
              user.branchId,
              JSON.stringify({ method: req.method, path: req.originalUrl, requiredRoles }),
              normalizeIp(req.ip),
            ],
          )
          .catch(() => undefined);
      }
      throw new ForbiddenException('Bạn không có quyền thực hiện chức năng này (RBAC).');
    }
    return true;
  }
}

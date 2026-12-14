import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditService } from './audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { Roles } from '../../common/decorators';
import { ROLE_CODES } from '../../common/constants';

@ApiTags('FR17 — Nhật ký kiểm toán (Audit Log)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Roles(ROLE_CODES.ADMIN)
  async list(
    @Query('action') action?: string,
    @Query('entityName') entityName?: string,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.auditService.findAll({
      action,
      entityName,
      branchId,
      fromDate,
      toDate,
      search,
      limit: limit ? Number(limit) : 100,
    });
  }
}

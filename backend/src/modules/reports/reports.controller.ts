import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR16 — Dashboard & Báo cáo Thống kê')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.BRANCH_MANAGER)
  dashboard(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.reportsService.getDashboard(user, { branchId, fromDate, toDate });
  }

  @Get('export')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.BRANCH_MANAGER)
  async exportCsv(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    const csv = await this.reportsService.exportCsv(user, { branchId, fromDate, toDate });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="BaoCao_TaiKham_NhaKhoaSing.csv"');
    res.send(csv);
  }
}

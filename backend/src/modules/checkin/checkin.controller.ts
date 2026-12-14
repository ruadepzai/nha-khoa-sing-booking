import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CheckinService } from './checkin.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR13 & FR14 — Tiếp nhận (Check-in), Chuyển cơ sở (BR19) & Quá hạn (BR10)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class CheckinController {
  constructor(private readonly checkinService: CheckinService) {}

  @Get('checkin/lookup')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  lookup(@CurrentUser() user: AuthUser, @Query('q') q?: string, @Query('branchId') branchId?: string) {
    return this.checkinService.lookupForCheckin(user, q || '', branchId);
  }

  @Post('checkin/transfer-branch')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  transferBranch(
    @CurrentUser() user: AuthUser,
    @Body() body: { oldAppointmentId: string; branchId?: string },
    @Req() req: Request,
  ) {
    return this.checkinService.transferBranchAtomic(user, body.oldAppointmentId, body.branchId, req.ip);
  }

  @Post('checkin/:appointmentId/check-in')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  performCheckin(
    @CurrentUser() user: AuthUser,
    @Param('appointmentId') appointmentId: string,
    @Body() body: { simulatedOffsetMinutes?: number; doctorId?: string },
    @Req() req: Request,
  ) {
    return this.checkinService.performCheckin(user, appointmentId, body || {}, req.ip);
  }

  @Post('checkin/:appointmentId/late-approval')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  requestLateApproval(
    @CurrentUser() user: AuthUser,
    @Param('appointmentId') appointmentId: string,
    @Body() body: { lateMinutes: number; note?: string },
    @Req() req: Request,
  ) {
    return this.checkinService.requestLateApproval(user, appointmentId, body.lateMinutes, body.note, req.ip);
  }

  @Get('checkin/late-approvals')
  @Roles(ROLE_CODES.DOCTOR, ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  listLateApprovals(@CurrentUser() user: AuthUser) {
    return this.checkinService.listLateApprovals(user);
  }

  @Patch('checkin/late-approvals/:id/decide')
  @Roles(ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN)
  decideLateApproval(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { decision: 'APPROVED' | 'REJECTED'; note?: string },
    @Req() req: Request,
  ) {
    return this.checkinService.decideLateApproval(user, id, body.decision, body.note, req.ip);
  }

  @Get('checkin/waiting-queue')
  @Roles(ROLE_CODES.DOCTOR, ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  waitingQueue(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('doctorId') doctorId?: string) {
    return this.checkinService.getWaitingQueue(user, branchId, doctorId);
  }

  @Get('checkin/eod-pending')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  eodPending(@CurrentUser() user: AuthUser, @Query('date') date?: string) {
    return this.checkinService.listEndOfDayPending(user, date);
  }

  @Post('checkin/mark-no-show')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  markNoShow(@CurrentUser() user: AuthUser, @Body() body: { appointmentIds: string[]; note?: string }, @Req() req: Request) {
    return this.checkinService.markNoShow(user, body.appointmentIds, body.note, req.ip);
  }

  @Get('overdue')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.ADMIN)
  listOverdue(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string, @Query('doctorId') doctorId?: string) {
    return this.checkinService.listOverdue(user, { branchId, doctorId });
  }

  @Post('overdue/call-logs')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.DOCTOR, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  addCallLog(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.checkinService.addManualCallLog(user, body, req.ip);
  }
}

import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AppointmentsService } from './appointments.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR09, FR11 & FR12 — Yêu cầu Tái khám & Đặt / Đổi / Hủy Lịch hẹn')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class AppointmentsController {
  constructor(private readonly appointmentsService: AppointmentsService) {}

  @Get('followup-requests')
  listRequests(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
    @Query('search') search?: string,
    @Query('onlyNeedsSupport') onlyNeedsSupport?: string,
  ) {
    return this.appointmentsService.listFollowupRequests(user, {
      status,
      branchId,
      doctorId,
      search,
      onlyNeedsSupport: onlyNeedsSupport === 'true',
    });
  }

  @Post('followup-requests')
  @Roles(ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN)
  createRequest(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.appointmentsService.createFollowupRequest(user, body, req.ip);
  }

  @Patch('followup-requests/:id')
  @Roles(ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN, ROLE_CODES.PATIENT)
  updateRequest(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.appointmentsService.updateFollowupRequest(user, id, body, req.ip);
  }

  @Get('appointments')
  listAppointments(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('search') search?: string,
  ) {
    return this.appointmentsService.listAppointments(user, {
      branchId,
      doctorId,
      status,
      date,
      fromDate,
      toDate,
      search,
    });
  }

  @Post('appointments')
  @Roles(ROLE_CODES.PATIENT, ROLE_CODES.RECEPTIONIST, ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN)
  book(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.appointmentsService.bookAppointment(user, body, req.ip);
  }

  @Patch('appointments/:id/reschedule')
  @Roles(ROLE_CODES.PATIENT, ROLE_CODES.RECEPTIONIST, ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN)
  reschedule(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.appointmentsService.rescheduleAppointment(user, id, body, req.ip);
  }

  @Patch('appointments/:id/cancel')
  @Roles(ROLE_CODES.PATIENT, ROLE_CODES.RECEPTIONIST, ROLE_CODES.DOCTOR, ROLE_CODES.ADMIN)
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { cancelReason: string }, @Req() req: Request) {
    return this.appointmentsService.cancelAppointment(user, id, body.cancelReason, req.ip);
  }

  @Patch('appointments/:id/assign-doctor')
  @Roles(ROLE_CODES.RECEPTIONIST, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.ADMIN)
  assignDoctor(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { doctorId: string }, @Req() req: Request) {
    return this.appointmentsService.assignDoctor(user, id, body.doctorId, req.ip);
  }

  @Get('appointments/:id/histories')
  getHistories(@Param('id') id: string) {
    return this.appointmentsService.getHistories(id);
  }
}

import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { DoctorsService } from './doctors.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR06, FR07 & FR10 — Bác sĩ, Lịch làm việc & Tra cứu khung giờ trống')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class DoctorsController {
  constructor(private readonly doctorsService: DoctorsService) {}

  @Get('doctors')
  listDoctors(@Query('branchId') branchId?: string, @Query('status') status?: string) {
    return this.doctorsService.listDoctors({ branchId, status });
  }

  @Post('doctors')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  createDoctor(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.doctorsService.createDoctor(user, body, req.ip);
  }

  @Patch('doctors/:id')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  updateDoctor(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.doctorsService.updateDoctor(user, id, body, req.ip);
  }

  @Get('doctor-schedules')
  @Roles(
    ROLE_CODES.ADMIN,
    ROLE_CODES.CHAIN_MANAGER,
    ROLE_CODES.BRANCH_MANAGER,
    ROLE_CODES.RECEPTIONIST,
    ROLE_CODES.DOCTOR,
  )
  listSchedules(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.doctorsService.listSchedules(user, { branchId, doctorId, fromDate, toDate });
  }

  @Post('doctor-schedules')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.DOCTOR)
  upsertSchedule(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.doctorsService.upsertSchedule(user, body, req.ip);
  }

  @Get('slots/available')
  getAvailableSlots(
    @Query('branchId') branchId: string,
    @Query('date') date: string,
    @Query('doctorId') doctorId?: string,
  ) {
    return this.doctorsService.getAvailableSlots({ branchId, date, doctorId });
  }
}

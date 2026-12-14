import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { PatientsService } from './patients.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR08 — Quản lý Hồ sơ Bệnh nhân')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('patients')
export class PatientsController {
  constructor(private readonly patientsService: PatientsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('search') search?: string, @Query('branchId') branchId?: string) {
    return this.patientsService.listPatients(user, { search, branchId });
  }

  @Get('me')
  @Roles(ROLE_CODES.PATIENT)
  myProfile(@CurrentUser() user: AuthUser) {
    return this.patientsService.getPatientDetail(user, user.patientId || '');
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.patientsService.getPatientDetail(user, id);
  }

  @Post()
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.RECEPTIONIST)
  create(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.patientsService.createPatient(user, body, req.ip);
  }

  @Patch(':id')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.RECEPTIONIST)
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.patientsService.updatePatient(user, id, body, req.ip);
  }
}

import { Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR15 — Nhắc lịch tự động qua Email (BR11)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.RECEPTIONIST)
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.notificationsService.listNotifications(user, { status, type, branchId });
  }

  @Post('run-cron')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.RECEPTIONIST)
  runCron() {
    return this.notificationsService.runReminderCron();
  }

  @Post(':id/retry')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.RECEPTIONIST)
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request) {
    return this.notificationsService.retryNotification(user, id, req.ip);
  }
}

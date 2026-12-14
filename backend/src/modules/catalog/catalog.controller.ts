import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CatalogService } from './catalog.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@ApiTags('FR03, FR04 & FR05 — Quản lý Danh mục (Chi nhánh, Khung giờ, Dịch vụ)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('branches')
  listBranches(@Query('onlyActive') onlyActive?: string) {
    return this.catalogService.listBranches(onlyActive === 'true');
  }

  @Post('branches')
  @Roles(ROLE_CODES.ADMIN)
  createBranch(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.catalogService.createBranch(user, body, req.ip);
  }

  @Patch('branches/:id')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  updateBranch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.catalogService.updateBranch(user, id, body, req.ip);
  }

  @Get('time-slots')
  listTimeSlots(@Query('branchId') branchId?: string) {
    return this.catalogService.listTimeSlots(branchId);
  }

  @Post('time-slots')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  createTimeSlot(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.catalogService.createTimeSlot(user, body, req.ip);
  }

  @Patch('time-slots/:id')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  updateTimeSlot(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.catalogService.updateTimeSlot(user, id, body, req.ip);
  }

  @Get('services')
  listServices(@Query('onlyActive') onlyActive?: string) {
    return this.catalogService.listServices(onlyActive === 'true');
  }

  @Post('services')
  @Roles(ROLE_CODES.ADMIN)
  createService(@CurrentUser() user: AuthUser, @Body() body: any, @Req() req: Request) {
    return this.catalogService.createService(user, body, req.ip);
  }

  @Patch('services/:id')
  @Roles(ROLE_CODES.ADMIN)
  updateService(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: any, @Req() req: Request) {
    return this.catalogService.updateService(user, id, body, req.ip);
  }
}

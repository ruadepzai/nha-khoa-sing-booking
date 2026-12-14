import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from '../../common/roles.guard';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser, ROLE_CODES, RoleCode } from '../../common/constants';

@ApiTags('FR01 & FR02 — Xác thực, Tài khoản & Phân quyền RBAC')
@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('auth/login')
  login(@Body() body: { identifier: string; password: string }, @Req() req: Request) {
    return this.authService.login(body.identifier, body.password, req.ip);
  }

  @Post('auth/refresh')
  refresh(@Body() body: { refreshToken: string }) {
    return this.authService.refresh(body.refreshToken);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('auth/me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('auth/logout')
  logout(@CurrentUser() user: AuthUser, @Body() body: { refreshToken?: string }, @Req() req: Request) {
    return this.authService.logout(user, body?.refreshToken, req.ip);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('auth/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body() body: { fullName?: string; phone?: string }, @Req() req: Request) {
    return this.authService.updateProfile(user, body, req.ip);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('auth/change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: { oldPassword: string; newPassword: string },
    @Req() req: Request,
  ) {
    return this.authService.changePassword(user, body.oldPassword, body.newPassword, req.ip);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('roles')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.BRANCH_MANAGER)
  listRoles() {
    return this.authService.listRoles();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('users')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.CHAIN_MANAGER, ROLE_CODES.BRANCH_MANAGER)
  listUsers(
    @CurrentUser() user: AuthUser,
    @Query('roleCode') roleCode?: string,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.authService.listUsers(user, { roleCode, branchId, status, search });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Post('users')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER, ROLE_CODES.RECEPTIONIST)
  createUser(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      fullName: string;
      email: string;
      phone: string;
      password?: string;
      roleCode: RoleCode;
      branchId?: string | null;
      patientId?: string | null;
    },
    @Req() req: Request,
  ) {
    return this.authService.createUser(user, body, req.ip);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Patch('users/:id')
  @Roles(ROLE_CODES.ADMIN, ROLE_CODES.BRANCH_MANAGER)
  updateUser(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body()
    body: {
      fullName?: string;
      phone?: string;
      roleCode?: RoleCode;
      branchId?: string | null;
      status?: string;
      unlock?: boolean;
    },
    @Req() req: Request,
  ) {
    return this.authService.updateUser(user, id, body, req.ip);
  }
}

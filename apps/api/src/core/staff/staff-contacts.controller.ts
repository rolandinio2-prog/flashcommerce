import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { RecoveryRequestGuard } from '../../commerce/order/recovery-request.guard';
import { StaffRoles } from './staff-roles.decorator';
import { StaffRoleGuard } from './staff-role.guard';
import { StaffSessionGuard } from './staff-session.guard';
import type { StaffAuthenticatedRequest } from './staff.types';
import {
  type ContactInput,
  StaffContactsService,
} from './staff-contacts.service';

/** CRM stage 1: Administración → Contactos (design/crm/PLAN.md). */
@Controller('staff/contacts')
@UseGuards(StaffSessionGuard, StaffRoleGuard)
@StaffRoles('ADMIN', 'MANAGER')
export class StaffContactsController {
  constructor(private readonly contacts: StaffContactsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @Req() request: StaffAuthenticatedRequest,
    @Query('filter') filter?: string,
    @Query('q') q?: string,
  ) {
    return this.contacts.list(request.staff, filter, q);
  }

  @Get(':phone')
  @Header('Cache-Control', 'no-store')
  detail(
    @Req() request: StaffAuthenticatedRequest,
    @Param('phone') phone: string,
  ) {
    return this.contacts.detail(request.staff, phone);
  }

  @Post()
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  create(
    @Req() request: StaffAuthenticatedRequest,
    @Body() body: ContactInput,
  ) {
    return this.contacts.create(request.staff, body ?? {});
  }

  @Patch(':phone')
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  update(
    @Req() request: StaffAuthenticatedRequest,
    @Param('phone') phone: string,
    @Body() body: ContactInput,
  ) {
    return this.contacts.update(request.staff, phone, body ?? {});
  }
}

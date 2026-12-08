import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { StaffSessionGuard } from './staff-session.guard';
import { StaffRoleGuard } from './staff-role.guard';
import { StaffRoles } from './staff-roles.decorator';
import { StaffBranchWriteGuard } from './staff-branch-location.controller';
import type { StaffAuthenticatedRequest } from './staff.types';
import { StaffDeliveryZonesService } from './staff-delivery-zones.service';

/** W5 Administración, delivery: turn delivery on and keep the branch's zones (admins only). */
@Controller('staff/delivery-zones')
@UseGuards(StaffSessionGuard, StaffRoleGuard)
@StaffRoles('ADMIN')
export class StaffDeliveryZonesController {
  constructor(private readonly zones: StaffDeliveryZonesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Req() req: StaffAuthenticatedRequest) {
    return this.zones.get(req.staff);
  }

  @Put('enabled')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(StaffBranchWriteGuard)
  @Header('Cache-Control', 'no-store')
  setEnabled(@Req() req: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.zones.setEnabled(req.staff, body);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(StaffBranchWriteGuard)
  @Header('Cache-Control', 'no-store')
  create(@Req() req: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.zones.create(req.staff, body);
  }

  @Patch(':id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(StaffBranchWriteGuard)
  @Header('Cache-Control', 'no-store')
  update(
    @Req() req: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.zones.update(req.staff, id, body);
  }

  @Delete(':id')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(StaffBranchWriteGuard)
  @Header('Cache-Control', 'no-store')
  remove(@Req() req: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.zones.remove(req.staff, id);
  }
}

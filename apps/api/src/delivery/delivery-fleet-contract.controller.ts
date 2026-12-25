import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { StaffRoleGuard } from '../core/staff/staff-role.guard';
import { StaffRoles } from '../core/staff/staff-roles.decorator';
import { StaffSessionGuard } from '../core/staff/staff-session.guard';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { DeliveryFleetContractService } from './delivery-fleet-contract.service';

/** E4 «Contrato entre tienda y flota»: store branch side and fleet side (admins only). */
@Controller('staff/fleet-contracts')
@UseGuards(StaffSessionGuard, StaffRoleGuard)
@StaffRoles('ADMIN')
export class DeliveryFleetContractController {
  constructor(private readonly contracts: DeliveryFleetContractService) {}

  @Get('directory')
  @Header('Cache-Control', 'no-store')
  directory(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.directory(req.staff);
  }

  @Get('mine')
  @Header('Cache-Control', 'no-store')
  mine(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.storeContract(req.staff);
  }

  @Post('request')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  request(
    @Req() req: StaffAuthenticatedRequest,
    @Body() body?: { fleetId?: unknown },
  ) {
    return this.contracts.request(req.staff, body?.fleetId);
  }

  @Post('mine/cancel')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  cancel(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.cancel(req.staff);
  }

  @Post('mine/end')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  end(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.end(req.staff);
  }

  @Post('mine/accept-tariff')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  acceptTariff(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.acceptTariff(req.staff);
  }

  @Get('fleet')
  @Header('Cache-Control', 'no-store')
  fleet(@Req() req: StaffAuthenticatedRequest) {
    return this.contracts.fleetAdmin(req.staff);
  }

  @Put('fleet/profile')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  setProfile(
    @Req() req: StaffAuthenticatedRequest,
    @Body() body: { listed?: unknown },
  ) {
    return this.contracts.setProfile(req.staff, body);
  }

  @Post('fleet/:contractId/accept')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  accept(
    @Req() req: StaffAuthenticatedRequest,
    @Param('contractId') contractId: string,
  ) {
    return this.contracts.respond(req.staff, contractId, true);
  }

  @Post('fleet/:contractId/reject')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  reject(
    @Req() req: StaffAuthenticatedRequest,
    @Param('contractId') contractId: string,
  ) {
    return this.contracts.respond(req.staff, contractId, false);
  }
}

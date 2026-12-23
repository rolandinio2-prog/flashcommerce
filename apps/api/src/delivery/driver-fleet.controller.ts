import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { clientIpKey } from '../core/http/client-ip';
import { DriverFleetService } from './driver-fleet.service';
import { DriverPersonGuard } from './driver-person.guard';
import type { DriverPersonRequest } from './driver-person.guard';

/** FastPay Envíos E1: phone sign-in of the driver and their fleets. */
@Controller('driver')
export class DriverFleetController {
  constructor(private readonly fleets: DriverFleetService) {}

  @Get('auth/phone/status')
  status() {
    return this.fleets.status();
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('auth/phone/code')
  sendCode(@Req() request: Request, @Body() body: { phone?: unknown }) {
    return this.fleets.sendCode(body?.phone, clientIpKey(request.ip));
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('auth/phone/verify')
  verify(@Body() body: { phone?: unknown; code?: unknown }) {
    return this.fleets.verify(body?.phone, body?.code);
  }

  @UseGuards(DriverPersonGuard)
  @Get('fleets')
  overview(@Req() request: DriverPersonRequest) {
    return this.fleets.overview(this.person(request));
  }

  @UseGuards(DriverPersonGuard)
  @Post('fleets/invitations/:id/accept')
  accept(@Req() request: DriverPersonRequest, @Param('id') id: string) {
    return this.fleets.accept(this.person(request), id);
  }

  @UseGuards(DriverPersonGuard)
  @Post('fleets/invitations/:id/reject')
  reject(@Req() request: DriverPersonRequest, @Param('id') id: string) {
    return this.fleets.reject(this.person(request), id);
  }

  @UseGuards(DriverPersonGuard)
  @Post('fleets/:driverId/start')
  start(
    @Req() request: DriverPersonRequest,
    @Param('driverId') driverId: string,
  ) {
    return this.fleets.start(this.person(request), driverId);
  }

  @UseGuards(DriverPersonGuard)
  @Post('fleets/:driverId/leave')
  leave(
    @Req() request: DriverPersonRequest,
    @Param('driverId') driverId: string,
  ) {
    return this.fleets.leave(this.person(request), driverId);
  }

  @UseGuards(DriverPersonGuard)
  @Post('fleets/logout')
  logout(@Req() request: DriverPersonRequest) {
    return this.fleets.logout(this.person(request));
  }

  private person(request: DriverPersonRequest) {
    if (!request.driverPerson)
      throw new UnauthorizedException('Invalid driver credentials');
    return request.driverPerson;
  }
}

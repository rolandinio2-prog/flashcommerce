import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { SignupService, type SignupInput } from './signup.service';

/** A1 «Crear mi tienda»: public, rate limited per IP. */
@Controller('signup')
export class SignupController {
  constructor(private readonly signup: SignupService) {}

  @Get('plans')
  plans() {
    return this.signup.plans();
  }

  @Get('subdomain')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  subdomain(@Query('value') value?: string) {
    return this.signup.checkSubdomain(value);
  }

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  start(@Body() body: SignupInput) {
    return this.signup.start(body);
  }

  @Post('confirm')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 600_000 } })
  confirm(@Body() body: { token?: unknown }) {
    return this.signup.confirm(body?.token);
  }
}

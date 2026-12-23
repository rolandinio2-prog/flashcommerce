import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import { StaffRoles } from '../core/staff/staff-roles.decorator';
import { StaffRoleGuard } from '../core/staff/staff-role.guard';
import { StaffSessionGuard } from '../core/staff/staff-session.guard';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { CustomerSessionService } from '../customer-account/customer-session.service';
import { PromoDispatchService } from './promo-dispatch.service';
import { PromoSender } from './promo-sender';
import { PromotionsService } from './promotions.service';

/** Administración → Promociones (design/crm/PLAN.md, stage 2). */
@Controller('staff/promotions')
@UseGuards(StaffSessionGuard, StaffRoleGuard)
@StaffRoles('ADMIN', 'MANAGER')
export class StaffPromotionsController {
  constructor(
    private readonly promotions: PromotionsService,
    private readonly dispatch: PromoDispatchService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  overview(@Req() request: StaffAuthenticatedRequest) {
    return this.promotions.overview(request.staff);
  }

  @Get('audiences')
  @Header('Cache-Control', 'no-store')
  audiences(@Req() request: StaffAuthenticatedRequest) {
    return this.promotions.audiences(request.staff);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  detail(@Req() request: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.promotions.detail(request.staff, id);
  }

  @Post()
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async create(
    @Req() request: StaffAuthenticatedRequest,
    @Body()
    body:
      | {
          template?: unknown;
          body?: unknown;
          audience?: unknown;
          tag?: unknown;
          scheduledFor?: unknown;
        }
      | undefined,
  ) {
    const created = await this.promotions.create(request.staff, body ?? {});
    if (!created.scheduled) this.dispatch.kick();
    return created;
  }
}

/** Mi cuenta → Promociones, and whether promotions are on at all. */
@Controller('promotions')
export class PromotionsController {
  constructor(
    private readonly promotions: PromotionsService,
    private readonly sessions: CustomerSessionService,
    private readonly sender: PromoSender,
  ) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  status() {
    return { enabled: this.promotions.enabled };
  }

  @Get('account')
  @Header('Cache-Control', 'no-store')
  async account(@Headers('cookie') cookie: string | undefined) {
    const session = await this.sessions.find(cookie);
    return this.promotions.accountList(session.customerId);
  }

  @Delete('account/:id')
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async revoke(
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
  ) {
    const session = await this.sessions.find(cookie);
    return this.promotions.accountRevoke(session.customerId, id);
  }

  /** Staging only: what Meta's webhook would deliver when someone replies to a promotion. */
  @Post('simulated/inbound')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async simulatedInbound(
    @Body() body: { phone?: unknown; text?: unknown } | undefined,
  ) {
    if (this.sender.mode !== 'simulated') throw new NotFoundException();
    const phone = typeof body?.phone === 'string' ? body.phone : '';
    return { unsubscribed: await this.promotions.inbound(phone, body?.text) };
  }

  /** Meta's webhook verification. */
  @Get('whatsapp/webhook')
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    if (mode !== 'subscribe' || !this.sender.verifyToken(token))
      throw new ForbiddenException();
    return challenge;
  }

  /** Delivery statuses and replies from Meta, signed with the app secret. */
  @Post('whatsapp/webhook')
  @HttpCode(200)
  async webhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
  ) {
    if (!this.sender.validSignature(request.rawBody, signature))
      throw new ForbiddenException();
    const payload = request.body as WebhookPayload;
    for (const entry of payload?.entry ?? [])
      for (const change of entry?.changes ?? []) {
        const value = change?.value;
        for (const s of value?.statuses ?? [])
          if (typeof s?.id === 'string' && typeof s?.status === 'string')
            await this.promotions.status(
              s.id,
              s.status,
              ['number', 'string'].includes(typeof s.errors?.[0]?.code)
                ? String(s.errors?.[0]?.code)
                : undefined,
            );
        for (const m of value?.messages ?? [])
          if (m?.type === 'text' && typeof m.from === 'string')
            await this.promotions.inbound(
              m.from.replace(/^591/, ''),
              m.text?.body,
            );
      }
    return { ok: true };
  }
}

interface WebhookPayload {
  entry?: {
    changes?: {
      value?: {
        statuses?: {
          id?: unknown;
          status?: unknown;
          errors?: { code?: unknown }[];
        }[];
        messages?: {
          from?: unknown;
          type?: unknown;
          text?: { body?: unknown };
        }[];
      };
    }[];
  }[];
}

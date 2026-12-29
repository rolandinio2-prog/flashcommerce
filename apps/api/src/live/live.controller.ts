import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Redirect,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import { OPERATIONS_POLICY } from '../core/operations/operations-policy';
import { StaffService } from '../core/staff/staff.service';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { LiveAuctionsService } from './live-auctions.service';
import { LiveFollowsService } from './live-follows.service';
import { LiveHoldsService } from './live-holds.service';
import { LiveService } from './live.service';
import { LiveYoutubeService } from './live-youtube.service';

/** V4: Google sends the browser back here after the store allows (or refuses) YouTube access. */
@Controller('ops/live/youtube/callback')
export class YoutubeCallbackController {
  constructor(
    private readonly youtube: LiveYoutubeService,
    private readonly staff: StaffService,
  ) {}

  @Get()
  @Redirect()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async callback(
    @Headers('cookie') cookie?: string,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    // Not a guard: this is a page the browser opens, so a missing session goes back to Ops with a message.
    const token = this.staff.readSessionToken({ cookie });
    const who = token ? await this.staff.resolveSession(token) : null;
    const allowed =
      who &&
      !who.billingOnly &&
      !who.passwordChangeRequired &&
      OPERATIONS_POLICY['live.manage'].roles.includes(who.role);
    return {
      url: await this.youtube.callback(
        { code, state, error },
        allowed ? who : null,
      ),
      statusCode: 302,
    };
  }
}

/** R5a: live sessions managed from Ops. */
@Controller('ops/live')
@OperationsAccess()
export class OpsLiveController {
  constructor(
    private readonly live: LiveService,
    private readonly auctions: LiveAuctionsService,
    private readonly youtube: LiveYoutubeService,
    private readonly holds: LiveHoldsService,
  ) {}

  // V3 «Lo quiero»
  @Get('sessions/:id/holds')
  @OperationPermission('live.manage')
  listHolds(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.holds.list(r.staff, id);
  }

  @Patch('sessions/:id/hold-minutes')
  @OperationPermission('live.manage')
  holdMinutes(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { minutes?: unknown },
  ) {
    return this.holds.setMinutes(r.staff, id, body);
  }

  @Post('holds/:orderId/extend')
  @OperationPermission('live.manage')
  extendHold(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId') id: string,
  ) {
    return this.holds.extend(r.staff, id);
  }

  @Post('holds/:orderId/confirm')
  @OperationPermission('live.manage')
  confirmHold(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId') id: string,
  ) {
    return this.holds.confirm(r.staff, id);
  }

  // R5b auctions
  @Get('sessions/:id/auctions')
  @OperationPermission('live.manage')
  async listAuctions(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.live.get(r.staff, id);
    return this.auctions.list(r.staff, id);
  }

  @Post('sessions/:id/auctions')
  @OperationPermission('live.manage')
  async createAuction(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      productId?: unknown;
      startPrice?: unknown;
      minIncrement?: unknown;
      durationSeconds?: unknown;
      paymentMinutes?: unknown;
    },
  ) {
    await this.live.get(r.staff, id);
    return this.auctions.create(r.staff, id, body);
  }

  @Post('auctions/:auctionId/start')
  @OperationPermission('live.manage')
  startAuction(
    @Req() r: StaffAuthenticatedRequest,
    @Param('auctionId') id: string,
  ) {
    return this.auctions.start(r.staff, id);
  }

  @Post('auctions/:auctionId/cancel')
  @OperationPermission('live.manage')
  cancelAuction(
    @Req() r: StaffAuthenticatedRequest,
    @Param('auctionId') id: string,
  ) {
    return this.auctions.cancel(r.staff, id);
  }

  // V4: YouTube channel connection
  @Get('youtube')
  @OperationPermission('live.manage')
  youtubeStatus(@Req() r: StaffAuthenticatedRequest) {
    return this.youtube.status(r.staff);
  }

  @Post('youtube/connect')
  @OperationPermission('live.manage')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  youtubeConnect(@Req() r: StaffAuthenticatedRequest) {
    return this.youtube.connectUrl(r.staff);
  }

  @Delete('youtube')
  @OperationPermission('live.manage')
  youtubeDisconnect(@Req() r: StaffAuthenticatedRequest) {
    return this.youtube.disconnect(r.staff);
  }

  @Get('sessions')
  @OperationPermission('live.manage')
  list(@Req() r: StaffAuthenticatedRequest) {
    return this.live.list(r.staff);
  }

  @Post('sessions')
  @OperationPermission('live.manage')
  create(
    @Req() r: StaffAuthenticatedRequest,
    @Body()
    body: { title?: unknown; videoUrl?: unknown; scheduledFor?: unknown },
  ) {
    return this.live.create(r.staff, body);
  }

  @Get('sessions/:id')
  @OperationPermission('live.manage')
  get(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.live.get(r.staff, id);
  }

  @Patch('sessions/:id')
  @OperationPermission('live.manage')
  update(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      title?: unknown;
      videoUrl?: unknown;
      productIds?: unknown;
      pinnedProductId?: unknown;
      chatEnabled?: unknown;
      scheduledFor?: unknown;
    },
  ) {
    return this.live.update(r.staff, id, body);
  }

  @Post('sessions/:id/start')
  @OperationPermission('live.manage')
  start(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.live.start(r.staff, id);
  }

  @Post('sessions/:id/end')
  @OperationPermission('live.manage')
  end(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.live.end(r.staff, id);
  }

  @Get('sessions/:id/chat')
  @OperationPermission('live.manage')
  chat(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Query('after') after?: string,
  ) {
    return this.live.staffChat(r.staff, id, after);
  }

  @Post('sessions/:id/chat/:messageId/hide')
  @OperationPermission('live.manage')
  hide(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
  ) {
    return this.live.hideMessage(r.staff, id, messageId);
  }

  @Post('sessions/:id/chat/block')
  @OperationPermission('live.manage')
  block(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { customerId?: unknown },
  ) {
    return this.live.blockAuthor(
      r.staff,
      id,
      typeof body?.customerId === 'string' ? body.customerId : '',
    );
  }
}

/** R5a: public live page data and chat. */
@Controller('live')
export class PublicLiveController {
  constructor(
    private readonly live: LiveService,
    private readonly auctions: LiveAuctionsService,
    private readonly follows: LiveFollowsService,
    private readonly holds: LiveHoldsService,
  ) {}

  // V3 «Lo quiero»: name, phone and the phone's own id; no account.
  @Post('sessions/:id/holds')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  hold(
    @Param('id') id: string,
    @Body()
    body: {
      productId?: unknown;
      name?: unknown;
      phone?: unknown;
      holder?: unknown;
    },
  ) {
    return this.holds.hold(id, body);
  }

  @Post('sessions/:id/holds/mine')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  myHold(@Param('id') id: string, @Body() body: { holder?: unknown }) {
    return this.holds.mine(id, body);
  }

  // L3: a phone with the FastPay app follows a store or asks for one live.
  @Post('follows/state')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  followState(
    @Body()
    body: {
      tenant?: unknown;
      token?: unknown;
      platform?: unknown;
      sessionId?: unknown;
    },
  ) {
    return this.follows.state(body);
  }

  @Post('follows')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  follow(
    @Body()
    body: {
      tenant?: unknown;
      token?: unknown;
      platform?: unknown;
      follow?: unknown;
      source?: unknown;
    },
  ) {
    return this.follows.follow(body);
  }

  @Post('sessions/:id/remind')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  remind(
    @Param('id') id: string,
    @Body() body: { token?: unknown; platform?: unknown; on?: unknown },
  ) {
    return this.follows.remind(id, body);
  }

  @Get('sessions/:id/auction')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 90, ttl: 60_000 } })
  auction(@Param('id') id: string) {
    return this.auctions.publicState(id);
  }

  @Post('auctions/:auctionId/bids')
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  bid(
    @Param('auctionId') id: string,
    @Body() body: { amount?: unknown },
    @Headers('cookie') cookie?: string,
  ) {
    return this.auctions.bid(id, body, cookie);
  }

  @Get('auctions/:auctionId/me')
  @Header('Cache-Control', 'no-store')
  myResult(@Param('auctionId') id: string, @Headers('cookie') cookie?: string) {
    return this.auctions.myResult(id, cookie);
  }

  /** M1: lives on air and running auctions, for the marketplace home. */
  @Get('marketplace')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  marketplace() {
    return this.live.marketplace();
  }

  @Get('current')
  @Header('Cache-Control', 'no-store')
  current(@Query('tenant') tenant?: string, @Query('branch') branch?: string) {
    return this.live.current(tenant, branch);
  }

  /** L4: short-lived pass to hear the live's private realtime topic (read only). */
  @Post('sessions/:id/realtime')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  realtime(@Param('id') id: string) {
    return this.live.realtimePass(id);
  }

  @Post('sessions/:id/watch')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  watch(@Param('id') id: string, @Body() body: { viewer?: unknown }) {
    return this.live.watch(id, body);
  }

  @Get('sessions/:id/chat')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  messages(@Param('id') id: string, @Query('after') after?: string) {
    return this.live.publicMessages(id, after);
  }

  @Post('sessions/:id/chat')
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  post(
    @Param('id') id: string,
    @Body() body: { body?: unknown },
    @Headers('cookie') cookie?: string,
  ) {
    return this.live.postMessage(id, body, cookie);
  }
}

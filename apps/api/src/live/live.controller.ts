import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { LiveService } from './live.service';

/** R5a: live sessions managed from Ops. */
@Controller('ops/live')
@OperationsAccess()
export class OpsLiveController {
  constructor(private readonly live: LiveService) {}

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
  constructor(private readonly live: LiveService) {}

  @Get('current')
  @Header('Cache-Control', 'no-store')
  current(@Query('tenant') tenant?: string, @Query('branch') branch?: string) {
    return this.live.current(tenant, branch);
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

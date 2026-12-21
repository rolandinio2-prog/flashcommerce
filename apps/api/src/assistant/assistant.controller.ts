import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { AssistantInboxService } from './assistant-inbox.service';
import { AssistantService } from './assistant.service';

/** Whether the buyer chat is offered: the button is hidden while ASSISTANT_PROVIDER is off. */
@Controller('assistant/status')
export class AssistantStatusController {
  constructor(private readonly assistant: AssistantService) {}

  @Get()
  status() {
    return this.assistant.status();
  }
}

/** Buyer chat (design/chat/PLAN.md). The buyer proves the conversation is theirs with X-Chat-Token. */
@Controller('assistant/conversations')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  open(@Body() body: { tenant?: unknown; branch?: unknown }) {
    return this.assistant.open(body);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get(':id')
  read(
    @Param('id') id: string,
    @Headers('x-chat-token') token: string,
    @Query('after') after?: string,
  ) {
    return this.assistant.read(id, token, after);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(':id/messages')
  send(
    @Param('id') id: string,
    @Headers('x-chat-token') token: string,
    @Body() body: { text?: unknown; orders?: unknown; after?: unknown },
  ) {
    return this.assistant.send(id, token, body);
  }
}

/** Ops «Mensajes»: conversations handed to a person of this branch. */
@Controller('ops/messages')
@OperationsAccess()
export class OpsMessagesController {
  constructor(private readonly inbox: AssistantInboxService) {}

  @Get()
  @OperationPermission('messages.reply')
  list(@Req() r: StaffAuthenticatedRequest) {
    return this.inbox.list(r.staff);
  }

  @Get('unread')
  @OperationPermission('messages.reply')
  unread(@Req() r: StaffAuthenticatedRequest) {
    return this.inbox.unread(r.staff);
  }

  @Get(':id')
  @OperationPermission('messages.reply')
  get(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.inbox.get(r.staff, id);
  }

  @Post(':id/reply')
  @OperationPermission('messages.reply')
  reply(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { text?: unknown },
  ) {
    return this.inbox.reply(r.staff, id, body);
  }

  @Post(':id/close')
  @OperationPermission('messages.reply')
  close(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.inbox.close(r.staff, id);
  }
}

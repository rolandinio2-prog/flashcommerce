import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { PlatformAssistantService } from './platform-assistant.service';
import {
  PlatformSessionGuard,
  type PlatformRequest,
} from './platform-session.guard';

/** Chat stage C4: «Asistente» (usage and cost) and «Ayuda» (FastPay help inbox) in the platform console. */
@Controller('platform/assistant')
@UseGuards(PlatformSessionGuard)
export class PlatformAssistantController {
  constructor(private readonly assistant: PlatformAssistantService) {}

  @Get('usage')
  @Header('Cache-Control', 'no-store')
  usage(@Query('month') month?: string) {
    return this.assistant.usage(month);
  }

  @Get('help')
  @Header('Cache-Control', 'no-store')
  list(@Query('state') state?: string) {
    return this.assistant.list(state);
  }

  @Get('help/unread')
  @Header('Cache-Control', 'no-store')
  unread() {
    return this.assistant.unread();
  }

  @Get('help/:id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string) {
    return this.assistant.get(id);
  }

  @Post('help/:id/reply')
  @HttpCode(200)
  reply(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body() body: { text?: unknown },
  ) {
    return this.assistant.reply(req.platform!, id, body);
  }

  @Post('help/:id/close')
  @HttpCode(200)
  close(@Param('id') id: string) {
    return this.assistant.close(id);
  }
}

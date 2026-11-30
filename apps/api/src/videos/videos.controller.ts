import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import {
  cloudflareConfig,
  parseRange,
  verifyCloudflareSignature,
} from './video-provider';
import { VideosService } from './videos.service';

/** R5c: the business manages its product videos from Ops. */
@Controller('ops/videos')
@OperationsAccess()
export class OpsVideosController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  @OperationPermission('videos.manage')
  list(@Req() r: StaffAuthenticatedRequest) {
    return this.videos.list(r.staff);
  }

  @Post()
  @OperationPermission('videos.manage')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(
    @Req() r: StaffAuthenticatedRequest,
    @Body()
    body: { productId?: unknown; durationSeconds?: unknown; title?: unknown },
  ) {
    return this.videos.create(r.staff, body);
  }

  /** SIMULATED provider: raw video body (parsed in main.ts only when the simulator is on). */
  @Post(':id/file')
  @OperationPermission('videos.manage')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  upload(
    @Req() r: StaffAuthenticatedRequest & Request,
    @Param('id') id: string,
    @Headers('content-type') type: string | undefined,
  ) {
    return this.videos.receiveSimulated(r.staff, id, r.body, type);
  }

  @Patch(':id')
  @OperationPermission('videos.manage')
  update(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      published?: unknown;
      sortOrder?: unknown;
      title?: unknown;
      productId?: unknown;
    },
  ) {
    return this.videos.update(r.staff, id, body);
  }

  @Delete(':id')
  @OperationPermission('videos.manage')
  remove(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.videos.remove(r.staff, id);
  }
}

/** R5c: what the store reads, plus the Stream webhook. */
@Controller('catalog/videos')
export class PublicVideosController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  feed(@Query('tenant') tenant?: string, @Query('branch') branch?: string) {
    return this.videos.feed(tenant, branch);
  }

  @Post(':id/events')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  track(@Param('id') id: string, @Body() body: { type?: unknown }) {
    return this.videos.track(id, body?.type);
  }

  /** SIMULATED provider only: serves the file with byte ranges so the browser can seek. */
  @Get(':id/file')
  async file(
    @Param('id') id: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const f = await this.videos.readSimulatedFile(id);
    const size = f.bytes.length;
    res.setHeader('Content-Type', f.content_type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const r = parseRange(range, size);
    if (r === 'invalid') {
      res.setHeader('Content-Range', `bytes */${size}`);
      res.status(416).end();
      return;
    }
    if (!r) {
      res.setHeader('Content-Length', String(size));
      res.status(200).end(f.bytes);
      return;
    }
    res.setHeader('Content-Range', `bytes ${r.start}-${r.end}/${size}`);
    res.setHeader('Content-Length', String(r.end - r.start + 1));
    res.status(206).end(f.bytes.subarray(r.start, r.end + 1));
  }

  @Post('webhooks/cloudflare')
  @HttpCode(200)
  webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('webhook-signature') signature: string | undefined,
  ) {
    const secret = cloudflareConfig()?.webhookSecret ?? '';
    const raw = req.rawBody?.toString('utf8') ?? '';
    if (!verifyCloudflareSignature(signature, raw, secret))
      throw new UnauthorizedException();
    return this.videos.cloudflareReady(req.body);
  }
}

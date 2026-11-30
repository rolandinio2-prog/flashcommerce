import { Module } from '@nestjs/common';

import { OperationsModule } from '../core/operations/operations.module';
import {
  OpsVideosController,
  PublicVideosController,
} from './videos.controller';
import { VideosService } from './videos.service';

/** R5c: short product videos (Vende). */
@Module({
  imports: [OperationsModule],
  controllers: [OpsVideosController, PublicVideosController],
  providers: [VideosService],
  exports: [VideosService],
})
export class VideosModule {}

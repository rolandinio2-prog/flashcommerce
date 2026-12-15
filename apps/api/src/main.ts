import helmet from 'helmet';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { TRUSTED_PROXIES } from './core/http/client-ip';
import { isStoreOrigin } from './platform/store-domains';

/** Origins of the Capacitor apps (Android: https://localhost, iOS: capacitor://localhost). Token auth only. */
const MOBILE_APP_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
]);

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // R5c: the Stream webhook signature is checked against the raw body.
    rawBody: true,
  });

  // The visitor's real address, for the rate limits.
  app.set('trust proxy', TRUSTED_PROXIES);

  app.use(helmet());

  app.setGlobalPrefix('api/v1');

  // R4c: catalog images are uploaded as the raw image body (resized in the browser first).
  // Only these image types are parsed raw; the operations guard accepts them on the upload route only.
  app.useBodyParser('raw', {
    type: ['image/jpeg', 'image/png', 'image/webp'],
    limit: '520kb',
  });
  // R5c: only the video simulator (staging/local) receives video files through the API.
  if (
    (process.env.FLASH_VIDEO_PROVIDER || '').trim().toLowerCase() ===
    'simulated'
  )
    app.useBodyParser('raw', {
      type: ['video/mp4', 'video/webm', 'video/quicktime'],
      limit: '31mb',
    });

  const nodeEnvironment = (process.env.NODE_ENV || '').trim().toLowerCase();

  const configuredOrigins = [
    ...(process.env.FLASH_ALLOWED_ORIGINS || '').split(','),
    process.env.FLASH_CUSTOMER_URL || '',
  ]
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const allowedOrigins = new Set(configuredOrigins);

  if (nodeEnvironment !== 'production') {
    allowedOrigins.add('http://localhost:3000');
  }

  if (nodeEnvironment === 'production' && allowedOrigins.size === 0) {
    throw new Error('FLASH_ALLOWED_ORIGINS is required in production');
  }

  app.enableCors({
    origin(
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) {
      // R4d: business store subdomains are first-party origins.
      // M1: the Capacitor apps (driver) call the API with a Bearer token from these origins.
      if (
        !origin ||
        allowedOrigins.has(origin) ||
        isStoreOrigin(origin) ||
        MOBILE_APP_ORIGINS.has(origin)
      ) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-Cashier-Key',
      'X-Payment-Lab-Key',
      'X-Ops-Key',
    ],
    maxAge: 600,
  });

  const port = process.env.PORT ?? 3001;

  await app.listen(port);

  console.log(`Flash Commerce API running on http://localhost:${port}`);
}

void bootstrap();

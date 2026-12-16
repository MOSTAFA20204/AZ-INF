import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';

/** Shared HTTP setup for the server and the integration tests. */
export function configureApp(app: INestApplication): void {
  const express = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void; disable: (k: string) => void };
  express.set('trust proxy', 1); // behind the Caddy reverse proxy
  express.disable('x-powered-by');
  app.use(helmet());
  app.use(cookieParser());
  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    req.requestId = incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', req.requestId);
    res.setHeader('cache-control', 'no-store');
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: config().APP_URL, credentials: true });
  app.enableShutdownHooks();
}

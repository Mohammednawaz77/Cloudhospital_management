import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import * as cookieParser from 'cookie-parser';
import helmet from 'helmet';
import * as path from 'path';
import * as fs from 'fs';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

const express = require('express');

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('trust proxy', 1);

  app.use(helmet());
  app.use(cookieParser());
  app.use(express.json({ limit: '3mb' }));
  app.use(express.urlencoded({ limit: '3mb', extended: true }));

  const corsOrigin = config.get<string>('CORS_ORIGIN', 'http://localhost:5173');
  app.enableCors({
    origin: corsOrigin.split(',').map((o) => o.trim()),
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new AllExceptionsFilter());

  // Serve the built frontend (single-service deployment).
  // When running from backend/, the frontend build is at ../frontend/dist.
  const clientDist = path.resolve(process.cwd(), '..', 'frontend', 'dist');
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    expressApp.use(express.static(clientDist));
    expressApp.use((req: any, res: any, next: any) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
    console.log(`Serving frontend from ${clientDist}`);
  }

  const port = Number(config.get<string>('PORT', '3000'));
  await app.listen(port);
  console.log(`CloudHospital API listening on http://localhost:${port}/api/v1`);
}

bootstrap();
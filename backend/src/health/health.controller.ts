import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Phase 2: liveness/readiness probes (OPS-5).
 *  - GET /api/v1/health/live  — process up; no dependencies checked.
 *  - GET /api/v1/health/ready — DB reachable (SELECT 1, 2s budget).
 * Both are unauthenticated by design (load-balancer/Docker/Rrender probes)
 * and throttle-exempt. Docker HEALTHCHECK + render.yaml point at /ready.
 */
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  live() {
    return {
      status: 'ok',
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async ready() {
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('db readiness timeout')), 2000),
        ),
      ]);
      return { status: 'ok', db: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error', db: 'down' });
    }
  }
}

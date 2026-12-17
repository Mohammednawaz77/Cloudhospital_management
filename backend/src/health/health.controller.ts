import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

/**
 * Phase 2: liveness/readiness probes (OPS-5).
 *  - GET /api/v1/health/live  — process up; no dependencies checked.
 *  - GET /api/v1/health/ready — DB reachable (SELECT 1, 5s budget; Neon
 *    pooler cold starts can exceed 2s, which flapped probes in testing).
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
          setTimeout(() => reject(new Error('db readiness timeout')), 5000),
        ),
      ]);
      return { status: 'ok', db: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error', db: 'down' });
    }
  }
}

registerOpenApiRoute({ method: 'get', path: '/health/live', summary: 'Liveness probe', tags: ['Health'], public: true });
registerOpenApiRoute({ method: 'get', path: '/health/ready', summary: 'Readiness probe (DB SELECT 1)', tags: ['Health'], public: true });

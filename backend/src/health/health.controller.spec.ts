import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController (Phase 2)', () => {
  it('live returns ok without touching the DB', () => {
    const controller = new HealthController({} as any);
    const out = controller.live();
    expect(out.status).toBe('ok');
    expect(typeof out.uptimeSec).toBe('number');
  });

  it('ready returns ok when SELECT 1 succeeds', async () => {
    const prisma: any = { $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const controller = new HealthController(prisma);
    await expect(controller.ready()).resolves.toEqual({ status: 'ok', db: 'up' });
  });

  it('ready throws 503 when the DB is unreachable', async () => {
    const prisma: any = { $queryRaw: jest.fn().mockRejectedValue(new Error('down')) };
    const controller = new HealthController(prisma);
    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
  });
});

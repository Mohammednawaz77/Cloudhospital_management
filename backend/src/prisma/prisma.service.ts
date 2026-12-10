import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Models carrying a `deletedAt` column. Read operations on these models
 * automatically filter out soft-deleted rows unless the caller explicitly
 * passes a `deletedAt` condition (e.g. admin restore/list-deleted flows).
 * Write operations are untouched so restore/reactivate flows keep working.
 */
const SOFT_DELETE_MODELS = new Set([
  'user',
  'department',
  'staff',
  'patient',
  'medicine',
  'supplier',
  'encounter',
  'prescription',
  'admission',
  'labOrder',
  'invoice',
]);

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      log: [{ emit: 'event', level: 'query' }],
      transactionOptions: {
        maxWait: 20000,
        timeout: 60000,
      },
    });

    const withSoftDeleteFilter = (model: string, args: any) => {
      // Prisma passes PascalCase model names ('Patient'); normalize to camelCase.
      const normalized = model.charAt(0).toLowerCase() + model.slice(1);
      if (SOFT_DELETE_MODELS.has(normalized) && args.where?.deletedAt === undefined) {
        args.where = { ...args.where, deletedAt: null };
      }
      return args;
    };

    const extended = this.$extends({
      query: {
        $allModels: {
          async findMany({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
          async findFirst({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
          async findUnique({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
          async count({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
          async aggregate({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
          async groupBy({ model, args, query }) {
            return query(withSoftDeleteFilter(model, args));
          },
        },
      },
    });

    // Phase 2: slow-query log (PERF-2). Logs duration + SQL text with
    // $n placeholders ONLY — parameter values (may contain PHI) are never
    // logged. Threshold via SLOW_QUERY_MS (default 500; 0 disables).
    // NOTE: $on must be registered on the base client — Prisma extended
    // clients do not expose $on.
    const slowQueryMs = Number(process.env.SLOW_QUERY_MS || 500);
    if (slowQueryMs > 0) {
      const slowLogger = new Logger(PrismaService.name);
      (this as any).$on('query', (e: any) => {
        if (e.duration > slowQueryMs) {
          slowLogger.warn(
            `slow query ${e.duration}ms: ${String(e.query).slice(0, 200)}`,
          );
        }
      });
    }

    // Prisma clients are proxies, so delegates cannot be copied with
    // Object.assign. Return a Proxy that resolves every property through
    // the extended client first (soft-delete-aware delegates and
    // $transaction), falling back to this instance (lifecycle methods).
    const self = this;
    return new Proxy(this, {
      get(target, prop) {
        if (typeof prop === 'string') {
          try {
            const extValue = Reflect.get(extended as any, prop, extended);
            if (extValue !== undefined) {
              return typeof extValue === 'function' ? extValue.bind(extended) : extValue;
            }
          } catch {
            // fall through to the base instance
          }
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(self) : value;
      },
    }) as any;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

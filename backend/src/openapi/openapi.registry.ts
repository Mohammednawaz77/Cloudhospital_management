import type { ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * Phase 4: OpenAPI-from-Zod registry.
 *
 * Controllers register their routes (method + Nest-style path + the exact
 * Zod schema their ZodValidationPipe enforces) at module scope. The
 * document is generated on demand and only served when OPENAPI_ENABLED=true
 * behind a SUPER_ADMIN session (see openapi.controller.ts) — off by
 * default, and intended to stay off in production.
 */
export interface OpenApiRouteEntry {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Nest-style path without the /api/v1 prefix, e.g. '/patients/:id'. */
  path: string;
  summary: string;
  tags: string[];
  requestSchema?: ZodTypeAny;
  /** True for unauthenticated endpoints (login, csrf, health probes). */
  public?: boolean;
}

const routes = new Map<string, OpenApiRouteEntry>();

export function registerOpenApiRoute(entry: OpenApiRouteEntry): void {
  routes.set(`${entry.method} ${entry.path}`, entry);
}

export function getOpenApiRoutes(): OpenApiRouteEntry[] {
  return [...routes.values()];
}

export function clearOpenApiRoutesForTests(): void {
  routes.clear();
}

function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function pathParamNames(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]);
}

function schemaToJson(schema: ZodTypeAny): Record<string, unknown> {
  // Cast avoids TS2589 (zod-to-json-schema's deep generics on ZodTypeAny).
  const json = (zodToJsonSchema as (s: unknown, o: unknown) => Record<string, unknown>)(
    schema,
    { target: 'openApi3' },
  );
  if (typeof json.$schema === 'string') delete json.$schema;
  return json;
}

const ERROR_ENVELOPE_SCHEMA = {
  type: 'object',
  properties: {
    statusCode: { type: 'integer', example: 400 },
    code: { type: 'string', example: 'BAD_REQUEST' },
    message: { type: 'string' },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          message: { type: 'string' },
        },
      },
    },
    timestamp: { type: 'string', format: 'date-time' },
    path: { type: 'string' },
  },
};

function errorResponses(includeUnauthorized: boolean): Record<string, unknown> {
  const ref = { $ref: '#/components/schemas/ErrorEnvelope' };
  const responses: Record<string, unknown> = {
    '400': { description: 'Bad request / validation failed', content: { 'application/json': { schema: ref } } },
  };
  if (includeUnauthorized) {
    responses['401'] = { description: 'Unauthenticated', content: { 'application/json': { schema: ref } } };
  }
  responses['403'] = { description: 'Forbidden (RBAC)', content: { 'application/json': { schema: ref } } };
  responses['404'] = { description: 'Not found', content: { 'application/json': { schema: ref } } };
  responses['500'] = { description: 'Internal error', content: { 'application/json': { schema: ref } } };
  return responses;
}

export function buildOpenApiDocument(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of getOpenApiRoutes()) {
    const openPath = toOpenApiPath(route.path);
    const params = pathParamNames(route.path).map((name) => ({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    const successStatus = route.method === 'post' ? '201' : '200';
    const operation: Record<string, unknown> = {
      summary: route.summary,
      tags: route.tags,
      responses: {
        [successStatus]: {
          description: 'Success',
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        ...errorResponses(!route.public),
      },
    };
    if (params.length > 0) operation.parameters = params;
    if (route.requestSchema) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': { schema: schemaToJson(route.requestSchema) },
        },
      };
    }
    if (route.public) operation.security = [];
    paths[openPath] = { ...paths[openPath], [route.method]: operation };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'CloudHospital HMS API',
      version: '1.0.0',
      description:
        'Generated from the Zod validation schemas registered per controller (Phase 4). ' +
        'Served only when OPENAPI_ENABLED=true and only to SUPER_ADMIN sessions; keep disabled in production.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ sessionCookie: [] }],
    components: {
      securitySchemes: {
        sessionCookie: { type: 'apiKey', in: 'cookie', name: 'ch_sid' },
      },
      schemas: {
        ErrorEnvelope: ERROR_ENVELOPE_SCHEMA,
      },
    },
    paths,
  };
}

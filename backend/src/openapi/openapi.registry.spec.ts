import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  buildOpenApiDocument,
  clearOpenApiRoutesForTests,
  getOpenApiRoutes,
  registerOpenApiRoute,
} from './openapi.registry';
import { OpenApiController } from './openapi.controller';

describe('OpenAPI registry (Phase 4)', () => {
  beforeEach(() => clearOpenApiRoutesForTests());
  afterEach(() => {
    clearOpenApiRoutesForTests();
    delete process.env.OPENAPI_ENABLED;
  });

  it('converts Zod request schemas and Nest path params', () => {
    registerOpenApiRoute({
      method: 'post',
      path: '/things/:id/act',
      summary: 'Do a thing',
      tags: ['Things'],
      requestSchema: z.object({
        count: z.coerce.number().int().min(1),
        mode: z.enum(['A', 'B']).optional(),
        nested: z.object({ flag: z.boolean() }),
      }),
    });
    const doc = buildOpenApiDocument() as any;
    const op = doc.paths['/things/{id}/act'].post;
    expect(op.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]);
    const body = op.requestBody.content['application/json'].schema;
    expect(body.properties.count).toMatchObject({ type: 'integer', minimum: 1 });
    expect(body.properties.mode.enum).toEqual(['A', 'B']);
    expect(body.properties.nested.properties.flag).toMatchObject({ type: 'boolean' });
    expect(body.required).toEqual(expect.arrayContaining(['count', 'nested']));
    expect(op.responses['201']).toBeDefined();
    expect(op.responses['400'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/ErrorEnvelope',
    });
  });

  it('marks public routes security-free and omits 401', () => {
    registerOpenApiRoute({
      method: 'get',
      path: '/health/live',
      summary: 'Probe',
      tags: ['Health'],
      public: true,
    });
    const doc = buildOpenApiDocument() as any;
    const op = doc.paths['/health/live'].get;
    expect(op.security).toEqual([]);
    expect(op.responses['401']).toBeUndefined();
    expect(doc.components.schemas.ErrorEnvelope.properties.code).toBeDefined();
    expect(doc.security).toEqual([{ sessionCookie: [] }]);
  });

  it('dedupes re-registration of the same method+path', () => {
    const entry = {
      method: 'get' as const,
      path: '/dup',
      summary: 'first',
      tags: ['T'],
    };
    registerOpenApiRoute(entry);
    registerOpenApiRoute({ ...entry, summary: 'second' });
    expect(getOpenApiRoutes()).toHaveLength(1);
    expect(getOpenApiRoutes()[0].summary).toBe('second');
  });

  it('controller is 404 when OPENAPI_ENABLED is not true', () => {
    const controller = new OpenApiController();
    const admin: any = { roles: ['SUPER_ADMIN'] };
    expect(() => controller.getDocument(admin)).toThrow(NotFoundException);
    process.env.OPENAPI_ENABLED = 'false';
    expect(() => controller.getDocument(admin)).toThrow(NotFoundException);
  });

  it('controller forbids non-SUPER_ADMIN even when enabled', () => {
    process.env.OPENAPI_ENABLED = 'true';
    const controller = new OpenApiController();
    expect(() => controller.getDocument({ roles: ['DOCTOR'] } as any)).toThrow(
      ForbiddenException,
    );
  });

  it('controller serves the document to SUPER_ADMIN when enabled', () => {
    process.env.OPENAPI_ENABLED = 'true';
    registerOpenApiRoute({
      method: 'get',
      path: '/ping',
      summary: 'Ping',
      tags: ['T'],
    });
    const doc: any = new OpenApiController().getDocument({
      roles: ['SUPER_ADMIN'],
    } as any);
    expect(doc.openapi).toBe('3.0.3');
    expect(doc.paths['/ping']).toBeDefined();
  });
});

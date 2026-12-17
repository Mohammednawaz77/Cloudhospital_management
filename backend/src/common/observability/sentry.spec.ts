import { scrubSentryEvent } from './sentry';

describe('scrubSentryEvent (Phase 2)', () => {
  it('strips request data, auth headers, cookies, user PII, extra, breadcrumbs', () => {
    const event: any = {
      request: {
        data: { patient: 'secret' },
        query_string: 'name=Jane',
        headers: {
          authorization: 'Bearer x',
          Cookie: 'ch_sid=abc',
          'x-csrf-token': 'tok',
          'content-type': 'application/json',
        },
        cookies: { ch_sid: 'abc' },
      },
      user: { id: 'u-1', email: 'a@b.c', username: 'jane', ip_address: '1.2.3.4' },
      extra: { password: 'hunter2' },
      breadcrumbs: [{ message: 'patient admitted' }],
    };

    const out = scrubSentryEvent(event) as any;

    expect(out.request.data).toBeUndefined();
    expect(out.request.query_string).toBeUndefined();
    expect(out.request.cookies).toBeUndefined();
    expect(out.request.headers.authorization).toBeUndefined();
    expect(out.request.headers.Cookie).toBeUndefined();
    expect(out.request.headers['x-csrf-token']).toBeUndefined();
    expect(out.request.headers['content-type']).toBe('application/json');
    expect(out.user).toEqual({ id: 'u-1' });
    expect(out.extra).toEqual({});
    expect(out.breadcrumbs).toEqual([]);
  });

  it('is safe on an event without request/user', () => {
    const out = scrubSentryEvent({} as any) as any;
    expect(out.extra).toEqual({});
    expect(out.breadcrumbs).toEqual([]);
  });
});

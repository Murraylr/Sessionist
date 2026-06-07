/**
 * Router integration tests for cookie-related message types.
 *
 * Contract: CONTRACTS.md §13 (messaging/router)
 * PRD: §13.1, §13.3
 *
 * These tests drive chrome.runtime.sendMessage → backgroundMessageListener →
 * handleRequest → cookie services and assert the BgEnvelope shape.
 *
 * Because the cookie services are stubs (NotImplementedError), every test that
 * calls a stub service will receive { ok: false, error: 'NotImplementedError: ...' }.
 * The tests assert the *shape* contract: every route returns a BgEnvelope; the
 * router does not crash with an import/infra error; the error string is sanitized.
 * When the service is implemented the same tests assert the success shape.
 *
 * Tests that check the success path (ok: true + typed value) will fail against
 * the stub and pass only when the service is implemented correctly.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { control } from '../harness/fakeChrome';
import { makeCookie } from '../harness/factories';
import { backgroundMessageListener } from '@/background/messageHandler';
import { handleRequest } from '@/background/router';
import type { BgEnvelope } from '@/types/messages';
import type { CookieRecord } from '@/types/models';

beforeEach(() => {
  control.reset();
  // Register the listener on the fake chrome runtime so sendMessage dispatches it.
  chrome.runtime.onMessage.addListener(
    backgroundMessageListener as Parameters<typeof chrome.runtime.onMessage.addListener>[0],
  );
});

// ---------------------------------------------------------------------------
// Helper: send a message through the full stack and unwrap the envelope
// ---------------------------------------------------------------------------

async function send<T>(message: unknown): Promise<BgEnvelope<T>> {
  return chrome.runtime.sendMessage(message) as Promise<BgEnvelope<T>>;
}

// ---------------------------------------------------------------------------
// Router: every cookie route returns a BgEnvelope (never throws uncaught)
// ---------------------------------------------------------------------------

describe('router — envelope contract (applies to stub & implemented)', () => {
  it('cookies/list returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({ type: 'cookies/list', origin: 'https://example.com' });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });

  it('cookies/set returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({ type: 'cookies/set', cookie: makeCookie() });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });

  it('cookies/delete returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({
      type: 'cookies/delete',
      cookie: { name: 'c', domain: 'example.com', path: '/' },
    });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });

  it('cookies/deleteAll returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({ type: 'cookies/deleteAll', origin: 'https://example.com' });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });

  it('cookies/import returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({ type: 'cookies/import', json: '[]' });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });

  it('cookies/export returns a BgEnvelope with ok:boolean', async () => {
    const resp = await send({ type: 'cookies/export', origin: 'https://example.com' });
    expect(resp).toHaveProperty('ok');
    expect(typeof resp.ok).toBe('boolean');
  });
});

// ---------------------------------------------------------------------------
// Router: error envelopes are sanitized (no secret leak)
// ---------------------------------------------------------------------------

describe('router — error sanitization (CONTRACTS.md §13)', () => {
  it('cookies/list failure envelope has an error string (not an object)', async () => {
    const resp = await send<CookieRecord[]>({
      type: 'cookies/list',
      origin: 'https://example.com',
    });
    if (!resp.ok) {
      expect(typeof resp.error).toBe('string');
    }
  });

  it('error string is non-empty when service throws', async () => {
    const resp = await send<CookieRecord[]>({
      type: 'cookies/list',
      origin: 'https://example.com',
    });
    if (!resp.ok) {
      expect(resp.error.length).toBeGreaterThan(0);
    }
  });

  it('error string does not expose raw stack traces', async () => {
    const resp = await send<CookieRecord[]>({
      type: 'cookies/list',
      origin: 'https://example.com',
    });
    if (!resp.ok) {
      expect(resp.error).not.toContain('at ');
      expect(resp.error).not.toContain('Object.<anonymous>');
    }
  });
});

// ---------------------------------------------------------------------------
// Router: ignores messages from foreign senders
// ---------------------------------------------------------------------------

describe('router — sender validation (CONTRACTS.md §13)', () => {
  it('returns false / ignores messages from a different extension id', () => {
    const responses: unknown[] = [];
    const result = backgroundMessageListener(
      { type: 'cookies/list', origin: 'https://x.com' },
      { id: 'some-other-extension-id' } as chrome.runtime.MessageSender,
      (r) => responses.push(r),
    );
    expect(result).toBe(false);
    expect(responses).toHaveLength(0);
  });

  it('returns false for messages without a type field', () => {
    const responses: unknown[] = [];
    const result = backgroundMessageListener(
      { notAType: true },
      { id: chrome.runtime.id } as chrome.runtime.MessageSender,
      (r) => responses.push(r),
    );
    expect(result).toBe(false);
    expect(responses).toHaveLength(0);
  });

  it('returns false for non-object messages', () => {
    const responses: unknown[] = [];
    const result = backgroundMessageListener(
      'just a string',
      { id: chrome.runtime.id } as chrome.runtime.MessageSender,
      (r) => responses.push(r),
    );
    expect(result).toBe(false);
    expect(responses).toHaveLength(0);
  });

  it('returns true (keeps channel open) for a valid same-extension message', () => {
    const result = backgroundMessageListener(
      { type: 'cookies/list', origin: 'https://example.com' },
      { id: chrome.runtime.id } as chrome.runtime.MessageSender,
      () => {},
    );
    expect(result).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// handleRequest: success path (FAILS against stub; passes when implemented)
// ---------------------------------------------------------------------------

describe('handleRequest cookies/list — success shape', () => {
  it('returns CookieRecord[] when service is implemented', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com', value: 'v1' },
      { name: 'b', domain: 'example.com', value: 'v2' },
    ]);
    const result = await handleRequest({ type: 'cookies/list', origin: 'https://example.com' });
    expect(Array.isArray(result)).toBe(true);
    const cookies = result as CookieRecord[];
    expect(cookies.length).toBeGreaterThanOrEqual(2);
    expect(cookies[0]).toHaveProperty('name');
    expect(cookies[0]).toHaveProperty('value');
    expect(cookies[0]).toHaveProperty('domain');
  });

  it('returns only cookies matching the requested origin', async () => {
    control.seedCookies([
      { name: 'target', domain: 'example.com', value: 'yes' },
      { name: 'other', domain: 'other.com', value: 'no' },
    ]);
    const result = (await handleRequest({
      type: 'cookies/list',
      origin: 'https://example.com',
    })) as CookieRecord[];
    expect(result.some((c) => c.name === 'target')).toBe(true);
    expect(result.every((c) => !c.name.includes('other'))).toBe(true);
  });
});

describe('handleRequest cookies/set — success shape', () => {
  it('resolves without a value (void) when service is implemented', async () => {
    const cookie = makeCookie({ name: 'setMe', domain: 'example.com', secure: false });
    const result = await handleRequest({ type: 'cookies/set', cookie });
    expect(result).toBeUndefined();
  });

  it('creates the cookie in the fake store when service is implemented', async () => {
    const cookie = makeCookie({
      name: 'newOne',
      domain: 'example.com',
      value: 'hi',
      secure: false,
    });
    await handleRequest({ type: 'cookies/set', cookie });
    expect(control.getCookies().some((c) => c.name === 'newOne' && c.value === 'hi')).toBe(true);
  });
});

describe('handleRequest cookies/delete — success shape', () => {
  it('resolves without a value (void) when service is implemented', async () => {
    control.seedCookies([{ name: 'del', domain: 'example.com', path: '/' }]);
    const result = await handleRequest({
      type: 'cookies/delete',
      cookie: { name: 'del', domain: 'example.com', path: '/' },
    });
    expect(result).toBeUndefined();
  });

  it('removes the cookie from the fake store when service is implemented', async () => {
    control.seedCookies([{ name: 'gone', domain: 'example.com', path: '/' }]);
    await handleRequest({
      type: 'cookies/delete',
      cookie: { name: 'gone', domain: 'example.com', path: '/' },
    });
    expect(control.getCookies().some((c) => c.name === 'gone')).toBe(false);
  });
});

describe('handleRequest cookies/deleteAll — success shape', () => {
  it('returns a number when service is implemented', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'example.com' },
    ]);
    const result = await handleRequest({
      type: 'cookies/deleteAll',
      origin: 'https://example.com',
    });
    expect(typeof result).toBe('number');
  });

  it('returns count >= number of seeded cookies when service is implemented', async () => {
    control.seedCookies([
      { name: 'a', domain: 'example.com' },
      { name: 'b', domain: 'example.com' },
    ]);
    const result = (await handleRequest({
      type: 'cookies/deleteAll',
      origin: 'https://example.com',
    })) as number;
    expect(result).toBeGreaterThanOrEqual(2);
  });
});

describe('handleRequest cookies/import — success shape', () => {
  it('returns CookieRecord[] when service is implemented', async () => {
    const json = JSON.stringify([
      {
        name: 'imported',
        value: 'v',
        domain: 'x.com',
        path: '/',
        secure: false,
        httpOnly: false,
        sameSite: 'lax',
      },
    ]);
    const result = await handleRequest({ type: 'cookies/import', json });
    expect(Array.isArray(result)).toBe(true);
    const cookies = result as CookieRecord[];
    expect(cookies[0]!.name).toBe('imported');
  });

  it('imported records have normalized fields when service is implemented', async () => {
    const json = JSON.stringify([{ name: 'c', value: 'v', domain: 'x.com' }]);
    const result = (await handleRequest({ type: 'cookies/import', json })) as CookieRecord[];
    expect(result[0]!.path).toBe('/');
    expect(result[0]!.secure).toBe(false);
    expect(result[0]!.httpOnly).toBe(false);
    expect(result[0]!.sameSite).toBe('unspecified');
  });
});

describe('handleRequest cookies/export — success shape', () => {
  it('returns a JSON string when service is implemented', async () => {
    control.seedCookies([{ name: 'exp', domain: 'example.com', value: 'v' }]);
    const result = await handleRequest({ type: 'cookies/export', origin: 'https://example.com' });
    expect(typeof result).toBe('string');
    expect(() => JSON.parse(result as string)).not.toThrow();
  });

  it('exported JSON contains the origin cookies when service is implemented', async () => {
    control.seedCookies([{ name: 'myC', domain: 'example.com', value: 'myV' }]);
    const result = (await handleRequest({
      type: 'cookies/export',
      origin: 'https://example.com',
    })) as string;
    const parsed = JSON.parse(result) as CookieRecord[];
    expect(parsed.some((c) => c.name === 'myC')).toBe(true);
  });

  it('export round-trips through import without data loss when both are implemented', async () => {
    const { makeCookie: _mc } = await import('../harness/factories');
    control.seedCookies([
      {
        name: 'rt',
        domain: 'example.com',
        value: 'rtval',
        secure: true,
        httpOnly: false,
        sameSite: 'lax',
      },
    ]);
    const exported = (await handleRequest({
      type: 'cookies/export',
      origin: 'https://example.com',
    })) as string;
    const reimported = (await handleRequest({
      type: 'cookies/import',
      json: exported,
    })) as CookieRecord[];
    expect(reimported.some((c) => c.name === 'rt' && c.value === 'rtval')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Router: envelope wraps success value (not: true without value)
// ---------------------------------------------------------------------------

describe('router — full envelope via sendMessage (success path when implemented)', () => {
  it('cookies/list: ok:true envelope has value property that is an array', async () => {
    control.seedCookies([{ name: 'z', domain: 'example.com' }]);
    const resp = await send<CookieRecord[]>({
      type: 'cookies/list',
      origin: 'https://example.com',
    });
    expect(resp.ok).toBe(true);
    if (resp.ok) {
      expect(Array.isArray(resp.value)).toBe(true);
    }
  });

  it('cookies/deleteAll: ok:true envelope has value property that is a number', async () => {
    control.seedCookies([{ name: 'x', domain: 'example.com' }]);
    const resp = await send<number>({ type: 'cookies/deleteAll', origin: 'https://example.com' });
    expect(resp.ok).toBe(true);
    if (resp.ok) {
      expect(typeof resp.value).toBe('number');
    }
  });

  it('cookies/export: ok:true envelope has value property that is a string', async () => {
    control.seedCookies([{ name: 'y', domain: 'example.com' }]);
    const resp = await send<string>({ type: 'cookies/export', origin: 'https://example.com' });
    expect(resp.ok).toBe(true);
    if (resp.ok) {
      expect(typeof resp.value).toBe('string');
    }
  });
});

// ---------------------------------------------------------------------------
// handleRequest cookies/delete — partitionKey passthrough
// ---------------------------------------------------------------------------

describe('handleRequest cookies/delete — partitionKey passthrough', () => {
  it('passes partitionKey from the message to the service (only matching partition is deleted)', async () => {
    control.seedCookies([
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-a.com' },
      },
      {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://site-b.com' },
      },
    ]);
    await handleRequest({
      type: 'cookies/delete',
      cookie: {
        name: 'token',
        domain: 'example.com',
        path: '/',
        partitionKey: 'https://site-a.com',
      },
    });
    const remaining = control.getCookies();
    // site-b must survive
    const siteB = remaining.find(
      (c) => c.name === 'token' && JSON.stringify(c.partitionKey ?? '').includes('site-b'),
    );
    expect(siteB).toBeDefined();
  });

  it('via sendMessage: cookies/delete with partitionKey returns ok:true', async () => {
    control.seedCookies([
      {
        name: 'pk',
        domain: 'example.com',
        path: '/',
        partitionKey: { topLevelSite: 'https://top.com' },
      },
    ]);
    const resp = await send({
      type: 'cookies/delete',
      cookie: {
        name: 'pk',
        domain: 'example.com',
        path: '/',
        partitionKey: 'https://top.com',
      },
    });
    expect(resp.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// handleRequest cookies/set — creates cookie and can be listed back
// ---------------------------------------------------------------------------

describe('handleRequest cookies/set + cookies/list round-trip', () => {
  it('a cookie set via cookies/set is visible via cookies/list', async () => {
    const cookie = makeCookie({
      name: 'rtCookie',
      domain: 'example.com',
      value: 'rtVal',
      secure: false,
    });
    await handleRequest({ type: 'cookies/set', cookie });
    const listed = (await handleRequest({
      type: 'cookies/list',
      origin: 'https://example.com',
    })) as CookieRecord[];
    expect(listed.some((c) => c.name === 'rtCookie' && c.value === 'rtVal')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// handleRequest cookies/deleteAll — returns exact count, 0 for empty
// ---------------------------------------------------------------------------

describe('handleRequest cookies/deleteAll — zero count', () => {
  it('returns 0 when there are no cookies for the origin', async () => {
    control.seedCookies([{ name: 'other', domain: 'other.com' }]);
    const result = (await handleRequest({
      type: 'cookies/deleteAll',
      origin: 'https://example.com',
    })) as number;
    expect(result).toBe(0);
  });
});

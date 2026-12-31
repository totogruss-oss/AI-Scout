import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyApiKey } from './apiKeyCheck';

const respond = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));

describe('verifyApiKey', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [200, 'ok'],
    [429, 'ok'],
    [400, 'invalid'],
    [403, 'invalid'],
    [503, 'unreachable'],
  ])('deutet HTTP %i als %s', async (status, expected) => {
    respond(status);
    expect(await verifyApiKey('test-key')).toBe(expected);
  });

  it('meldet fehlende Verbindung nicht als falschen Schlüssel', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await verifyApiKey('test-key')).toBe('unreachable');
  });
});

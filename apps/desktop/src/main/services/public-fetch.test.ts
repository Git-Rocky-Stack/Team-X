import type { LookupAddress } from 'node:dns';
import { type RequestListener, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type PublicFetchOptions,
  createPublicFetch,
  fetchPublic,
  isPublicAddress,
} from './public-fetch.js';

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

/** A web server on this computer that the fetch under test is told is a public one. */
async function site(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://site.test:${(server.address() as AddressInfo).port}`;
}

const dns: Record<string, string[]> = {
  'site.test': ['127.0.0.1'],
  'other.test': ['127.0.0.1'],
  'router.test': ['192.168.1.1'],
  'mixed.test': ['93.184.216.34', '10.0.0.7'],
};
const lookup = async (hostname: string): Promise<LookupAddress[]> =>
  (dns[hostname] ?? []).map((address) => ({ address, family: 4 }));

const get = (url: string, options: PublicFetchOptions = {}) =>
  fetchPublic(
    url,
    {},
    {
      lookup,
      isPublicAddress: (address) => address === '127.0.0.1' || isPublicAddress(address),
      ...options,
    },
  );

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.0.1',
    '169.254.169.254',
    '0.0.0.0',
    '100.100.100.100',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fd00::1',
    'ff02::1',
    '192.0.0.8',
    '198.18.0.1',
    'fec0::1',
    // An IPv4 address written inside an IPv6 one is still that address.
    '::7f00:1',
    '::ffff:100.64.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::',
  ])('%s is not', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    '93.184.216.34',
    '100.128.0.1',
    '2606:2800:220:1::1',
    '::ffff:93.184.216.34',
    // How an IPv6-only network reaches every IPv4 site.
    '64:ff9b::5db8:d822',
  ])('%s is', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('fetchPublic', () => {
  it('returns a page', async () => {
    const url = await site((_req, res) => {
      res.setHeader('content-type', 'text/plain');
      res.end('hello');
    });
    await expect(get(url)).resolves.toMatchObject({
      status: 200,
      contentType: 'text/plain',
      body: 'hello',
      truncated: false,
    });
  });

  it.each([
    'http://localhost/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/',
  ])('refuses %s before it connects', async (url) => {
    await expect(fetchPublic(url, {}, { lookup })).rejects.toThrow(/local network/);
  });

  it('refuses a name when any of its addresses is on the local network', async () => {
    await expect(get('http://router.test/')).rejects.toThrow(/local network/);
    await expect(get('http://mixed.test/')).rejects.toThrow(/local network/);
  });

  it('refuses anything that is not a web address', async () => {
    await expect(get('file:///C:/Windows/win.ini')).rejects.toThrow(/http/);
  });

  it('checks every redirect', async () => {
    const url = await site((req, res) => {
      const next = { '/a': '/b', '/lan': 'http://10.0.0.5/', '/dns': 'http://router.test/' }[
        req.url ?? ''
      ];
      if (!next) return res.end('arrived');
      res.writeHead(302, { location: next }).end();
    });
    await expect(get(`${url}/a`)).resolves.toMatchObject({ status: 200, body: 'arrived' });
    await expect(get(`${url}/lan`)).rejects.toThrow(/local network/);
    await expect(get(`${url}/dns`)).rejects.toThrow(/local network/);
  });

  it('gives up on a redirect loop', async () => {
    const url = await site((_req, res) => res.writeHead(302, { location: '/' }).end());
    await expect(get(url)).rejects.toThrow(/redirect/);
  });

  it('does not carry credentials to another site', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const url = await site((req, res) => {
      seen.push({ host: req.headers.host, auth: req.headers.authorization, method: req.method });
      if (req.url === '/') {
        res.writeHead(303, { location: url.replace('site.test', 'other.test').concat('/next') });
      }
      res.end();
    });
    await fetchPublic(
      url,
      { method: 'POST', body: 'x', headers: { Authorization: 'Bearer t', Host: 'intranet' } },
      { lookup, isPublicAddress: () => true },
    );
    expect(seen).toEqual([
      { host: new URL(url).host, auth: 'Bearer t', method: 'POST' },
      { host: expect.stringContaining('other.test'), auth: undefined, method: 'GET' },
    ]);
  });

  it('stops reading at the size limit', async () => {
    let sent = 0;
    const url = await site((_req, res) => {
      const more = () => {
        while (!res.destroyed && res.write('x'.repeat(10_000))) sent += 10_000;
        if (!res.destroyed) res.once('drain', more);
      };
      more();
    });
    const page = await get(url, { maxBytes: 50_000 });
    expect(page.body).toHaveLength(50_000);
    expect(page.truncated).toBe(true);
    expect(sent).toBeLessThan(50_000_000);
  });

  it('counts the size of a compressed page after unpacking it', async () => {
    const url = await site((_req, res) => {
      res.setHeader('content-encoding', 'gzip');
      res.end(gzipSync('y'.repeat(5_000_000)));
    });
    const page = await get(url, { maxBytes: 50_000 });
    expect(page.body).toBe('y'.repeat(50_000));
    expect(page.truncated).toBe(true);
  });

  it('gives up on a page that never ends', async () => {
    const url = await site((_req, res) => {
      res.write('first');
    });
    await expect(get(url, { timeoutMs: 200 })).rejects.toThrow(/took longer than/);
  });

  it('stops with the run', async () => {
    const run = new AbortController();
    const asked = vi.fn();
    const url = await site(asked);
    const page = fetchPublic(url, { signal: run.signal }, { lookup, isPublicAddress: () => true });
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    run.abort();
    await expect(page).rejects.toThrow(/run was stopped/);
  });
});

describe('createPublicFetch', () => {
  const load = (maxBytes: number) =>
    createPublicFetch({ maxBytes, lookup, isPublicAddress: () => true });

  it('answers like fetch', async () => {
    const url = await site((req, res) => {
      if (req.url !== '/ok') return res.writeHead(404).end('no');
      res.setHeader('content-type', 'application/json');
      res.end('{"a":1}');
    });
    await expect((await load(1_000)(`${url}/ok`)).json()).resolves.toEqual({ a: 1 });
    await expect(load(1_000)(`${url}/gone`)).resolves.toMatchObject({ ok: false, status: 404 });
  });

  it('refuses a file over the limit instead of handing over part of it', async () => {
    const url = await site((_req, res) => res.end('x'.repeat(2_000)));
    await expect(load(1_000)(url)).rejects.toThrow(/larger than 0.001 MB/);
  });

  it('can insist on https', async () => {
    const strict = createPublicFetch({ maxBytes: 1_000, httpsOnly: true, lookup });
    await expect(strict('http://site.test/')).rejects.toThrow(/Only https/);
  });
});

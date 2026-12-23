/**
 * Fetches pages from the public internet and nowhere else.
 *
 * The opposite of `createLocalNetworkFetch`, checked the same way: the lookup
 * that is checked is the one the socket connects with, so a name cannot point
 * somewhere else in between. Every redirect goes through the same check.
 */

import type { LookupAddress } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { Agent as HttpAgent, type IncomingMessage, request as httpRequest } from 'node:http';
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https';
import { BlockList, type LookupFunction, isIP, isIPv6 } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

import { classifyHost } from './local-gguf/local-network.js';

export interface PublicRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface PublicPage {
  status: number;
  statusText: string;
  contentType: string;
  body: string;
  truncated: boolean;
}

export interface PublicFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  /** Refuse plain http, also when a redirect leads there. */
  httpsOnly?: boolean;
  /** Resolver; defaults to the one of the operating system. */
  lookup?: (hostname: string, options: { all: true }) => Promise<LookupAddress[]>;
  isPublicAddress?: (address: string) => boolean;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BYTES = 500_000;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** Set by the connection itself, or meant only for the site they were given for. */
const CONNECTION_HEADERS = new Set(['host', 'connection', 'content-length', 'transfer-encoding']);
const CREDENTIAL_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization']);

/** Every range that is not the public internet. The list also covers `::ffff:` addresses. */
const NOT_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier and VPN networks
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15], // benchmarks
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4],
] as const) {
  NOT_PUBLIC.addSubnet(network, prefix);
  // The same address as an IPv6-only network writes it.
  NOT_PUBLIC.addSubnet(`64:ff9b::${network}`, 96 + prefix, 'ipv6');
}
for (const [network, prefix] of [
  ['::', 96], // unspecified, loopback and an obsolete way to write IPv4
  ['64:ff9b:1::', 48],
  ['2002::', 16], // 6to4, retired: also an IPv4 address in disguise
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  NOT_PUBLIC.addSubnet(network, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  return !NOT_PUBLIC.check(address, isIPv6(address) ? 'ipv6' : 'ipv4');
}

export async function fetchPublic(
  address: string,
  request: PublicRequest = {},
  options: PublicFetchOptions = {},
): Promise<PublicPage> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = options;
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;

  try {
    const response = await followRedirects(address, { ...request, signal }, options);
    const { bytes, truncated } = await readUpTo(unpacked(response), maxBytes, signal);
    response.destroy();
    const contentType = response.headers['content-type'] ?? '';
    return {
      status: response.statusCode ?? 0,
      statusText: response.statusMessage ?? '',
      contentType,
      body: decode(bytes, contentType),
      truncated,
    };
  } catch (err) {
    if (request.signal?.aborted) throw new Error('The run was stopped.');
    if (deadline.aborted) {
      throw new Error(`The page took longer than ${timeoutMs / 1000} seconds to arrive.`);
    }
    throw err;
  }
}

/** Text files from the public internet, for code that takes a `fetch`. */
export function createPublicFetch(
  options: PublicFetchOptions & { maxBytes: number },
): (address: string, request?: Omit<PublicRequest, 'method' | 'body'>) => Promise<Response> {
  return async (address, request) => {
    const { body, truncated, contentType, status, statusText } = await fetchPublic(
      address,
      request,
      options,
    );
    if (truncated) {
      throw new Error(`"${address}" is larger than ${options.maxBytes / 1_000_000} MB.`);
    }
    const hasBody = status !== 204 && status !== 304;
    const headers = { 'content-type': contentType };
    return new Response(hasBody ? body : null, { status, statusText, headers });
  };
}

async function followRedirects(
  address: string,
  request: PublicRequest,
  options: PublicFetchOptions,
): Promise<IncomingMessage> {
  let url = webUrl(new URL(address), options);
  let next = request;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await send(url, next, options);
    const { location } = response.headers;
    if (!location || !REDIRECT_STATUSES.has(response.statusCode ?? 0)) return response;
    response.destroy();

    const target = webUrl(new URL(location, url), options);
    next = redirected(next, response.statusCode ?? 0, target.origin === url.origin);
    url = target;
  }
  throw new Error(`"${address}" was redirected more than ${MAX_REDIRECTS} times.`);
}

function webUrl(url: URL, { httpsOnly }: PublicFetchOptions): URL {
  if (url.protocol === 'https:' || (url.protocol === 'http:' && !httpsOnly)) return url;
  const accepted = httpsOnly ? 'https' : 'http and https';
  throw new Error(`Only ${accepted} addresses can be opened, not ${url.protocol}`);
}

/** What to ask the next address, the way a browser would. */
function redirected(request: PublicRequest, status: number, sameOrigin: boolean): PublicRequest {
  const { method = 'GET', headers = {} } = request;
  const asksAgain = status === 307 || status === 308 || method === 'GET';
  return {
    signal: request.signal,
    headers: sameOrigin ? headers : without(headers, CREDENTIAL_HEADERS),
    ...(asksAgain ? { method, body: request.body } : { method: 'GET' }),
  };
}

function without(headers: Record<string, string>, names: ReadonlySet<string>) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !names.has(name.toLowerCase())),
  );
}

function send(
  url: URL,
  request: PublicRequest,
  options: PublicFetchOptions,
): Promise<IncomingMessage> {
  const isPublic = options.isPublicAddress ?? isPublicAddress;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // Node looks up names only, so an address written out is checked here.
  if (isIP(host) ? !isPublic(host) : classifyHost(host) === 'local') throw notPublic(host);

  const isHttps = url.protocol === 'https:';
  const lookup = publicLookup(
    options.lookup ?? ((name) => dnsLookup(name, { all: true })),
    isPublic,
  );
  // An agent of its own: no socket left open by another request, no proxy from the environment.
  const agent = new (isHttps ? HttpsAgent : HttpAgent)({ keepAlive: false, lookup });
  const { method = 'GET', body, signal } = request;
  const headers = {
    'accept-encoding': 'gzip, deflate, br',
    ...without(request.headers ?? {}, CONNECTION_HEADERS),
    ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }),
  };

  return new Promise((resolve, reject) => {
    const req = (isHttps ? httpsRequest : httpRequest)(
      url,
      { method, headers, agent, lookup, signal },
      resolve,
    );
    req.on('error', reject);
    req.end(body);
  });
}

function notPublic(host: string): Error {
  return new Error(
    `"${host}" is on this computer or the local network. Only public web addresses can be opened.`,
  );
}

function publicLookup(
  resolveName: NonNullable<PublicFetchOptions['lookup']>,
  isPublic: (address: string) => boolean,
): LookupFunction {
  return (hostname, options, callback) => {
    resolveName(hostname, { all: true }).then(
      (addresses) => {
        const [first] = addresses;
        if (!first) {
          callback(new Error(`"${hostname}" has no address.`), '', 4);
        } else if (!addresses.every(({ address }) => isPublic(address))) {
          callback(notPublic(hostname), '', 4);
        } else if (options.all) {
          (callback as (err: null, addresses: LookupAddress[]) => void)(null, addresses);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (err: Error) => callback(err, '', 4),
    );
  };
}

function unpacked(response: IncomingMessage): Readable {
  const unpack = {
    gzip: createGunzip,
    'x-gzip': createGunzip,
    deflate: createInflate,
    br: createBrotliDecompress,
  }[response.headers['content-encoding']?.toLowerCase() ?? ''];
  if (!unpack) return response;
  const body = unpack();
  response.on('error', (err) => body.destroy(err));
  return response.pipe(body);
}

async function readUpTo(
  stream: Readable,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ bytes: Buffer; truncated: boolean }> {
  const giveUp = () => stream.destroy(new Error('Stopped.'));
  signal.addEventListener('abort', giveUp, { once: true });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > maxBytes) break;
    }
  } finally {
    signal.removeEventListener('abort', giveUp);
  }
  return { bytes: Buffer.concat(chunks).subarray(0, maxBytes), truncated: size > maxBytes };
}

function decode(bytes: Buffer, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

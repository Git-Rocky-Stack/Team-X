/**
 * Runs Team-X's updater with the real electron-updater, and prints every request it makes.
 *
 * Started in a process of its own (`updater-identity.test.ts`), because the package picks its
 * updater once, by the system. Only Electron is a stand-in, and with it the network: it answers
 * as GitHub does for a release 9.9.9. The arguments are the address of `updater.ts`, the system,
 * and an empty folder for everything that is written.
 */
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';

const [updaterUrl = '', system = '', folder = ''] = process.argv.slice(2);
const [platform = '', packageType] = system.split(' ');
const FILES: Record<string, string> = {
  win32: 'Team-X-9.9.9-Setup-x64.exe',
  'linux AppImage': 'Team-X-9.9.9-x86_64.AppImage',
  'linux deb': 'Team-X-9.9.9-amd64.deb',
  darwin: 'Team-X-9.9.9-arm64.dmg',
};
const RELEASES = 'https://github.com/Git-Rocky-Stack/Team-X/releases';
const STORE = 'https://release-assets.githubusercontent.com/';
const installer = 'the new version';
const sha512 = createHash('sha512').update(installer).digest('base64');

Object.defineProperty(process, 'platform', { value: platform });
Object.defineProperty(process, 'resourcesPath', { value: join(folder, 'resources') });
process.env.LOCALAPPDATA = process.env.XDG_CACHE_HOME = join(folder, 'cache');
process.env.HOME = process.env.USERPROFILE = folder;
process.env.APPIMAGE = join(folder, 'Team-X-3.7.0-x86_64.AppImage');
writeFileSync(process.env.APPIMAGE, 'the old version');
// The installer of the version that is there: with it, only the parts that differ are fetched.
mkdirSync(join(folder, 'cache', 'team-x-updater'), { recursive: true });
writeFileSync(join(folder, 'cache', 'team-x-updater', 'installer.exe'), 'the old version');
mkdirSync(process.resourcesPath);
writeFileSync(
  join(process.resourcesPath, 'app-update.yml'),
  'provider: github\nowner: Git-Rocky-Stack\nrepo: Team-X\nupdaterCacheDirName: team-x-updater\n',
);
if (packageType === 'deb') writeFileSync(join(process.resourcesPath, 'package-type'), 'deb');

/** The parts of an installer: "the ", the word that differs, and " version". */
const blockmap = (word: string) => {
  const parts = { name: 'file', offset: 0, sizes: [4, 3, 8], checksums: ['the', word, 'version'] };
  return gzipSync(JSON.stringify({ version: '2', files: [parts] }));
};

/** The status and the body, or the address that GitHub leads on to. */
function answer(url: string): [number, string | Buffer] {
  if (url.startsWith(`${RELEASES}.atom`)) {
    return [
      200,
      `<feed><entry><title>9.9.9</title><link href="${RELEASES}/tag/v9.9.9"/><content>Notes</content></entry></feed>`,
    ];
  }
  if (url.startsWith(`${RELEASES}/latest`)) return [200, '{"tag_name":"v9.9.9"}'];
  if (/\/latest[\w-]*\.yml/.test(url)) {
    const file = `url: ${FILES[system]}\n    sha512: ${sha512}\n    size: ${installer.length}\n    blockMapSize: 4`;
    return [200, `version: 9.9.9\nfiles:\n  - ${file}\nreleaseDate: '2026-12-01'\n`];
  }
  if (url.endsWith('.blockmap')) return [200, blockmap(url.includes('9.9.9') ? 'new' : 'old')];
  if (url === `${RELEASES}/download/v9.9.9/${FILES[system]}`) return [302, STORE + FILES[system]];
  return url === STORE + FILES[system] ? [200, installer] : [404, ''];
}

const nothing = () => undefined;
const requests: { url: string; headers: Record<string, unknown> }[] = [];

/** Electron's own request, as far as the package uses it. */
function request(options: { hostname: string; path: string; headers: Record<string, unknown> }) {
  const { headers } = options;
  function send(url: string) {
    requests.push({ url, headers: { ...headers } });
    const [statusCode, body] = answer(url);
    if (statusCode === 302) {
      sent.followRedirect = () => send(String(body));
      // Electron goes on by itself when nobody listens.
      if (!sent.emit('redirect', statusCode, 'GET', body)) sent.followRedirect();
      return;
    }
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(String(headers.range ?? headers.Range)) ?? [];
    const part = from === undefined ? body : body.slice(Number(from), Number(to) + 1);
    const status = from === undefined ? statusCode : 206;
    const response = Readable.from([Buffer.from(part)], { objectMode: false });
    sent.emit('response', Object.assign(response, { statusCode: status, headers: {} }));
  }
  const sent = Object.assign(new EventEmitter(), {
    abort: nothing,
    followRedirect: nothing as () => void,
    end: () => send(`https://${options.hostname}${options.path}`),
  });
  return sent;
}

const app = {
  isPackaged: true,
  whenReady: async () => undefined,
  getVersion: () => '3.7.0',
  getName: () => 'Team-X',
  getPath: () => join(folder, 'user-data'),
  getAppPath: () => folder,
  on: nothing,
  once: nothing,
  quit: nothing,
};
const electron = {
  app,
  net: { request },
  session: { fromPartition: () => ({}) },
  autoUpdater: { on: nothing },
};
const loader = Module as unknown as { _load(id: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = (id, ...rest) => (id === 'electron' ? electron : load.call(loader, id, ...rest));

const { autoUpdater } = createRequire(updaterUrl)('electron-updater');
autoUpdater.logger = null;
let installs = 0;
autoUpdater.quitAndInstall = () => {
  installs += 1;
};

const { createUpdaterService } = await import(updaterUrl);
const updater = createUpdaterService({ isDev: false, isTestMode: false, platform });
const checks = [await updater.checkForUpdate(), await updater.checkForUpdate()];
const checked = requests.length;
const installed = await updater.downloadAndInstall();
console.log(JSON.stringify({ checks, checked, installed, installs, requests }));
process.exit(0);

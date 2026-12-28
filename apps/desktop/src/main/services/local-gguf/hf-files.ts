/** Where a downloaded model may be written, and the file system calls that takes. */

import { isAbsolute, resolve, sep } from 'node:path';

import type { LocalGgufError } from '@team-x/shared-types';

/** An open, append-positioned handle on the `.part` file. */
export interface HfFileSink {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

/** The filesystem surface the download manager needs, and nothing more. */
export interface HfFs {
  ensureDir(dir: string): Promise<void>;
  isDirectory(path: string): Promise<boolean>;
  /** Byte length of `path`, or null when it does not exist. */
  size(path: string): Promise<number | null>;
  openAppend(path: string): Promise<HfFileSink>;
  openTruncate(path: string): Promise<HfFileSink>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Bytes free to this process on the volume holding `dir`, or null when unknown. */
  freeBytes?(dir: string): Promise<number | null>;
}

/**
 * Carries a typed {@link LocalGgufError} so the IPC layer can surface a
 * structured kind to the renderer rather than a bare `Error`. Mirrors
 * `RuntimeServiceError` and `EndpointServiceError`.
 */
export class HfServiceError extends Error {
  constructor(
    message: string,
    public readonly error?: LocalGgufError,
  ) {
    super(message);
    this.name = 'HfServiceError';
  }
}

/**
 * Resolve `filename` inside `targetFolder`, refusing anything that escapes it.
 *
 * `filename` is renderer-supplied and lands on disk, so this is a security
 * boundary rather than a nicety. Nested paths are legitimate (HF repos publish
 * `Q8_0/model.gguf`), which rules out a blanket separator ban — the check is
 * that the *resolved* path stays under the resolved folder.
 */
export function resolveWithinFolder(
  targetFolder: string,
  filename: string,
): { root: string; full: string; urlPath: string } {
  if (filename.trim().length === 0) {
    throw new HfServiceError('A filename is required.');
  }
  if (isAbsolute(filename) || /^[A-Za-z]:/.test(filename)) {
    throw new HfServiceError(`The filename "${filename}" must be relative to the target folder.`);
  }
  // Normalize Windows separators so a `..\` segment cannot slip past a
  // POSIX-only split when the main process runs on Linux or macOS.
  const segments = filename.split(/[\\/]+/).filter((s) => s.length > 0);
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
    throw new HfServiceError(`The filename "${filename}" must not contain path traversal.`);
  }
  for (const segment of segments) assertPortableSegment(filename, segment);

  // The Discover panel only offers `.gguf` siblings, so anything else reaching
  // here came from somewhere other than that UI. Refusing it keeps a
  // compromised renderer from using the Hub as a way to drop arbitrary repo
  // files (scripts, DLLs, configs) onto disk.
  if (!/\.gguf$/i.test(segments[segments.length - 1] ?? '')) {
    throw new HfServiceError(
      `Only GGUF model files can be downloaded; "${filename}" is not a .gguf file.`,
    );
  }

  const root = resolve(targetFolder);
  const full = resolve(root, ...segments);
  // Encode per segment: encodeURIComponent over the whole string would turn
  // the separator into `%2F` and ask the Hub for one oddly-named file.
  const urlPath = segments.map(encodeURIComponent).join('/');
  if (full !== root && !full.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new HfServiceError(`The filename "${filename}" resolves outside the target folder.`);
  }
  return { root, full, urlPath };
}

/** Device names Windows reserves in every folder, with or without an extension. */
const WINDOWS_RESERVED =
  /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i;

/**
 * A path segment must mean the same file on every OS the library may live on
 * (a NAS share is read from Windows and macOS alike). Refused everywhere:
 *
 *   - Windows device names (`CON.gguf` writes to the console, not a file);
 *   - characters Windows forbids, including `:`, which opens an NTFS
 *     alternate data stream (`a:b.gguf` writes a hidden stream on `a`);
 *   - a trailing dot or space, which Windows drops, so `Q8_0.` and `Q8_0`
 *     would be one folder there and two everywhere else.
 */
function assertPortableSegment(filename: string, segment: string): void {
  if (WINDOWS_RESERVED.test(segment)) {
    throw new HfServiceError(
      `The filename "${filename}" uses "${segment}", a device name reserved by Windows.`,
    );
  }
  const hasControl = [...segment].some((c) => c.charCodeAt(0) < 0x20);
  if (hasControl || /[<>:"|?*]/.test(segment)) {
    throw new HfServiceError(
      `The filename "${filename}" contains a character that is not allowed in file names.`,
    );
  }
  if (/[. ]$/.test(segment)) {
    throw new HfServiceError(
      `The filename "${filename}" has a segment ending in a dot or a space, which Windows drops.`,
    );
  }
}

/**
 * Comparison key for a destination path. Windows and macOS filesystems are
 * case-insensitive by default, so `Model.gguf` and `model.gguf` are one file
 * there and must count as one destination; APFS also treats composed and
 * decomposed Unicode (`café` typed two ways) as one name.
 */
export function destinationKey(path: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return path.normalize('NFC').toLowerCase();
  if (platform === 'win32') return path.toLowerCase();
  return path;
}

/** Margin left free on the volume after a download, so the OS is never starved. */
export const DISK_HEADROOM_BYTES = 256 * 1024 * 1024;

export function createNodeHfFs(): HfFs {
  return {
    async ensureDir(dir) {
      const { mkdir } = await import('node:fs/promises');
      await mkdir(dir, { recursive: true });
    },
    async isDirectory(path) {
      const { stat } = await import('node:fs/promises');
      try {
        return (await stat(path)).isDirectory();
      } catch {
        return false;
      }
    },
    async size(path) {
      const { stat } = await import('node:fs/promises');
      try {
        return (await stat(path)).size;
      } catch {
        return null;
      }
    },
    async openAppend(path) {
      const { open } = await import('node:fs/promises');
      const handle = await open(path, 'a');
      return {
        write: async (chunk) => {
          await handle.write(chunk);
        },
        close: () => handle.close(),
      };
    },
    async openTruncate(path) {
      const { open } = await import('node:fs/promises');
      const handle = await open(path, 'w');
      return {
        write: async (chunk) => {
          await handle.write(chunk);
        },
        close: () => handle.close(),
      };
    },
    async rename(from, to) {
      const { rename } = await import('node:fs/promises');
      await rename(from, to);
    },
    async remove(path) {
      const { rm } = await import('node:fs/promises');
      await rm(path, { force: true });
    },
    async freeBytes(dir) {
      const { statfs } = await import('node:fs/promises');
      try {
        const info = await statfs(dir);
        return Number(info.bavail) * Number(info.bsize);
      } catch {
        // Some network filesystems do not answer statfs; the write itself
        // still reports a full disk.
        return null;
      }
    },
  };
}

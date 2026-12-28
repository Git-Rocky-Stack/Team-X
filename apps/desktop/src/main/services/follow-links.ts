import { realpath } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

/**
 * Leaves a mapped drive as `Z:`, the way a person writes it in a folder limit.
 * The native version turns it into its network address.
 */
const realpathWithDrives = promisify(realpath);
const nativeRealpath = promisify(realpath.native);

/** Windows also knows `secret folder` as `SECRET~1`, which only the native version spells out. */
const spelledOut = (path: string) =>
  process.platform === 'win32' && /~\d/.test(path)
    ? nativeRealpath(path)
    : realpathWithDrives(path);

/** Where a path really leads, following links in the part of it that exists. */
export async function followLinks(
  path: string,
  realpathOf: (path: string) => Promise<string> = spelledOut,
): Promise<string> {
  try {
    return await realpathOf(path);
  } catch (err) {
    const parent = dirname(path);
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) throw err;
    return join(await followLinks(parent, realpathOf), basename(path));
  }
}

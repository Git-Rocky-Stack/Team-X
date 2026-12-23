/** Electron wraps every rejected `ipcRenderer.invoke` in this prefix. */
const IPC_WRAPPER = /^Error invoking remote method '[^']*': (?:\w*Error: )?/;
/** Handlers tag their own messages with the channel: `[ipc] vault.upload: ...`. */
const HANDLER_TAG = /^\[[\w-]+\]\s*(?:[\w.]+:\s*)?/;

/**
 * The part of an error worth showing an operator: the cause, without the
 * transport wrapper and channel tag it arrived in. `fallback` covers errors
 * that carry no message.
 */
export function errorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const cause = raw.replace(IPC_WRAPPER, '').replace(HANDLER_TAG, '').trim();
  return cause.length > 0 ? cause.charAt(0).toUpperCase() + cause.slice(1) : fallback;
}

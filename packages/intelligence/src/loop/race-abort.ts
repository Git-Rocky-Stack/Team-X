/** The error every abort in the loop ends in. */
function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

/**
 * Settles with `work`, or rejects with an AbortError as soon as `signal`
 * aborts. Work that ignores its signal is left behind and its outcome dropped,
 * so a stuck provider or tool cannot hold the run open.
 */
export async function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort = (): void => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortError());
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

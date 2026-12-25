/** The HTTP call both embedding adapters make: bounded in time, with failures a person can read. */

const BASE_TIMEOUT_MS = 30_000;
const TIMEOUT_PER_TEXT_MS = 2_000;
const MAX_REASON_CHARS = 300;

export interface EmbedRequest {
  /** As it reads mid-sentence: "Could not reach {service} at ...". */
  service: string;
  url: string;
  headers?: Record<string, string>;
  model: string;
  texts: string[];
  fetchImpl?: typeof fetch;
  /** Defaults to room for a cold model load plus time per text. */
  timeoutMs?: number;
}

export function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (url[end - 1] === '/') end -= 1;
  return url.slice(0, end);
}

/** Ollama answers `{ error: "..." }`, OpenAI `{ error: { message: "..." } }`. */
function reasonIn(body: string): string {
  try {
    const { error } = JSON.parse(body) as { error?: string | { message?: string } };
    const reason = typeof error === 'string' ? error : error?.message;
    if (reason) return reason;
  } catch {
    /* not JSON: show the body itself */
  }
  return body;
}

function describeFailure(err: unknown, target: string): Error {
  if (err instanceof Error && err.name === 'TimeoutError') {
    return new Error(`No answer in time from ${target}.`, { cause: err });
  }
  if (err instanceof TypeError) {
    return new Error(`Could not reach ${target}.`, { cause: err });
  }
  return err instanceof Error ? err : new Error(String(err));
}

export async function postEmbedRequest(request: EmbedRequest): Promise<unknown> {
  const { service, url, headers, model, texts } = request;
  const fetchImpl = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? BASE_TIMEOUT_MS + TIMEOUT_PER_TEXT_MS * texts.length;
  const target = `${service} at ${new URL(url).origin}`;

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ model, input: texts }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const reason = reasonIn(await response.text().catch(() => ''));
      throw new Error(
        `The request to ${target} failed with status ${response.status}: ${reason.slice(0, MAX_REASON_CHARS)}`,
      );
    }
    return await response.json();
  } catch (err) {
    throw describeFailure(err, target);
  }
}

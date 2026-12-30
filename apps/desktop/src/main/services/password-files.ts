/**
 * Files that are there to hold passwords. Of these a model gets the name and never the text by
 * itself: not with a ticket (`ticket-files-context.ts`), and not from Retrieval, which keeps them
 * out of its index. An employee who may read files can still open one on purpose.
 */
import { withoutHidden } from './readable-text.js';

/** `.env`, `production.env`, `.env.local.txt`, `.envrc`. An envelope is another word. */
const ENV_FILE = /\.env(?!elope)/iu;

/**
 * What such a file is called: `credentials.json`, `api-keys.txt`. Anywhere in the name, as in
 * `DBpasswords.txt`, so that in doubt the text stays here. A secretary, a tokenizer, tokenomics,
 * and what is passwordless are other words.
 */
const SECRET_WORD =
  /credential|secret(?!ar(?:y|ies|iat))|password(?!less)|token(?!iz|omic)|api[\s._-]*key|service[\s._-]*account/iu;

/** Data, or no ending at all, as AWS names its file. A document such as `secrets.md` is to be read. */
const DATA_FILE =
  /^\.?[^.]*$|\.(?:json[5c]?|ya?ml|toml|ini|cfg|conf|config|properties|xml|[ct]sv|txt|log)$/iu;

/** What a copy has at its end, as in `secrets.yaml.bak`. */
const COPY_ENDING = /(?:\.(?:bak|old|orig|backup)|[~.\s])+$/iu;

/** Asked of the name that a file has now, in capitals or not. */
export function holdsPasswords(name: string): boolean {
  const seen = withoutHidden(name);
  if (ENV_FILE.test(seen)) return true;
  return SECRET_WORD.test(seen) && DATA_FILE.test(seen.replace(COPY_ENDING, ''));
}

/** What a model is told in place of the text. */
export const TEXT_NOT_SENT = 'its text is not sent, the file can hold passwords';

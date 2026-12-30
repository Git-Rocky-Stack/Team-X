/**
 * Files that are there to hold passwords. Of these a model gets the name and never the text by
 * itself: not with a ticket (`ticket-files-context.ts`), and not from Retrieval, which keeps them
 * out of its index. An employee who may read files can still open one on purpose.
 */
import { withoutHidden } from './readable-text.js';

/** `.env`, `production.env`, `.env.local.txt`. */
const ENV_FILE = /\.env(?!\p{Script=Latin})/iu;

/** What such a file is called: `credentials.json`, `api-keys.txt`. `secretary.json` is another word. */
const SECRET_WORD =
  /(?<!\p{L})(?:credential|secret|password|token|api[\s._-]*key|service[\s._-]*account)s?(?!\p{L})/iu;

/** Data, or no ending at all, as AWS names its file. A document such as `secrets.md` is to be read. */
const DATA_FILE =
  /^\.?[^.]*$|\.(?:json[5c]?|ya?ml|toml|ini|cfg|conf|config|properties|xml|[ct]sv|txt|log)$/iu;

/** What a copy has at its end, as in `secrets.yaml.bak`. */
const COPY_ENDING = /(?:\.(?:bak|old|orig|backup)|[~.\s])+$/iu;

/** Asked of the name that a file has now, in capitals or not. */
export function holdsPasswords(name: string): boolean {
  const seen = withoutHidden(name);
  if (ENV_FILE.test(seen)) return true;
  // `clientSecret.json` and `secretsDB.json` have the word too, once they are taken apart.
  const words = [seen, seen.replace(/(?<=\p{Ll})(?=\p{Lu})|(?=\p{Lu}\p{Ll})/gu, ' ')];
  return (
    words.some((text) => SECRET_WORD.test(text)) && DATA_FILE.test(seen.replace(COPY_ENDING, ''))
  );
}

/** What a model is told in place of the text. */
export const TEXT_NOT_SENT = 'its text is not sent, the file can hold passwords';

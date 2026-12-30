/**
 * Files that are there to hold passwords. Of these a model gets the name and never the text by
 * itself: not with a ticket (`ticket-files-context.ts`), and not from Retrieval, which keeps them
 * out of its index. An employee who may read files can still open one on purpose.
 */
import { withoutHidden } from './readable-text.js';

/**
 * `.env`, `production.env`, `.env.local.txt`, in capitals too. Asked of the name a file has now, so
 * a new name counts at once.
 */
export const holdsPasswords = (name: string) =>
  /\.env(?!\p{Script=Latin})/iu.test(withoutHidden(name));

/** What a model is told in place of the text. */
export const TEXT_NOT_SENT = 'its text is not sent, a .env file can hold passwords';

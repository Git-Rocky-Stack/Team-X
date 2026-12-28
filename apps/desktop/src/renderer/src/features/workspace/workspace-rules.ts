/** Same limits as `companies.create` and `companies.update` in the main process. */
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const MAX_NAME_LENGTH = 120;

export type WorkspaceTheme = 'dark' | 'light';

export interface WorkspaceFieldErrors {
  name: string | null;
  slug: string | null;
}

export const NO_FIELD_ERRORS: WorkspaceFieldErrors = { name: null, slug: null };

export function normalizeTheme(theme: string | undefined): WorkspaceTheme {
  return theme === 'light' ? 'light' : 'dark';
}

export function suggestSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '');
}

function nameError(name: string): string | null {
  const length = name.trim().length;
  if (length === 0) return 'Name is required.';
  return length > MAX_NAME_LENGTH ? `Name must be ${MAX_NAME_LENGTH} characters or fewer.` : null;
}

/** Null when both fields will be accepted. */
export function validateWorkspace(name: string, slug: string): WorkspaceFieldErrors | null {
  const errors = {
    name: nameError(name),
    slug: SLUG_REGEX.test(slug)
      ? null
      : 'Use 1 to 63 lowercase letters, digits or hyphens, and do not start with a hyphen.',
  };
  return errors.name || errors.slug ? errors : null;
}

/** Main reports a taken slug as `slug "x" is already in use`; it belongs on the slug field. */
export function slugTakenError(message: string): string | null {
  return /slug\s+["']?.*["']?\s+is already in use/i.test(message)
    ? 'A workspace with this slug already exists.'
    : null;
}

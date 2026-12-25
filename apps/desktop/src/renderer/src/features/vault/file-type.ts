import { NONE } from '@/lib/format.js';

/**
 * What to call a file's type. The extension people know (`DOCX`) beats the
 * registered name of its MIME type (`vnd.openxmlformats-officedocument…`).
 */
export function fileTypeLabel(file: { originalName: string; mimeType: string }): string {
  const extension = /[^.]\.([a-z0-9]{1,8})$/i.exec(file.originalName)?.[1];
  return (extension ?? file.mimeType.split('/')[1] ?? NONE).toUpperCase();
}

/** Labels are stored as a JSON array; anything else reads as no labels. */
export function parseLabels(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed)
      ? parsed.filter((label): label is string => typeof label === 'string')
      : [];
  } catch {
    return [];
  }
}

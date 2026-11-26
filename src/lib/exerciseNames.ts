/** Matching exercise names: case, punctuation and a trailing plural "s" don't matter. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/(\w{3,})s\b/g, '$1');
}

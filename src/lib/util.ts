/** Small shared helpers. No dependencies on purpose. */

/** Collision-resistant id. crypto.randomUUID is available in every secure context. */
export function newId(prefix = ''): string {
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix + uuid.replace(/-/g, '').slice(0, 20);
}

/** Join class names, dropping falsy entries. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function nowISO(): string {
  return new Date().toISOString();
}

/** Clamp with a readable name. */
export function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}

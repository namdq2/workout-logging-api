import type { InputErrors } from './input-errors.js';

const MAX_TEXT_LENGTH = 100;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function checkKnownFields(
  errors: InputErrors,
  value: Record<string, unknown>,
  known: string[],
  place = '',
): void {
  for (const field of Object.keys(value)) {
    if (!known.includes(field)) errors.add(`${place}${field}`, 'This field is not known.');
  }
}

/** Reads a `userId` or a name. After an error it returns an empty text, which is never used. */
export function readText(errors: InputErrors, name: string, value: unknown, place = ''): string {
  // Spreading counts characters. `length` would count an emoji as two.
  if (typeof value !== 'string' || value === '' || [...value].length > MAX_TEXT_LENGTH) {
    errors.add(
      `${place}${name}`,
      `\`${name}\` must be text with 1 to ${MAX_TEXT_LENGTH} characters.`,
    );
    return '';
  }
  if (value.includes('\0') || !value.isWellFormed()) {
    errors.add(`${place}${name}`, `\`${name}\` must not have a NUL character or broken Unicode.`);
    return '';
  }
  return value;
}

import { parse, type ParsedUrlQuery } from 'node:querystring';
import { BadRequestException } from '@nestjs/common';
import type { InputErrors } from './input-errors.js';

/** Replaces the query parser of Express, which repairs broken encoding instead of refusing it. */
export function parseQuery(raw: string | undefined): ParsedUrlQuery {
  try {
    decodeURIComponent(raw ?? '');
  } catch {
    throw new BadRequestException({ detail: 'The query is not percent-encoded correctly.' });
  }
  // Without `maxKeys: 0`, parameters after the first 1,000 would be ignored.
  return parse(raw ?? '', '&', '=', { maxKeys: 0 });
}

/** Refuses unknown and repeated parameters, and returns the others as text. */
export function readQuery(
  errors: InputErrors,
  query: ParsedUrlQuery,
  known: string[],
): Record<string, string | undefined> {
  const values: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(query)) {
    if (!known.includes(name)) {
      errors.add(name, 'This parameter is not known.');
    } else if (Array.isArray(value)) {
      errors.add(name, `\`${name}\` must be sent only once.`);
      values[name] = value[0];
    } else {
      values[name] = value;
    }
  }
  return values;
}

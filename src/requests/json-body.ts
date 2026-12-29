import { isUtf8 } from 'node:buffer';
import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import { raw, type RequestHandler } from 'express';
import { isObject } from './fields.js';

const WRONG_ENCODING = {
  detail: 'This `Content-Encoding` is not supported. Send the body without one.',
};

/**
 * Reads the body as a JSON object. The JSON parser of Express is not used, because it accepts an
 * empty body and lists, and replaces bytes that are not UTF-8.
 */
export function readJsonBody(maxBytes: number): RequestHandler {
  const readBytes = raw({ type: () => true, limit: maxBytes });
  return (request, response, next) => {
    if (request.method !== 'POST') {
      next();
      return;
    }
    const type = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/json') {
      next(new UnsupportedMediaTypeException());
      return;
    }
    readBytes(request, response, (error?: unknown) => {
      if (error !== undefined) {
        next(isUnknownEncoding(error) ? new UnsupportedMediaTypeException(WRONG_ENCODING) : error);
        return;
      }
      try {
        request.body = parseObject(request.body);
      } catch (problem) {
        next(problem);
        return;
      }
      next();
    });
  };
}

// Express has one status for both kinds of 415, and tells them apart by the type.
function isUnknownEncoding(error: unknown): boolean {
  return (error as { type?: string }).type === 'encoding.unsupported';
}

// TypeScript does not know the third argument yet.
type Reviver = (key: string, value: unknown) => unknown;

/**
 * JavaScript reads 100.00000000000000000001 as 100. Such a number becomes NaN, which every check of
 * a number refuses, so the error gets its place like any other.
 */
function refuseRounding(_key: string, value: unknown, context: { source?: string }): unknown {
  if (typeof value !== 'number' || context.source === undefined) return value;
  return significantPart(context.source) === significantPart(String(value)) ? value : NaN;
}

/** Gives equal numbers the same text: 100, 100.0 and 1e2 all become "1e2". The sign is left out. */
function significantPart(number: string): string {
  const [, whole = '', fraction = '', exponent = '0'] =
    /^-?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(number) ?? [];
  const digits = (whole + fraction).replace(/^0+/, '');
  // A loop, because /0+$/ is very slow on a long number with many zeros.
  let end = digits.length;
  while (digits[end - 1] === '0') end -= 1;
  if (end === 0) return '0';
  return `${digits.slice(0, end)}e${Number(exponent) - fraction.length + digits.length - end}`;
}

function parseObject(bytes: unknown): Record<string, unknown> {
  let value: unknown;
  if (Buffer.isBuffer(bytes) && isUtf8(bytes)) {
    try {
      value = JSON.parse(bytes.toString('utf8'), refuseRounding as Reviver);
    } catch (error) {
      // Too many levels use up the call stack. Any other error means that this is not JSON.
      if (error instanceof RangeError) {
        throw new BadRequestException({ detail: 'The body is nested too deeply.' });
      }
    }
  }
  if (!isObject(value))
    throw new BadRequestException({ detail: 'The body must be a JSON object.' });
  return value;
}

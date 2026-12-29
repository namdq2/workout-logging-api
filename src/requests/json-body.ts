import { isUtf8 } from 'node:buffer';
import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import { raw, type RequestHandler } from 'express';
import { isObject } from './fields.js';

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
        next(error);
        return;
      }
      request.body = parseObject(request.body);
      if (request.body !== null) next();
      else next(new BadRequestException({ detail: 'The body must be a JSON object.' }));
    });
  };
}

function parseObject(bytes: unknown): Record<string, unknown> | null {
  if (!Buffer.isBuffer(bytes) || !isUtf8(bytes)) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString('utf8'));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

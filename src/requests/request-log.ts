import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('Request');

/**
 * Writes one line for each request. The path is the one of the endpoint, or null if there is none.
 * The path as sent may hold a `userId`, for example if the `?` before the query was encoded.
 */
export function logRequest(request: Request, response: Response, next: NextFunction): void {
  const start = performance.now();
  const requestId = randomUUID();
  // "close" also comes if the caller leaves before the answer. The status is then null.
  response.once('close', () => {
    logger.log({
      requestId,
      method: request.method,
      path: (request.route as { path: string } | undefined)?.path ?? null,
      status: response.writableFinished ? response.statusCode : null,
      durationMs: Math.round(performance.now() - start),
      ...(response.locals.failure as object | undefined),
    });
  });
  next();
}

import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('Request');

/** Writes one line for each request. The query is left out, because it holds the `userId`. */
export function logRequest(request: Request, response: Response, next: NextFunction): void {
  const start = performance.now();
  const requestId = randomUUID();
  // "close" also comes if the caller leaves before the answer. The status is then null.
  response.once('close', () => {
    logger.log({
      requestId,
      method: request.method,
      path: request.originalUrl.split('?')[0],
      status: response.writableFinished ? response.statusCode : null,
      durationMs: Math.round(performance.now() - start),
      ...(response.locals.failure as object | undefined),
    });
  });
  next();
}

import { STATUS_CODES } from 'node:http';
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

const DETAILS: Record<number, string> = {
  400: 'The request cannot be read.',
  404: 'There is nothing at this address.',
  413: 'The body is too large.',
  415: 'The body must be JSON, sent with the header `Content-Type: application/json`.',
  500: 'The server failed unexpectedly.',
};

/**
 * Gives every error the format of RFC 9457. Our own exceptions carry an object with `detail`, any
 * other members of the answer, and `retryAfter` in seconds, which becomes a header.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    response.locals.failure = describeForLog(error, status);

    const { detail, retryAfter, ...members } = ownContent(error);
    if (retryAfter !== undefined) response.set('Retry-After', String(retryAfter));
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: STATUS_CODES[status],
        status,
        detail: detail ?? DETAILS[status],
        ...members,
      });
  }
}

interface OwnContent {
  detail?: string;
  retryAfter?: number;
  [member: string]: unknown;
}

// Exceptions of NestJS and Express have a content of their own, which is not our format.
function ownContent(error: unknown): OwnContent {
  const content = error instanceof HttpException ? error.getResponse() : {};
  return typeof content === 'object' && 'detail' in content ? (content as OwnContent) : {};
}

/**
 * The message of an error may hold parts of the workout, so it is never logged. Our own code gives
 * a cause as text only if it is safe to log.
 */
function describeForLog(error: unknown, status: number): { cause?: string; stack?: string[] } {
  if (status < 500 || !(error instanceof Error)) return {};
  const cause = typeof error.cause === 'string' ? error.cause : error.name;
  if (status !== 500) return { cause };
  const stack = error.stack?.split('\n').filter((line) => /^\s+at /.test(line));
  return { cause, stack: stack?.map((line) => line.trim()) };
}

import { Controller, Get, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { WorkoutHistory, type HistoryAnswer } from './workout-history.js';
import type { LogRequest } from './workout-input.js';
import { WorkoutLogging, type LogResult } from './workout-logging.js';

@Controller('workout-entries')
export class WorkoutsController {
  constructor(
    private readonly logging: WorkoutLogging,
    private readonly history: WorkoutHistory,
  ) {}

  @Post()
  async logOne(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogResult['answer']> {
    return withStatus(response, await this.logging.logOne(toLogRequest(request)));
  }

  @Post('bulk')
  async logSeveral(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogResult['answer']> {
    return withStatus(response, await this.logging.logSeveral(toLogRequest(request)));
  }

  @Get()
  readHistory(@Query() query: Record<string, string | string[]>): Promise<HistoryAnswer> {
    return this.history.read(query);
  }
}

function toLogRequest(request: Request): LogRequest {
  return {
    body: request.body as LogRequest['body'],
    query: request.query as LogRequest['query'],
    // `headers` would join a repeated key into one, and hide it.
    idempotencyKeys: request.headersDistinct['idempotency-key'] ?? [],
  };
}

/** Sets 201 for a new workout and 200 for a resend, and returns the answer. */
function withStatus(response: Response, { isNew, answer }: LogResult): LogResult['answer'] {
  response.status(isNew ? HttpStatus.CREATED : HttpStatus.OK);
  return answer;
}

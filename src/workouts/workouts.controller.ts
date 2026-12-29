import { Body, Controller, Get, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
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
    @Body() body: LogRequest['body'],
    @Query() query: LogRequest['query'],
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogResult['answer']> {
    // `headers` would join a repeated key into one, and hide it.
    const idempotencyKeys = request.headersDistinct['idempotency-key'] ?? [];
    const { isNew, answer } = await this.logging.logOne({ body, query, idempotencyKeys });
    response.status(isNew ? HttpStatus.CREATED : HttpStatus.OK);
    return answer;
  }

  @Get()
  readHistory(@Query() query: Record<string, string | string[]>): Promise<HistoryAnswer> {
    return this.history.read(query);
  }
}

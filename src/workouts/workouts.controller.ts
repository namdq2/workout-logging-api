import { Body, Controller, Headers, HttpStatus, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { LogRequest } from './workout-input.js';
import { WorkoutLogging, type LogResult } from './workout-logging.js';

@Controller('workout-entries')
export class WorkoutsController {
  constructor(private readonly logging: WorkoutLogging) {}

  @Post()
  async logOne(
    @Body() body: LogRequest['body'],
    @Query() query: LogRequest['query'],
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogResult['answer']> {
    const { isNew, answer } = await this.logging.logOne({ body, query, idempotencyKey });
    response.status(isNew ? HttpStatus.CREATED : HttpStatus.OK);
    return answer;
  }
}

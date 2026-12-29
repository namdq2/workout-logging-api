import { Body, Controller, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { LogRequest } from './workout-input.js';
import { WorkoutLogging, type LogResult } from './workout-logging.js';

@Controller('workout-entries')
export class WorkoutsController {
  constructor(private readonly logging: WorkoutLogging) {}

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
}

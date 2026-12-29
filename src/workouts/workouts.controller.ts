import { Body, Controller, Headers, HttpStatus, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { WorkoutLogging, type LogResult } from './workout-logging.js';

@Controller('workout-entries')
export class WorkoutsController {
  constructor(private readonly logging: WorkoutLogging) {}

  @Post()
  async logOne(
    @Body() body: Record<string, unknown>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogResult['answer']> {
    const { isNew, answer } = await this.logging.logOne(body, idempotencyKey);
    response.status(isNew ? HttpStatus.CREATED : HttpStatus.OK);
    return answer;
  }
}

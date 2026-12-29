import { Controller, Get, Query } from '@nestjs/common';
import { Database } from './database/database.js';
import { InputErrors } from './requests/input-errors.js';
import { readQuery } from './requests/query.js';

@Controller('health')
export class HealthController {
  constructor(private readonly database: Database) {}

  @Get()
  async check(@Query() query: Record<string, string | string[]>): Promise<{ status: string }> {
    const errors = new InputErrors();
    readQuery(errors, query, []);
    errors.throwIfAny();
    await this.database.check();
    return { status: 'ok' };
  }
}

import { Controller, Get } from '@nestjs/common';
import { Database } from './database/database.js';

@Controller('health')
export class HealthController {
  constructor(private readonly database: Database) {}

  @Get()
  async check(): Promise<{ status: string }> {
    await this.database.check();
    return { status: 'ok' };
  }
}

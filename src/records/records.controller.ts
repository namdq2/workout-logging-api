import { Controller, Get, Query } from '@nestjs/common';
import { PersonalRecords, type RecordsAnswer } from './personal-records.js';

@Controller('personal-records')
export class RecordsController {
  constructor(private readonly records: PersonalRecords) {}

  @Get()
  find(@Query() query: Record<string, string | string[]>): Promise<RecordsAnswer> {
    return this.records.find(query);
  }
}

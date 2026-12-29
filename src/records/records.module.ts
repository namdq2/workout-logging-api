import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PersonalRecords } from './personal-records.js';
import { RecordStore } from './record-store.js';
import { RecordsController } from './records.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [RecordsController],
  providers: [PersonalRecords, RecordStore],
})
export class RecordsModule {}

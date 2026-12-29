import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { Settings } from './config/settings.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { readJsonBody } from './requests/json-body.js';
import { RecordsModule } from './records/records.module.js';
import { WorkoutsController } from './workouts/workouts.controller.js';
import { WorkoutsModule } from './workouts/workouts.module.js';

@Module({
  imports: [ConfigModule, DatabaseModule, WorkoutsModule, RecordsModule],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  constructor(private readonly settings: Settings) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(readJsonBody(this.settings.maxBodyBytes)).forRoutes(WorkoutsController);
  }
}

import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { ExercisesModule } from '../exercises/exercises.module.js';
import { HistoryStore } from './history-store.js';
import { WorkoutHistory } from './workout-history.js';
import { WorkoutLogging } from './workout-logging.js';
import { WorkoutStore } from './workout-store.js';
import { WorkoutsController } from './workouts.controller.js';

@Module({
  imports: [ConfigModule, DatabaseModule, ExercisesModule],
  controllers: [WorkoutsController],
  providers: [WorkoutLogging, WorkoutStore, WorkoutHistory, HistoryStore],
})
export class WorkoutsModule {}

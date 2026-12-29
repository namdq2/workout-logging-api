import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { ExercisesModule } from '../exercises/exercises.module.js';
import { WorkoutLogging } from './workout-logging.js';
import { WorkoutStore } from './workout-store.js';
import { WorkoutsController } from './workouts.controller.js';

@Module({
  imports: [ConfigModule, DatabaseModule, ExercisesModule],
  controllers: [WorkoutsController],
  providers: [WorkoutLogging, WorkoutStore],
})
export class WorkoutsModule {}

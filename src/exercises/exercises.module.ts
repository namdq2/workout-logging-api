import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { ExerciseCatalogue } from './exercise-catalogue.js';

@Module({
  imports: [ConfigModule],
  providers: [ExerciseCatalogue],
  exports: [ExerciseCatalogue],
})
export class ExercisesModule {}

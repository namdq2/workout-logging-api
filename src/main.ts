import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { Settings } from './config/settings.js';
import { ProblemFilter } from './requests/problem.filter.js';
import { parseQuery } from './requests/query.js';
import { logRequest } from './requests/request-log.js';

const logger = new ConsoleLogger({ json: true });

try {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger,
    bodyParser: false,
    abortOnError: false,
  });
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('query parser', parseQuery);
  app.use(logRequest);
  app.useGlobalFilters(new ProblemFilter());

  // Finishes the running requests, then closes the connections. The process then ends by itself.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void app.close());
  }

  await app.listen(app.get(Settings).port);
  const { port } = app.getHttpServer().address() as { port: number };
  Logger.log(`Listening on port ${port}`, 'Start');
} catch (error) {
  logger.fatal(`The API cannot start. ${(error as Error).message}`, 'Start');
  process.exitCode = 1;
}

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

  const settings = app.get(Settings);
  // Finishes the running requests, then closes the connections. The process then ends by itself,
  // or at the limit if a caller never completes a request. The limit is one second longer than the
  // longest write, which makes 9 seconds: Docker kills the process after 10.
  const stopLimitMs = settings.connectionWaitMs + settings.writeAnswerWaitMs + 1000;
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    // `npm start` passes Ctrl-C on, so the signal comes twice. The second one changes nothing.
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      setTimeout(() => process.exit(0), stopLimitMs).unref();
      void app.close();
    });
  }

  await app.listen(settings.port);
  const { port } = app.getHttpServer().address() as { port: number };
  Logger.log(`Listening on port ${port}`, 'Start');
} catch (error) {
  logger.fatal(`The API cannot start. ${(error as Error).message}`, 'Start');
  process.exitCode = 1;
}

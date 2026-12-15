import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { configureApp } from './setup.js';

async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'], bodyParser: true });
  configureApp(app);
  await app.listen(config().PORT, '0.0.0.0');
}

void main();

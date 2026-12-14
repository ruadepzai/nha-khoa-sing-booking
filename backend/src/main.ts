import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { DatabaseService } from './database/database.service';
import { seedDatabase } from './database/seed';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: true,
    credentials: true,
  });

  // ADR-003: URL Versioning /api/v1/...
  app.setGlobalPrefix('api/v1');

  // Auto-seed nếu DB trống
  const db = app.get(DatabaseService);
  await db.init();
  const seeded = await seedDatabase(db, false);
  if (seeded) {
    logger.log('Auto-seeded initial Nha khoa Sing sample data (4 branches, 6 roles, 8 doctors, 10 patients)');
  }

  // Swagger OpenAPI documentation (WBS 3.4 & ADR-003)
  const swaggerCfg = new DocumentBuilder()
    .setTitle('Nha khoa Sing — API Đặt lịch Tái khám')
    .setDescription('Hệ thống Website Đặt lịch Tái khám Chuỗi phòng khám Nha khoa Sing (4 chi nhánh Hà Nội) — 17 FR / 21 BR')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerCfg);
  SwaggerModule.setup('api/docs', app, doc);

  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
  logger.log(`Backend NestJS running at http://localhost:${port}/api/v1`);
  logger.log(`Swagger OpenAPI docs at http://localhost:${port}/api/docs`);
}

bootstrap();

import { INestApplication, Logger, Type, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';

export function configureServiceApp(
  app: INestApplication,
  title: string,
): void {
  const expressApp = app as NestExpressApplication;
  // Số proxy đứng trước service: dev chỉ có gateway (1); docker prod có nginx + gateway (2).
  // Sai số này thì mọi người dùng chung một IP => giới hạn đăng nhập tính gộp cho cả trang.
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  expressApp.set('trust proxy', Number.isInteger(hops) && hops >= 0 ? hops : 1);
  expressApp.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  app.enableCors({
    origin: config.get<string>('WEB_ORIGIN'),
    credentials: true,
  });

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(`Artium ${title} API`)
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, doc);
}

/** Khởi động một service HTTP với cấu hình chuẩn (prefix /api, validation, swagger tại /docs). */
export async function bootstrapService(
  module: Type<unknown>,
  title: string,
): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(module);
  configureServiceApp(app, title);
  const port = app.get(ConfigService).getOrThrow<number>('PORT');
  await app.listen(port);
  Logger.log(
    `${title} service chạy tại http://localhost:${port} (docs: /docs)`,
    'Bootstrap',
  );
}

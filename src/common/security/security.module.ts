import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { CryptoService } from './crypto.service';
import { SecurityMiddleware } from './security.middleware';

@Module({
  providers: [CryptoService, SecurityMiddleware],
  exports: [CryptoService, SecurityMiddleware],
})
export class SecurityModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(SecurityMiddleware)
      .exclude('health', 'api(/)?', 'auth/login', 'users/email')
      .forRoutes('*');
  }
}

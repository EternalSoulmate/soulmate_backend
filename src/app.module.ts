import { Module } from '@nestjs/common';
import { DatabaseModule } from './common/databases/database.module';
import { FiltersModule } from './common/filters/filters.module';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    DatabaseModule,
    FiltersModule,
    AuthModule.forRoot(),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

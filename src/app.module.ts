import { Module } from '@nestjs/common';
import { DatabaseModule } from './common/databases/database.module';
import { FiltersModule } from './common/filters/filters.module';

@Module({
  imports: [
    DatabaseModule,
    FiltersModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}

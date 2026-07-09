import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Diary } from 'src/common/databases/postgre/entity/diary.entity';
import { DiariesService } from './diaries.service';
import { DiariesController } from './diaries.controller';
import { DiariesRepository } from './diaries.repository';
import { EmotionModule } from 'src/emotion/emotion.module';
import { AuthModule } from 'src/auth/auth.module';
import { ConfigModule } from '@nestjs/config';
@Module({
  imports: [
    TypeOrmModule.forFeature([Diary]), 
    EmotionModule,
    AuthModule,
    ConfigModule,
  ],
  controllers: [DiariesController],
  providers: [DiariesService, DiariesRepository],
  exports: [DiariesService], // VideoService에서 사용할 수 있도록 export
})
export class DiariesModule {}
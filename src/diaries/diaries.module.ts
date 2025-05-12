import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Diary } from "src/common/databases/postgre/entity/diary.entity";
import { DiariesService } from "./diaries.service";
import { DiariesController } from "./diaries.controller";

@Module({
  imports: [TypeOrmModule.forFeature([Diary])],
  controllers: [DiariesController],
  providers: [DiariesService],
})
export class DiariesModule {}

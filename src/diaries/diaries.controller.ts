import {
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Body,
  Query,
  UseGuards,
} from "@nestjs/common";
import { DiariesService } from "./diaries.service";
import { diariesSwagger } from "./diaries.swagger";
import { ApiTags } from "@nestjs/swagger";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { UpdateResult } from "typeorm";
import { Diary, EmotionData } from "src/common/databases/postgre/entity/diary.entity";
import { User } from "src/common/databases/postgre/entity/user.entity";
import { GetUser } from "src/common/decorators/user.decorator";
import { AuthGuard } from "src/auth/common/auth.guard";
@ApiTags("diaries")
@UseGuards(AuthGuard)
@Controller("diaries")
export class DiariesController {
  constructor(private readonly diariesService: DiariesService) {}

  @Get()
  @diariesSwagger.getDiaries()
  async getDiaries(): Promise<Diary[]> {
    return this.diariesService.getDiaries();
  }

  @Get("user")
  @diariesSwagger.getDiary()
  async getDiary(@GetUser() user: User): Promise<Diary[]> {
    return this.diariesService.getDiaryByUserId(user.id);
  }

  @Get("month")// 감정 정보만 추출
  @diariesSwagger.getDiaryByDate()
  async getDiaryByDate(
    @GetUser() user: User,
    @Query("year") year: string,
    @Query("month") month: string
  ): Promise<{date: Date, emotionData: EmotionData[]}[]> {// 날짜 순서대로 줄거니까 일자 맞게 시작점 정해서 나열하면 됨 -> 날짜별로 null 값이 있어서 안 됨
    const yearNumber = parseInt(year);
    const monthNumber = parseInt(month);
    return this.diariesService.getDiaryByMonth(user.id, yearNumber, monthNumber);
  }

  @Get("date")// 해당 날짜의 상세 정보 싹다 출력
  async getDiaryByDateMonth(
    @GetUser() user: User,
    @Query("year") year: string,
    @Query("month") month: string,
    @Query("date") date: string
  ): Promise<Diary> {
    const yearNumber = parseInt(year);
    const monthNumber = parseInt(month);
    const dateNumber = parseInt(date);
    return this.diariesService.getDiaryByDate(user.id, yearNumber, monthNumber, dateNumber);
  }

  //@Get("year")
  //@diariesSwagger.getDiaryByDateYear()
  //async getDiaryByDateYear(): Promise<Diary[]> {
  //  return this.diariesService.getDiaryByDateYear();
  //}

  @Post()
  @diariesSwagger.createDiary()
  async createDiary(
    @GetUser("id") userId: string,
    @Body() createDiaryDto: CreateDiaryDto
  ): Promise<Diary> {
    return this.diariesService.createDiary(userId, createDiaryDto);
  }

  @Patch(":id")
  @diariesSwagger.updateDiary()
  async updateDiary(
    @Param("id") id: number,
    @Body("todayDiary") todayDiary: string,
  ): Promise<UpdateResult> {
    return this.diariesService.updateDiary(id, todayDiary);
  }

  @Delete(":id")
  @diariesSwagger.deleteDiary()
  async deleteDiary(@Param("id") id: number): Promise<void> {
    await this.diariesService.deleteDiary(id);
  }
}

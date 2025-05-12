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
import { UpdateDiaryDto } from "./dto/updateDiary.dto";
import { UpdateResult } from "typeorm";
import { Diary } from "src/common/databases/postgre/entity/diary.entity";
import { GetDiaryByDateRequestDto } from "./dto/getDiaryByDate.dto";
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

  @Get("date")
  @diariesSwagger.getDiaryByDate()
  async getDiaryByDate(
    @GetUser() user: User,
    @Query() getDiaryByDateDto: GetDiaryByDateRequestDto
  ): Promise<Diary[]> {
    return this.diariesService.getDiaryByDate(user.id, getDiaryByDateDto);
  }

  //@Get("week")
  //@diariesSwagger.getDiaryByDateWeek()
  //async getDiaryByDateWeek(): Promise<Diary[]> {
  //  return this.diariesService.getDiaryByDateWeek();
  //}

  //@Get("month")
  //@diariesSwagger.getDiaryByDateMonth()
  //async getDiaryByDateMonth(): Promise<Diary[]> {
  //  return this.diariesService.getDiaryByDateMonth();
  //}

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
    @Body() updateDiaryDto: UpdateDiaryDto
  ): Promise<UpdateResult> {
    return this.diariesService.updateDiary(id, updateDiaryDto);
  }

  @Delete(":id")
  @diariesSwagger.deleteDiary()
  async deleteDiary(@Param("id") id: number): Promise<void> {
    await this.diariesService.deleteDiary(id);
  }
}

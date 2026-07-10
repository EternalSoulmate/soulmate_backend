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
} from '@nestjs/common';
import { DiariesService } from './diaries.service';
import { diariesSwagger } from './diaries.swagger';
import { ApiTags } from '@nestjs/swagger';
import { CreateDiaryDto } from './dto/createDiary.dto';
import { UpdateResult } from 'typeorm';
import { Diary, EmotionData } from 'src/common/databases/postgre/entity/diary.entity';
import { User } from 'src/common/databases/postgre/entity/user.entity';
import { GetUser } from 'src/common/decorators/user.decorator';
import { AuthGuard } from 'src/auth/common/auth.guard';
@ApiTags('diaries')
@UseGuards(AuthGuard)
@Controller('diaries')
export class DiariesController {
  constructor(private readonly diariesService: DiariesService) {}

  @Get()
  @diariesSwagger.getDiaries()
  async getDiaries(
    @GetUser('id') userId: string,
      @Query('page') page?: string,
      @Query('limit') limit?: string,
  ): Promise<Diary[]> {
    const pageNumber = page ? parseInt(page, 10) : 1;
    const limitNumber = limit ? parseInt(limit, 10) : 20;
    return this.diariesService.getDiaries(userId, pageNumber, limitNumber);
  }

  @Get('user')
  @diariesSwagger.getDiary()
  async getDiary(@GetUser() user: User): Promise<Diary[]> {
    return this.diariesService.getDiaryByUserId(user.id);
  }

  @Get('month')
  @diariesSwagger.getDiaryByDate()
  async getDiaryByDate(
    @GetUser() user: User,
      @Query('year') year: string,
      @Query('month') month: string,
  ): Promise<{ date: Date, emotionData: EmotionData[] }[]> {
    const yearNumber = parseInt(year);
    const monthNumber = parseInt(month);
    return this.diariesService.getDiaryByMonth(user.id, yearNumber, monthNumber);
  }

  @Get('date')// 해당 날짜의 상세 정보 싹다 출력
  async getDiaryByDateMonth(
    @GetUser() user: User,
      @Query('year') year: string,
      @Query('month') month: string,
      @Query('date') date: string,
  ): Promise<Diary> {
    const yearNumber = parseInt(year);
    const monthNumber = parseInt(month);
    const dateNumber = parseInt(date);
    return this.diariesService.getDiaryByDate(user.id, yearNumber, monthNumber, dateNumber);
  }

  @Post()
  @diariesSwagger.createDiary()
  async createDiary(
    @GetUser('id') userId: string,
      @Body() createDiaryDto: CreateDiaryDto,
  ): Promise<Diary> {
    return this.diariesService.createDiary(userId, createDiaryDto);
  }

  @Patch(':id')
  @diariesSwagger.updateDiary()
  async updateDiary(
    @GetUser('id') userId: string,
      @Param('id') id: number,
      @Body('todayDiary') todayDiary: string,
  ): Promise<UpdateResult> {
    return this.diariesService.updateDiary(id, userId, todayDiary);
  }

  @Delete(':id')
  @diariesSwagger.deleteDiary()
  async deleteDiary(
    @GetUser('id') userId: string,
      @Param('id') id: number,
  ): Promise<void> {
    await this.diariesService.deleteDiary(id, userId);
  }
}

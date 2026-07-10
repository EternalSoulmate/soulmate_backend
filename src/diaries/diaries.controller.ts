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
import { UpdateDiaryReqDto } from './dto/updateDiary.dto';
import { GetDiariesQueryDto, GetDiaryByMonthQueryDto, GetDiaryByDateQueryDto } from './dto/getDiariesQuery.dto';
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
      @Query() query: GetDiariesQueryDto,
  ): Promise<Diary[]> {
    return this.diariesService.getDiaries(userId, query.page ?? 1, query.limit ?? 20);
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
      @Query() query: GetDiaryByMonthQueryDto,
  ): Promise<{ date: Date, emotionData: EmotionData[] }[]> {
    return this.diariesService.getDiaryByMonth(user.id, query.year, query.month);
  }

  @Get('date') // 해당 날짜의 상세 정보 싹다 출력
  @diariesSwagger.getDiaryByDateDetail()
  async getDiaryByDateMonth(
    @GetUser() user: User,
      @Query() query: GetDiaryByDateQueryDto,
  ): Promise<Diary> {
    return this.diariesService.getDiaryByDate(user.id, query.year, query.month, query.date);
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
      @Body() updateDiaryDto: UpdateDiaryReqDto,
  ): Promise<UpdateResult> {
    return this.diariesService.updateDiary(id, userId, updateDiaryDto.todayDiary);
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

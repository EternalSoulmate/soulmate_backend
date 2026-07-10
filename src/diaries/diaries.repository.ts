import { Between, Repository, UpdateResult } from 'typeorm';
import { Diary, EmotionData } from 'src/common/databases/postgre/entity/diary.entity';
import { CreateDiaryDto } from './dto/createDiary.dto';
import { getDateDto } from './dto/getDiaryByDate.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Injectable } from '@nestjs/common';

@Injectable() // 💡 [추가] Injectable 데코레이터
export class DiariesRepository {
  constructor(
    @InjectRepository(Diary)
    private readonly diariesRepository: Repository<Diary>,
  ) {}

  async findDiaries(userId: string, page: number, limit: number): Promise<Diary[]> {
    const diaries = await this.diariesRepository.find({
      where: { user: { id: userId } },
      order: { date: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return diaries;
  }

  async findDiariesByDate(
    userId: string,
    year: number,
    month: number,
    date: number,
  ): Promise<Diary | null> {

    // UTC 기준 날짜 계산 (타임존 문제 해결)
    const startOfDay = new Date(Date.UTC(year, month - 1, date, 0, 0, 0, 0));
    const endOfDay = new Date(Date.UTC(year, month - 1, date, 23, 59, 59, 999));

    const diary = await this.diariesRepository.findOne({
      where: {
        user: { id: userId },
        date: Between(startOfDay, endOfDay),
      },
    });
    return diary;
  }

  async findDiariesByMonth(userId: string, year: number, month: number): Promise<{ date: Date, emotionData: EmotionData[] }[]> {

    // UTC 기준 날짜 계산
    const startOfMonth = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const diaries = await this.diariesRepository.find({
      select: {
        date: true,
        emotionData: true,
      },
      where: {
        user: { id: userId },
        date: Between(startOfMonth, endOfMonth),
      },
      order: { date: 'ASC' },
    });

    return diaries;
  }

  async findDiaryByUserId(userId: string): Promise<Diary[]> {
    const diary = await this.diariesRepository.find({
      where: { user: { id: userId } },
    });
    return diary;
  }

  async findDiaryById(id: number): Promise<Diary | null> {
    const diary = await this.diariesRepository.findOne({
      where: { id },
    });
    return diary;
  }

  async findTodaysDiary(userId: string): Promise<Diary | null> {
    const today = new Date();

    // UTC 기준 오늘 날짜 계산
    const startOfDay = new Date(Date.UTC(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      0, 0, 0, 0,
    ));
    const endOfDay = new Date(Date.UTC(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      23, 59, 59, 999,
    ));

    const diary = await this.diariesRepository.findOne({
      where: {
        user: { id: userId },
        date: Between(startOfDay, endOfDay),
      },
      relations: { user: true },
    });
    return diary;
  }

  async createDiary(
    userId: string,
    createDiaryDto: CreateDiaryDto,
  ): Promise<Diary> {
    const diary = this.diariesRepository.create({
      ...createDiaryDto,
      user: { id: userId },
    });
    return this.diariesRepository.save(diary);
  }

  async updateDiary(
    id: number,
    todayDiary: string,
  ): Promise<UpdateResult> {
    const diary = this.diariesRepository.update(id, {
      todayDiary: todayDiary,
    });
    return diary;
  }

  async updateDiaryContent(
    id: number,
    updateDiaryDto: CreateDiaryDto,
  ): Promise<UpdateResult> {
    return this.diariesRepository.update(id, updateDiaryDto);
  }

  async deleteDiary(id: number): Promise<number> {
    const diary = await this.diariesRepository.delete(id);
    return diary.affected ?? 0;
  }
}
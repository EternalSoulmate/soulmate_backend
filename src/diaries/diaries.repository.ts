import { Between, Repository, UpdateResult } from "typeorm";
import { Diary, EmotionData } from "src/common/databases/postgre/entity/diary.entity";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { getDateDto } from "./dto/getDiaryByDate.dto";
import { InjectRepository } from "@nestjs/typeorm";
import { Injectable } from "@nestjs/common";

@Injectable() // 💡 [추가] Injectable 데코레이터
export class DiariesRepository {
  constructor(
    @InjectRepository(Diary)
    private readonly diariesRepository: Repository<Diary>
  ) {}

  async findDiaries(): Promise<Diary[]> {
    const diaries = await this.diariesRepository.find();
    return diaries;
  }

  async findDiariesByDate(
    userId: string,
    year: number,
    month: number,
    date: number
  ): Promise<Diary> {

    // 1. 조회할 날짜의 시작 (e.g., 11일 00:00:00 KST)
    const startOfDay = new Date(year, month - 1, date);
    // 2. 조회할 날짜의 끝 (e.g., 11일 23:59:59 KST)
    const endOfDay = new Date(year, month - 1, date, 23, 59, 59, 999);

    const diary = await this.diariesRepository.findOne({
      where: { 
        user: { id: userId }, 
        // 3. 'Between startOfDay AND endOfDay' 쿼리로 변경
        date: Between(startOfDay, endOfDay)
      },
    });
    return diary;
  }

  async findDiariesByMonth(userId: string, year: number, month: number): Promise<{date: Date, emotionData: EmotionData[]}[]> {
    
    // 1. 이달의 시작 (e.g., 11월 1일 00:00:00)
    const startOfMonth = new Date(year, month - 1, 1);
    // 2. 이달의 마지막 (e.g., 11월 30일 23:59:59)
    const endOfMonth = new Date(year, month, 0, 23, 59, 59, 999); // 0일은 '이전 달의 마지막 날'

    const diaries = await this.diariesRepository.find({
      select: { // 필요한 데이터만 조회하도록 최적화
        date: true,
        emotionData: true
      },
      where: { 
        user: { id: userId }, 
        date: Between(startOfMonth, endOfMonth)
      },
      order: { date: "ASC" },
    });
    
    return diaries;
  }

  async findDiaryByUserId(userId: string): Promise<Diary[]> {
    const diary = await this.diariesRepository.find({
      where: { user: { id: userId } },
    });
    return diary;
  }

  async findDiaryById(id: number): Promise<Diary> {
    const diary = await this.diariesRepository.findOne({
      where: { id },
    });
    return diary;
  }

  async findTodaysDiary(userId: string): Promise<Diary> {
    const today = new Date(); // KST 기준 현재 시간
    
    // 1. 오늘 날짜의 시작 (e.g., 11일 00:00:00 KST)
    const startOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );
    // 2. 오늘 날짜의 끝 (e.g., 11일 23:59:59 KST)
    const endOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      23, 59, 59, 999
    );

    const diary = await this.diariesRepository.findOne({
      where: {
        user: { id: userId },
        // 3. 'Between startOfDay AND endOfDay' 쿼리로 변경
        date: Between(startOfDay, endOfDay)
      },
      relations: { user: true },
    });
    return diary;
  }

  async createDiary(
    userId: string,
    createDiaryDto: CreateDiaryDto
  ): Promise<Diary> {
    const diary = this.diariesRepository.create({
      ...createDiaryDto,
      user: { id: userId },
    });
    return this.diariesRepository.save(diary);
  }

  async updateDiary(
    id: number,
    todayDiary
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
    const affected = diary.affected;
    return affected;
  }
}
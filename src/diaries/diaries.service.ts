import { Injectable } from "@nestjs/common";
import { DiariesRepository } from "./diaries.repository";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { DiariesException } from "./diaries.exception";
import { Diary, EmotionData } from "src/common/databases/postgre/entity/diary.entity";
import { UpdateResult } from "typeorm";
import { GetDiaryByDateRequestDto } from "./dto/getDiaryByDate.dto";
import { stringStartEndDateValidation } from "./diaries.validation";
import { Logger } from "@nestjs/common";

@Injectable()
export class DiariesService {
  constructor(private readonly diariesRepository: DiariesRepository) {}
  private readonly logger = new Logger(DiariesService.name);

  async getDiaries(): Promise<Diary[]> {
    const diaries = await this.diariesRepository.findDiaries();

    if (!diaries) {
      throw DiariesException.DiaryNotFound();
    }
    return diaries;
  }

  async getDiaryByUserId(userId: string): Promise<Diary[]> {
    const diary = await this.diariesRepository.findDiaryByUserId(userId);

    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }

    return diary;
  }

  async getDiaryByDate(
    userId: string,
    year: number,
    month: number,
    date: number
  ): Promise<Diary> {
    const diary = await this.diariesRepository.findDiariesByDate(
      userId,
      year,
      month,
      date
    );

    if (!diary) {
      // 💡 [수정] 404 오류 시 로그 추가
      this.logger.warn(`일기를 찾을 수 없습니다 (404): User ${userId}, Date ${year}-${month}-${date}`);
      throw DiariesException.DiaryNotFound();
    }

    return diary;
  }

  async getDiaryByMonth(userId: string, year: number, month: number): Promise<{date: Date, emotionData: EmotionData[]}[]> {
    const diaries = await this.diariesRepository.findDiariesByMonth(userId, year, month);
    return diaries;
  }

  async createDiary(userId: string, createDiaryDto: CreateDiaryDto) {
    // 💡 [수정] findTodaysDiary가 KST 기준으로 오늘 날짜의 일기를 정확히 찾아옵니다.
    const findTodaysDiary = await this.diariesRepository.findTodaysDiary(
      userId
    );
    
    if (findTodaysDiary) {
      // 기존 일기가 있으면 업데이트
      const updatedDiary = await this.diariesRepository.updateDiaryContent(
        findTodaysDiary.id,
        createDiaryDto,
      );
      
      this.logger.debug(`[DiariesService] 기존 일기 업데이트 완료: ${findTodaysDiary.id}`);
      // 💡 [수정] createDiaryDto.date가 이미 Date 객체이므로 new Date()로 감쌀 필요 없음
      return { ...findTodaysDiary, ...createDiaryDto, id: findTodaysDiary.id } 
    }

    const diary = await this.diariesRepository.createDiary(
      userId,
      createDiaryDto
    );

    if (!diary) {
      throw DiariesException.DiaryNotCreated();
    }

    this.logger.debug(`[DiariesService] 새로운 일기 생성 완료: ${diary.id}`);
    return diary;
  }

  async updateDiary(
    id: number,
    todayDiary: string
  ): Promise<UpdateResult> {
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }
    const updatedDiary = await this.diariesRepository.updateDiary(
      id,
      todayDiary
    );

    if (!updatedDiary.affected) {
      throw DiariesException.DiaryNotUpdated();
    }

    return updatedDiary;
  }

  async deleteDiary(id: number): Promise<void> {
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }

    const deletedDiary = await this.diariesRepository.deleteDiary(id);

    if (!deletedDiary) {
      throw DiariesException.DiaryNotDeleted();
    }
  }
}
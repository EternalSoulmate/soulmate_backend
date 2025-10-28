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
    //const dateDto = await stringStartEndDateValidation(year, month, date);
    const diary = await this.diariesRepository.findDiariesByDate(
      userId,
      year,
      month,
      date
    );

    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }

    return diary;
  }

  async getDiaryByMonth(userId: string, year: number, month: number): Promise<{date: Date, emotionData: EmotionData[]}[]> {
    const diaries = await this.diariesRepository.findDiariesByMonth(userId, year, month);
    return diaries;
  }

  async createDiary(userId: string, createDiaryDto: CreateDiaryDto) {
    const findTodaysDiary = await this.diariesRepository.findTodaysDiary(
      userId
    );
    if (findTodaysDiary) {
      // 기존 일기가 있으면 업데이트
      const updatedDiary = await this.diariesRepository.updateDiaryContent(
        findTodaysDiary.id,
        createDiaryDto,
      );
      // 업데이트된 일기 정보를 반환 (필요에 따라 Diary 객체로 변환)
      // 여기서는 업데이트 결과를 반환하지만, 실제 필요한 데이터 구조에 맞게 조정 가능
      // 예: return { ...findTodaysDiary, ...createDiaryDto }; 또는 DB에서 다시 조회
      this.logger.debug(`[DiariesService] 기존 일기 업데이트 완료: ${findTodaysDiary.id}`);
      return { ...findTodaysDiary, ...createDiaryDto, date: new Date(createDiaryDto.date), id: findTodaysDiary.id } 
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

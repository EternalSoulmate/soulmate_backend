import { Injectable } from '@nestjs/common';
import { DiariesRepository } from './diaries.repository';
import { CreateDiaryDto } from './dto/createDiary.dto';
import { DiaryNotFoundException, InvalidDateException, DiaryNotCreatedException, DiaryNotUpdatedException, DiaryNotDeletedException } from './diaries.exception';
import { Diary, EmotionData } from 'src/common/databases/postgre/entity/diary.entity';
import { UpdateResult } from 'typeorm';
import { BaseService } from '../common/base/base.service';

interface CreateDiaryInput {
  userId: string;
  todayDiary: string;
  date: Date;
  advice: string;
  emotionData: EmotionData[];
  isScrap?: boolean;
  isPublic?: boolean;
  image?: string;
  singURL?: string;
  beforeId?: number;
}

interface UpdateDiaryInput {
  todayDiary?: string;
}

@Injectable()
export class DiariesService extends BaseService<Diary> {
  constructor(private readonly diariesRepository: DiariesRepository) {
    super(DiariesService.name);
  }

  async findById(id: number): Promise<Diary | null> {
    return this.diariesRepository.findDiaryById(id);
  }

  async findAll(): Promise<Diary[]> {
    this.logWarn('findAll() is not supported for DiariesService; diaries are always scoped to a user');
    return [];
  }

  async create(data: CreateDiaryInput): Promise<Diary> {
    return this.createDiary(data.userId, data);
  }

  async update(id: number, data: UpdateDiaryInput): Promise<Diary> {
    const existing = await this.findById(id);
    if (!existing) {
      throw new DiaryNotFoundException();
    }
    if (data.todayDiary) {
      await this.updateDiary(id, existing.userId, data.todayDiary);
    }
    const diary = await this.findById(id);
    if (!diary) {
      throw new DiaryNotFoundException();
    }
    return diary;
  }

  async delete(id: number): Promise<void> {
    const existing = await this.findById(id);
    if (!existing) {
      throw new DiaryNotFoundException();
    }
    await this.deleteDiary(id, existing.userId);
  }

  async getDiaries(userId: string, page: number = 1, limit: number = 20): Promise<Diary[]> {
    this.logDebug(`Fetching diaries for user: ${userId}, page: ${page}, limit: ${limit}`);
    const diaries = await this.diariesRepository.findDiaries(userId, page, limit);
    this.logDebug(`Found ${diaries.length} diaries`);
    return diaries;
  }

  async getDiaryByUserId(userId: string): Promise<Diary[]> {
    this.logDebug(`Fetching diaries for user: ${userId}`);

    // Validate userId format
    if (!userId || typeof userId !== 'string') {
      this.logWarn(`Invalid userId provided: ${userId}`);
      throw new DiaryNotFoundException();
    }

    // findDiaryByUserId는 이미 user.id = userId 조건으로 조회하므로 결과는 항상 해당 사용자 소유
    const diary = await this.diariesRepository.findDiaryByUserId(userId);

    this.logDebug(`Found ${diary.length} diaries for user: ${userId}`);
    return diary;
  }

  async getDiaryByDate(
    userId: string,
    year: number,
    month: number,
    date: number,
  ): Promise<Diary> {
    this.logDebug(`Fetching diary for user: ${userId}, date: ${year}-${month}-${date}`);
    
    // Validate date parameters (NaN 비교는 항상 false이므로 명시적으로 걸러야 한다 —
    // 그렇지 않으면 year=abc 같은 값이 파싱 후 NaN이 되어 검증을 그냥 통과해버린다)
    if (
      !Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(date) ||
      year < 2000 || year > 2100 || month < 1 || month > 12 || date < 1 || date > 31
    ) {
      this.logWarn(`Invalid date parameters: ${year}-${month}-${date}`);
      throw new InvalidDateException();
    }
    
    // findDiariesByDate는 이미 user.id = userId 조건으로 조회하므로 결과는 항상 해당 사용자 소유
    const diary = await this.diariesRepository.findDiariesByDate(
      userId,
      year,
      month,
      date,
    );

    if (!diary) {
      this.logWarn(`Diary not found for user: ${userId}, date: ${year}-${month}-${date}`);
      throw new DiaryNotFoundException();
    }

    return diary;
  }

  async getDiaryByMonth(userId: string, year: number, month: number): Promise<{ date: Date, emotionData: EmotionData[] }[]> {
    this.logDebug(`Fetching diaries for user: ${userId}, month: ${year}-${month}`);

    if (!Number.isInteger(year) || !Number.isInteger(month) || year < 2000 || year > 2100 || month < 1 || month > 12) {
      this.logWarn(`Invalid month parameters: ${year}-${month}`);
      throw new InvalidDateException();
    }

    const diaries = await this.diariesRepository.findDiariesByMonth(userId, year, month);
    this.logDebug(`Found ${diaries.length} diaries for month: ${year}-${month}`);
    return diaries;
  }

  async createDiary(userId: string, createDiaryDto: CreateDiaryDto) {
    this.logDebug(`Creating/updating diary for user: ${userId}`);
    
    // Validate input
    if (!userId || !createDiaryDto) {
      this.logError('Missing required parameters for diary creation');
      throw new DiaryNotCreatedException();
    }
    
    // Sanitize free-text fields to prevent XSS. image/singURL은 @IsUrl()로
    // DTO 단계에서 이미 URL 형식만 통과하도록 검증되므로 HTML 이스케이프 대상에서 제외한다
    // (이스케이프하면 유효한 URL이 깨진다).
    if (createDiaryDto.todayDiary) {
      createDiaryDto.todayDiary = this.sanitizeHtml(createDiaryDto.todayDiary);
    }
    if (createDiaryDto.advice) {
      createDiaryDto.advice = this.sanitizeHtml(createDiaryDto.advice);
    }

    const findTodaysDiary = await this.diariesRepository.findTodaysDiary(userId);

    if (findTodaysDiary) {
      this.logDebug(`Updating existing diary: ${findTodaysDiary.id}`);
      // findTodaysDiary는 서버가 계산한 "오늘" 범위로 찾은 행인데, 여기서
      // createDiaryDto를 그대로 update()에 넘기면 그 안의 date 필드가 이 행의
      // date 컬럼을 덮어쓴다. 클라이언트가 실제로는 오늘이 아닌 date를 보내면
      // (시계 오차, 타임존 버그, 조작된 요청 등) 방금 찾은 "오늘의 일기" 행이
      // 다른 날짜로 옮겨져버리고, 같은 날 재요청이 왔을 때 더는 이 행을 찾지
      // 못해 중복 행이 생기는 버그가 있었다. date는 서버가 찾은 값으로 고정한다.
      const updateContent = { ...createDiaryDto, date: findTodaysDiary.date };
      await this.diariesRepository.updateDiaryContent(
        findTodaysDiary.id,
        updateContent,
      );
      this.logDebug(`Diary updated successfully: ${findTodaysDiary.id}`);
      return { ...findTodaysDiary, ...updateContent, id: findTodaysDiary.id };
    }

    this.logDebug('Creating new diary');
    try {
      const diary = await this.diariesRepository.createDiary(userId, createDiaryDto);

      if (!diary) {
        this.logError('Failed to create diary');
        throw new DiaryNotCreatedException();
      }

      this.logDebug(`New diary created successfully: ${diary.id}`);
      return diary;
    } catch (error) {
      // 동시 요청으로 다른 트랜잭션이 먼저 오늘의 일기를 만든 경우, unique 제약 위반을 업데이트로 전환한다.
      if (this.isUniqueViolation(error)) {
        this.logWarn(`Concurrent diary creation detected for user: ${userId}, falling back to update`);
        const existing = await this.diariesRepository.findTodaysDiary(userId);
        if (existing) {
          // 위 분기와 동일한 이유로 date는 클라이언트 값이 아니라 서버가 찾은
          // existing.date로 고정한다.
          const updateContent = { ...createDiaryDto, date: existing.date };
          await this.diariesRepository.updateDiaryContent(existing.id, updateContent);
          return { ...existing, ...updateContent, id: existing.id };
        }
      }
      throw error;
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === '23505'
    );
  }

  private sanitizeHtml(input: string): string {
    // Basic HTML sanitization to prevent XSS attacks
    // In production, use a library like DOMPurify
    return input
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')
      .replace(/\//g, '&#x2F;');
  }

  async updateDiary(
    id: number,
    userId: string,
    todayDiary: string,
  ): Promise<UpdateResult> {
    this.logDebug(`Updating diary: ${id}`);
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary || diary.userId !== userId) {
      this.logWarn(`Diary not found or not owned by user for update: ${id}`);
      throw new DiaryNotFoundException();
    }

    const sanitizedTodayDiary = this.sanitizeHtml(todayDiary);
    const updatedDiary = await this.diariesRepository.updateDiary(id, sanitizedTodayDiary);

    if (!updatedDiary.affected) {
      this.logError(`Failed to update diary: ${id}`);
      throw new DiaryNotUpdatedException();
    }

    this.logDebug(`Diary updated successfully: ${id}`);
    return updatedDiary;
  }

  async deleteDiary(id: number, userId: string): Promise<void> {
    this.logDebug(`Deleting diary: ${id}`);
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary || diary.userId !== userId) {
      this.logWarn(`Diary not found or not owned by user for deletion: ${id}`);
      throw new DiaryNotFoundException();
    }

    const deletedDiary = await this.diariesRepository.deleteDiary(id);

    if (!deletedDiary) {
      this.logError(`Failed to delete diary: ${id}`);
      throw new DiaryNotDeletedException();
    }

    this.logDebug(`Diary deleted successfully: ${id}`);
  }
}
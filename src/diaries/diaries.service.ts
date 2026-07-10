import { Injectable } from '@nestjs/common';
import { DiariesRepository } from './diaries.repository';
import { CreateDiaryDto } from './dto/createDiary.dto';
import { DiariesException } from './diaries.exception';
import { Diary, EmotionData } from 'src/common/databases/postgre/entity/diary.entity';
import { UpdateResult } from 'typeorm';
import { GetDiaryByDateRequestDto } from './dto/getDiaryByDate.dto';
import { stringStartEndDateValidation } from './diaries.validation';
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
      throw DiariesException.DiaryNotFound();
    }
    if (data.todayDiary) {
      await this.updateDiary(id, existing.userId, data.todayDiary);
    }
    const diary = await this.findById(id);
    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }
    return diary;
  }

  async delete(id: number): Promise<void> {
    const existing = await this.findById(id);
    if (!existing) {
      throw DiariesException.DiaryNotFound();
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
      throw DiariesException.DiaryNotFound();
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
    
    // Validate date parameters
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || date < 1 || date > 31) {
      this.logWarn(`Invalid date parameters: ${year}-${month}-${date}`);
      throw DiariesException.DiaryNotFound();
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
      throw DiariesException.DiaryNotFound();
    }

    return diary;
  }

  async getDiaryByMonth(userId: string, year: number, month: number): Promise<{ date: Date, emotionData: EmotionData[] }[]> {
    this.logDebug(`Fetching diaries for user: ${userId}, month: ${year}-${month}`);
    const diaries = await this.diariesRepository.findDiariesByMonth(userId, year, month);
    this.logDebug(`Found ${diaries.length} diaries for month: ${year}-${month}`);
    return diaries;
  }

  async createDiary(userId: string, createDiaryDto: CreateDiaryDto) {
    this.logDebug(`Creating/updating diary for user: ${userId}`);
    
    // Validate input
    if (!userId || !createDiaryDto) {
      this.logError('Missing required parameters for diary creation');
      throw DiariesException.DiaryNotCreated();
    }
    
    // Sanitize diary content to prevent XSS
    if (createDiaryDto.todayDiary) {
      createDiaryDto.todayDiary = this.sanitizeHtml(createDiaryDto.todayDiary);
    }
    
    const findTodaysDiary = await this.diariesRepository.findTodaysDiary(userId);

    if (findTodaysDiary) {
      this.logDebug(`Updating existing diary: ${findTodaysDiary.id}`);
      const updatedDiary = await this.diariesRepository.updateDiaryContent(
        findTodaysDiary.id,
        createDiaryDto,
      );
      this.logDebug(`Diary updated successfully: ${findTodaysDiary.id}`);
      return { ...findTodaysDiary, ...createDiaryDto, id: findTodaysDiary.id };
    }

    this.logDebug('Creating new diary');
    try {
      const diary = await this.diariesRepository.createDiary(userId, createDiaryDto);

      if (!diary) {
        this.logError('Failed to create diary');
        throw DiariesException.DiaryNotCreated();
      }

      this.logDebug(`New diary created successfully: ${diary.id}`);
      return diary;
    } catch (error) {
      // 동시 요청으로 다른 트랜잭션이 먼저 오늘의 일기를 만든 경우, unique 제약 위반을 업데이트로 전환한다.
      if (this.isUniqueViolation(error)) {
        this.logWarn(`Concurrent diary creation detected for user: ${userId}, falling back to update`);
        const existing = await this.diariesRepository.findTodaysDiary(userId);
        if (existing) {
          await this.diariesRepository.updateDiaryContent(existing.id, createDiaryDto);
          return { ...existing, ...createDiaryDto, id: existing.id };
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
      throw DiariesException.DiaryNotFound();
    }

    const updatedDiary = await this.diariesRepository.updateDiary(id, todayDiary);

    if (!updatedDiary.affected) {
      this.logError(`Failed to update diary: ${id}`);
      throw DiariesException.DiaryNotUpdated();
    }

    this.logDebug(`Diary updated successfully: ${id}`);
    return updatedDiary;
  }

  async deleteDiary(id: number, userId: string): Promise<void> {
    this.logDebug(`Deleting diary: ${id}`);
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary || diary.userId !== userId) {
      this.logWarn(`Diary not found or not owned by user for deletion: ${id}`);
      throw DiariesException.DiaryNotFound();
    }

    const deletedDiary = await this.diariesRepository.deleteDiary(id);

    if (!deletedDiary) {
      this.logError(`Failed to delete diary: ${id}`);
      throw DiariesException.DiaryNotDeleted();
    }

    this.logDebug(`Diary deleted successfully: ${id}`);
  }
}
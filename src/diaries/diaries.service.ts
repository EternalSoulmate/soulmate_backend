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
    return await this.diariesRepository.findDiaryById(id);
  }

  async findAll(): Promise<Diary[]> {
    return await this.getDiaries();
  }

  async create(data: CreateDiaryInput): Promise<Diary> {
    return await this.createDiary(data.userId, data);
  }

  async update(id: number, data: UpdateDiaryInput): Promise<Diary> {
    if (data.todayDiary) {
      const result = await this.updateDiary(id, data.todayDiary);
      return await this.findById(id);
    }
    return await this.findById(id);
  }

  async delete(id: number): Promise<void> {
    await this.deleteDiary(id);
  }

  async getDiaries(): Promise<Diary[]> {
    this.logDebug('Fetching all diaries');
    const diaries = await this.diariesRepository.findDiaries();

    if (!diaries) {
      this.logWarn('No diaries found');
      throw DiariesException.DiaryNotFound();
    }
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
    
    const diary = await this.diariesRepository.findDiaryByUserId(userId);

    if (!diary) {
      this.logWarn(`No diaries found for user: ${userId}`);
      throw DiariesException.DiaryNotFound();
    }

    // 소유권 검증: 모든 일기가 해당 사용자의 것인지 확인
    for (const d of diary) {
      if (d.user?.id !== userId) {
        this.logWarn(`Unauthorized access attempt: User ${userId} tried to access diary ${d.id} belonging to user ${d.user?.id}`);
        throw DiariesException.DiaryNotFound();
      }
    }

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

    // 소유권 검증
    if (diary.user?.id !== userId) {
      this.logWarn(`Unauthorized access attempt: User ${userId} tried to access diary ${diary.id} belonging to user ${diary.user?.id}`);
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
    const diary = await this.diariesRepository.createDiary(userId, createDiaryDto);

    if (!diary) {
      this.logError('Failed to create diary');
      throw DiariesException.DiaryNotCreated();
    }

    this.logDebug(`New diary created successfully: ${diary.id}`);
    return diary;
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
    todayDiary: string,
  ): Promise<UpdateResult> {
    this.logDebug(`Updating diary: ${id}`);
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary) {
      this.logWarn(`Diary not found for update: ${id}`);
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

  async deleteDiary(id: number): Promise<void> {
    this.logDebug(`Deleting diary: ${id}`);
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary) {
      this.logWarn(`Diary not found for deletion: ${id}`);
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
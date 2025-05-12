import { Injectable } from "@nestjs/common";
import { DiariesRepository } from "./diaries.repository";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { UpdateDiaryDto } from "./dto/updateDiary.dto";
import { DiariesException } from "./diaries.exception";
import { Diary } from "src/common/databases/postgre/entity/diary.entity";
import { UpdateResult } from "typeorm";
import { GetDiaryByDateRequestDto } from "./dto/getDiaryByDate.dto";
import { stringStartEndDateValidation } from "./diaries.validation";

@Injectable()
export class DiariesService {
  constructor(private readonly diariesRepository: DiariesRepository) {}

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
    getDiaryByDate: GetDiaryByDateRequestDto
  ): Promise<Diary[]> {
    const dateDto = await stringStartEndDateValidation(getDiaryByDate);
    const diaries = await this.diariesRepository.findDiariesByDate(
      userId,
      dateDto
    );

    if (!diaries) {
      throw DiariesException.DiaryNotFound();
    }

    return diaries;
  }

  //async getDiaryByDateWeek() {
  //  const diaries = await this.diariesRepository.findDiariesByDateWeek();
  //}

  //async getDiaryByDateMonth() {
  //  const diaries = await this.diariesRepository.findDiariesByDateMonth();
  //}

  //async getDiaryByDateYear() {
  //  const diaries = await this.diariesRepository.findDiariesByDateYear();
  //}

  async createDiary(userId: string, createDiaryDto: CreateDiaryDto) {
    const findTodaysDiary = await this.diariesRepository.findTodaysDiary(
      userId
    );

    if (findTodaysDiary) {
      throw DiariesException.DiaryAlreadyExistsSameDate();
    }

    const diary = await this.diariesRepository.createDiary(
      userId,
      createDiaryDto
    );

    if (!diary) {
      throw DiariesException.DiaryNotCreated();
    }

    return diary;
  }

  async updateDiary(
    id: number,
    updateDiaryDto: UpdateDiaryDto
  ): Promise<UpdateResult> {
    const diary = await this.diariesRepository.findDiaryById(id);

    if (!diary) {
      throw DiariesException.DiaryNotFound();
    }
    console.log(updateDiaryDto);
    const updatedDiary = await this.diariesRepository.updateDiary(
      id,
      updateDiaryDto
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

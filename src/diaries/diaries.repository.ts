import { Between, Repository, UpdateResult } from "typeorm";
import { Diary, EmotionData } from "src/common/databases/postgre/entity/diary.entity";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { getDateDto } from "./dto/getDiaryByDate.dto";
import { InjectRepository } from "@nestjs/typeorm";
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

    const diary = await this.diariesRepository.findOne({
      where: { user: { id: userId }, date: new Date(year, month-1, date) },
    });
    return diary;
  }
  async findDiariesByMonth(userId: string, year: number, month: number): Promise<{date: Date, emotionData: EmotionData[]}[]> {
    const diaries = await this.diariesRepository.find({
      where: { user: { id: userId }, date: Between(new Date(year, month-1, 1), new Date(year, month, 0)) },
      order: { date: "ASC" },
    });
    console.log(diaries);
    return diaries.map(diary => ({
      date: diary.date,
      emotionData: diary.emotionData,
    }));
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
  // 동시에 만들어지는 문제 발견
  async findTodaysDiary(userId: string): Promise<Diary> {
    const today = new Date();
    const startOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );
    const endOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1
    );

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

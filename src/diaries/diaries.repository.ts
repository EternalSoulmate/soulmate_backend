import { Between, Repository, UpdateResult } from "typeorm";
import { Diary } from "src/common/databases/postgre/entity/diary.entity";
import { CreateDiaryDto } from "./dto/createDiary.dto";
import { UpdateDiaryDto } from "./dto/updateDiary.dto";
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
    { startDate, endDate }: getDateDto
  ): Promise<Diary[]> {
    const diaries = await this.diariesRepository.find({
      relations: { user: true },
      where: { user: { id: userId }, createdAt: Between(startDate, endDate) },
      order: { createdAt: "DESC" },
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
        createdAt: Between(startOfDay, endOfDay),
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
      emotion: { id: createDiaryDto.emotionId },
    });
    return this.diariesRepository.save(diary);
  }

  async updateDiary(
    id: number,
    updateDiaryDto: UpdateDiaryDto
  ): Promise<UpdateResult> {
    console.log(updateDiaryDto);
    const diary = this.diariesRepository.update(id, {
      ...updateDiaryDto,
      emotion: { id: updateDiaryDto.emotionId },
    });
    return diary;
  }

  async deleteDiary(id: number): Promise<number> {
    const diary = await this.diariesRepository.delete(id);
    const affected = diary.affected;
    return affected;
  }
}

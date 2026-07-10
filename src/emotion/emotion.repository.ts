import { Injectable } from '@nestjs/common';
import { Repository, UpdateResult, DeleteResult } from 'typeorm';
import { Emotion } from 'src/common/databases/postgre/entity/emotion.entity';
import { CreateEmotionDto } from './dto/create.dto';
import { UpdateEmotionDto } from './dto/update.dto';
import { InjectRepository } from '@nestjs/typeorm';

@Injectable()
export class EmotionRepository {
  constructor(
    @InjectRepository(Emotion)
    private readonly emotionRepository: Repository<Emotion>,
  ) {}

  async findAll(): Promise<Emotion[]> {
    return this.emotionRepository.find();
  }

  async createEmotion(createEmotionDto: CreateEmotionDto): Promise<Emotion> {
    return this.emotionRepository.save(createEmotionDto);
  }

  async updateEmotion(emotionId: number, updateEmotionDto: UpdateEmotionDto): Promise<UpdateResult> {
    return this.emotionRepository.update(emotionId, {
      ...updateEmotionDto,
    });
  }

  async deleteEmotion(emotionId: number): Promise<DeleteResult> {
    return this.emotionRepository.delete(emotionId);
  }
}
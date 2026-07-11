import { Injectable, NotFoundException } from '@nestjs/common';
import { EmotionRepository } from './emotion.repository';
import { Emotion } from 'src/common/databases/postgre/entity/emotion.entity';
import { CreateEmotionDto } from './dto/create.dto';
import { UpdateEmotionDto } from './dto/update.dto';

@Injectable()
export class EmotionService {
  constructor(private readonly emotionRepository: EmotionRepository) {}

  async getEmotions(): Promise<Emotion[]> {
    const emotions = await this.emotionRepository.findAll();
    return emotions;
  }

  async createEmotion(createEmotionDto: CreateEmotionDto): Promise<Emotion> {
    const emotion = await this.emotionRepository.createEmotion(createEmotionDto);
    return emotion;
  }

  async updateEmotion(emotionId: number, updateEmotionDto: UpdateEmotionDto): Promise<number> {
    const result = await this.emotionRepository.updateEmotion(emotionId, updateEmotionDto);
    const affected = result.affected ?? 0;
    // affected===0을 그냥 숫자로 반환하면 클라이언트가 "존재하지 않는 id를
    // 수정/삭제 시도"와 "정상 처리"를 구분할 수 없어 diaries와 달리 항상 200으로
    // 응답하고 있었다.
    if (affected === 0) {
      throw new NotFoundException(`Emotion with id ${emotionId} not found`);
    }
    return affected;
  }

  async deleteEmotion(emotionId: number): Promise<void> {
    const result = await this.emotionRepository.deleteEmotion(emotionId);
    if ((result.affected ?? 0) === 0) {
      throw new NotFoundException(`Emotion with id ${emotionId} not found`);
    }
  }
}

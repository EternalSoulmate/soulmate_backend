import { Injectable } from "@nestjs/common";
import { EmotionRepository } from "./emotion.repository";
import { Emotion } from "src/common/databases/postgre/entity/emotion.entity";
import { CreateEmotionDto } from "./dto/create.dto";
import { UpdateEmotionDto } from "./dto/update.dto";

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

    async updateEmotion(updateEmotionDto: UpdateEmotionDto): Promise<number> {
        const result = await this.emotionRepository.updateEmotion(updateEmotionDto);
        return result.affected;
    }

    async deleteEmotion(emotionId: number): Promise<void> {
        await this.emotionRepository.deleteEmotion(emotionId);
    }
}

import { DataSource, Repository } from "typeorm";
import { Emotion } from "src/common/databases/postgre/entity/emotion.entity";
import { CreateEmotionDto } from "./dto/create.dto";
import { UpdateEmotionDto } from "./dto/update.dto";
import { InjectRepository } from "@nestjs/typeorm";
export class EmotionRepository {
    constructor(
        @InjectRepository(Emotion)
        private readonly emotionRepository: Repository<Emotion>
    ) {}
    async findAll() {
        return this.emotionRepository.find();
    }

    async createEmotion(createEmotionDto: CreateEmotionDto) {
        return this.emotionRepository.save(createEmotionDto);
    }

    async updateEmotion(emotionId: number, updateEmotionDto: UpdateEmotionDto) {
        return this.emotionRepository.update(emotionId, {
            ...updateEmotionDto,
        });
    }

    async deleteEmotion(emotionId: number) {
        return this.emotionRepository.delete(emotionId);
    }
}
import { DataSource, Repository } from "typeorm";
import { Emotion } from "src/common/databases/postgre/entity/emotion.entity";
import { CreateEmotionDto } from "./dto/create.dto";
import { UpdateEmotionDto } from "./dto/update.dto";

export class EmotionRepository extends Repository<Emotion> {
    async findAll() {
        return this.find();
    }

    async createEmotion(createEmotionDto: CreateEmotionDto) {
        return this.save(createEmotionDto);
    }

    async updateEmotion(updateEmotionDto: UpdateEmotionDto) {
        return this.update(updateEmotionDto.id, {
            emotionType: updateEmotionDto.emotionType,
            imageUrl: updateEmotionDto.imageUrl,
        });
    }

    async deleteEmotion(emotionId: number) {
        return this.delete(emotionId);
    }
}
import { Controller, Delete, Get, Post, Put, Query, Body } from "@nestjs/common";
import { EmotionService } from "./emotion.service";
import { Emotion } from "src/common/databases/postgre/entity/emotion.entity";
import { CreateEmotionDto } from "./dto/create.dto";
import { UpdateEmotionDto } from "./dto/update.dto";

@Controller("emotion")
export class EmotionController {
    constructor(private readonly emotionService: EmotionService) {}

    @Get()
    async getEmotions() {
        return this.emotionService.getEmotions();
    }

    @Post()
    async createEmotion(@Body() createEmotionDto: CreateEmotionDto) {
        return this.emotionService.createEmotion(createEmotionDto);
    }

    @Put()
    async updateEmotion(@Body() updateEmotionDto: UpdateEmotionDto) {
        return this.emotionService.updateEmotion(updateEmotionDto);
    }

    @Delete()
    async deleteEmotion(@Query() emotionId: number) {
        return this.emotionService.deleteEmotion(emotionId);
    }
}
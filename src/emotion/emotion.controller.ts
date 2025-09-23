import { Controller, Delete, Get, Post, Patch, Query, Body, UseGuards } from "@nestjs/common";
import { EmotionService } from "./emotion.service";
import { CreateEmotionDto } from "./dto/create.dto";
import { UpdateEmotionDto } from "./dto/update.dto";
import { ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "src/auth/common/auth.guard";

@UseGuards(AuthGuard)
@ApiTags("Emotion")
@Controller("emotion")
export class EmotionController {
    constructor(private readonly emotionService: EmotionService) {}

    @Get()// 날짜, 유저 아이디 받아서 그 해당하는 감정 정보 전달, 세부 정보도 저장해두기, 상세보기 하나 필요할듯 싶다
    async getEmotions() {
        return this.emotionService.getEmotions();
    }

    @Post()
    async createEmotion(@Body() createEmotionDto: CreateEmotionDto) {
        return this.emotionService.createEmotion(createEmotionDto);
    }

    @Patch(":id")
    async updateEmotion(@Query() emotionId: number, @Body() updateEmotionDto: UpdateEmotionDto) {
        return this.emotionService.updateEmotion(emotionId, updateEmotionDto);
    }

    @Delete(":id")
    async deleteEmotion(@Query() emotionId: number) {
        return this.emotionService.deleteEmotion(emotionId);
    }
}
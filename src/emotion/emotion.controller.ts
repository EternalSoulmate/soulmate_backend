import { Controller, Delete, Get, Post, Patch, Param, ParseIntPipe, Body, UseGuards } from '@nestjs/common';
import { EmotionService } from './emotion.service';
import { CreateEmotionDto } from './dto/create.dto';
import { UpdateEmotionDto } from './dto/update.dto';
import { ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/common/auth.guard';

@UseGuards(AuthGuard)
@ApiTags('Emotion')
@Controller('emotion')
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

  @Patch(':id')
  async updateEmotion(
  @Param('id', ParseIntPipe) emotionId: number,
    @Body() updateEmotionDto: UpdateEmotionDto,
  ) {
    return this.emotionService.updateEmotion(emotionId, updateEmotionDto);
  }

  @Delete(':id')
  async deleteEmotion(@Param('id', ParseIntPipe) emotionId: number) {
    return this.emotionService.deleteEmotion(emotionId);
  }
}
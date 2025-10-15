import { IsString, IsEnum, IsOptional, IsNumber, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LLMProvider, PromptType } from '../type/llm.types';

export class EmotionDataDto {
  @IsString()
  type: string;

  @IsNumber()
  score: number;
}

export class LLMRequestDto {
  @IsEnum(LLMProvider)
  provider: LLMProvider;

  @IsEnum(PromptType)
  promptType: PromptType;

  @IsString()
  @IsOptional()
  model?: string;

  @IsNumber()
  @IsOptional()
  temperature?: number = 0.7;

  @IsNumber()
  @IsOptional()
  maxTokens?: number = 2000;
}

export class DiaryGenerationRequestDto extends LLMRequestDto {
  @IsString()
  sessionId: string;

  @IsString()
  userId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EmotionDataDto)
  emotionData: EmotionDataDto[];

  @IsString()
  @IsOptional()
  conversationTranscript?: string;
}
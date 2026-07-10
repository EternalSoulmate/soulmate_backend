import { IsString, IsOptional, IsNumber, IsArray, ValidateNested, IsIn } from 'class-validator';
import { Type } from 'class-transformer';
import { LLMProvider, PromptType } from '../type/llm.types';

const LLM_PROVIDERS: LLMProvider[] = ['gemini', 'openai', 'claude'];
const PROMPT_TYPES: PromptType[] = ['diary_summary', 'emotion_analysis', 'advice', 'conversation'];

export class EmotionDataDto {
  @IsString()
    type!: string;

  @IsNumber()
    score!: number;
}

export class LLMRequestDto {
  @IsString()
  @IsIn(LLM_PROVIDERS)
    provider!: LLMProvider;

  @IsString()
  @IsIn(PROMPT_TYPES)
    promptType!: PromptType;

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
    sessionId!: string;

  @IsString()
    userId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EmotionDataDto)
    emotionData!: EmotionDataDto[];

  @IsString()
  @IsOptional()
    conversationTranscript?: string;
}
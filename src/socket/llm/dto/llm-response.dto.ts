export class EmotionSummaryDto {
  emotion: number; // EmotionType enum
  summary: string;
  cause: string;
}

export class DiaryGenerationResponseDto {
  todayDiary: string;
  advice: string;
  emotionSummary: EmotionSummaryDto[];
  timestamp: string;
}

export class LLMResponseDto {
  success: boolean;
  data?: any;
  error?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}
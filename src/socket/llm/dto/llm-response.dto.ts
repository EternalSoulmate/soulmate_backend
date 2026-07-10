export class EmotionSummaryDto {
  emotion!: number;

  summary!: string;

  cause!: string;
}

export class DiaryGenerationResponseDto {
  todayDiary!: string;

  advice!: string;

  emotionSummary!: EmotionSummaryDto[];

  timestamp!: string;
}

interface LLMUsageData {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export class LLMResponseDto<T = unknown> {
  success!: boolean;

  data?: T;

  error?: string;

  usage?: LLMUsageData;
}
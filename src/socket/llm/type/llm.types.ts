export type LLMProvider = 'gemini' | 'openai' | 'claude';

export type PromptType = 'diary_summary' | 'emotion_analysis' | 'advice' | 'conversation';

export interface LLMConfig {
  provider: LLMProvider;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
}

export interface GeminiMessage {
  role: 'user' | 'model';
  parts: {
    text: string;
  }[];
}

export interface GeminiRequest {
  contents: GeminiMessage[];
  generationConfig?: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
  };
}

export interface GeminiResponse {
  candidates: {
    content: {
      parts: {
        text: string;
      }[];
    };
    finishReason: string;
  }[];
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
}

export interface DiaryGenerationRequest {
  sessionId: string;
  userId: string;
  emotionData: {
    type: string;
    score: number;
  }[];
  conversationTranscript?: string;
  date: Date;
}

export interface DiaryGenerationResponse {
  todayDiary: string;
  advice: string;
  date: Date;
  emotionData: LLMEmotionData[];
}

export interface LLMEmotionData {
  emotion: string;
  summary?: string;
  weight?: number;
  score?: number;
  percentage?: number;
  intensity?: number;
  value?: number;
  cause?: string;
}

export interface EmotionAnalysisResult {
  analysis: string;
  dominantEmotion: string;
  potentialCause: string;
}

export interface CustomPromptVariables {
  [key: string]: string | number | boolean;
}
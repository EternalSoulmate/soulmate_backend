export enum LLMProvider {
  GEMINI = 'gemini',
  OPENAI = 'openai',
  CLAUDE = 'claude',
}

export enum PromptType {
  DIARY_SUMMARY = 'diary_summary',
  EMOTION_ANALYSIS = 'emotion_analysis',
  ADVICE = 'advice',
  CONVERSATION = 'conversation',
}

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
  date: string;
  emotionData: {
    emotion: number;
    summary: string;
    cause: string;
  }[];
}
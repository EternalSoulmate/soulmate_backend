import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { ConfigService } from '@nestjs/config';
import {
  LLMConfig,
  LLMProvider,
  GeminiMessage,
  DiaryGenerationRequest,
  DiaryGenerationResponse,
} from './type/llm.types';
import { DiaryPrompts } from './prompts/diary-prompts';
import { LambdaEmotionType } from '../video/type/video.types';
import { VideoGateway } from '../video/video.gateway';
import { Namespace } from 'socket.io';
@Injectable()
export class LLMService {
  private readonly logger = new Logger(LLMService.name);
  private readonly genAI: GoogleGenerativeAI;
  
  private conversationHistory = new Map<string, GeminiMessage[]>();
  
  private lastApiCallTime = 0;
  private readonly MIN_API_CALL_INTERVAL = Number(process.env.LLM_MIN_API_CALL_INTERVAL) || 6000; 
  constructor(
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => VideoGateway)) private readonly videoGateway: VideoGateway,
  ) {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');
    
    if (!apiKey) {
      this.logger.warn('GEMINI_API_KEY가 설정되지 않았습니다');
    }
    
    this.genAI = new GoogleGenerativeAI(apiKey);
  }
  private getSystemInstruction(emotion: string): string {
    switch (emotion.toUpperCase()) {
      case LambdaEmotionType.ANGER.toUpperCase():
        return 'You are a compassionate assistant. The user is feeling "ANGRY". Do not be defensive. Acknowledge their frustration first, then offer help.';
      case LambdaEmotionType.SADNESS.toUpperCase():
      case LambdaEmotionType.WOUND.toUpperCase():
        return 'You are an empathetic assistant. The user is feeling "SAD". Respond with warm and comforting words.';
      case LambdaEmotionType.HAPPINESS.toUpperCase():
        return 'You are a cheerful assistant. The user is feeling "HAPPY". Share their enthusiasm and respond positively.';
      case LambdaEmotionType.ANXIETY.toUpperCase():
      case LambdaEmotionType.PANIC.toUpperCase():
        return 'You are a calming assistant. The user is feeling "ANXIOUS" or "PANICKED". Offer reassurance and gentle suggestions for coping.';
      case LambdaEmotionType.NEUTRAL.toUpperCase():
        return 'You are a helpful assistant. The user is feeling "NEUTRAL". Respond with general empathy and understanding, encouraging them to share more.';
      default:
        return `You are a helpful assistant. The user\'s current detected emotion is \'${emotion}\'. Respond with empathy and understanding.`;
    }
  }
  async callGemini(
    prompt: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
  ): Promise<string> {
    try {
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting (flash): ${waitTime}ms 대기 중...`); 
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();
      
      const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash'; 
      const model = this.genAI.getGenerativeModel({ model: modelName, systemInstruction }); 
      this.logger.debug(`🤖 Gemini API 호출 시작 (단발성): ${modelName}`);
      if (systemInstruction) {
        this.logger.debug(`➡️ LLM 시스템 명령어: ${systemInstruction.substring(0, 200)}...`);
      }
      this.logger.debug(`➡️ LLM 입력 프롬프트: \n${prompt.substring(0, 500)}...`);
      
      // --- 📍 [추가] (3) LLM (단발성/일기) 처리 시간 측정 시작 ---
      const llmStartTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (callGemini) LLM API 호출 시작...`);

      const result = await model.generateContent(prompt);
      
      const llmEndTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (callGemini) LLM API 처리 시간: ${llmEndTime - llmStartTime}ms`);
      // --- 📍 LLM 처리 시간 측정 끝 ---
      
      const response = result.response;
      
      if (!response) {
          throw new Error('Gemini API 응답이 비어 있습니다.');
      }      
      
      const text = response.text();
      
      if (typeof text !== 'string') {
          throw new Error('Gemini 응답에서 텍스트를 추출할 수 없습니다.');
      }
      this.logger.debug(`⬅️ LLM 원시 응답 텍스트: ${text.substring(0, 500)}...`);
      this.logger.debug(`✅ Gemini 응답 성공 (${text.length}자)`);
      
      return text;
    } catch (error: any) {
      this.logger.error(`❌ Gemini API 호출 실패`);
      this.logger.error(`에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      throw error;
    }
  }
  async callGeminiWithHistory(
    sessionId: string,
    userMessage: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
  ): Promise<string> {
    try {
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting (chat): ${waitTime}ms 대기 중...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();
      const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash';
      
      const model = this.genAI.getGenerativeModel({ 
        model: modelName,
        systemInstruction: systemInstruction 
      });
      
      const RECENT_HISTORY_LIMIT = 6; 
      const history = this.conversationHistory.get(sessionId) || [];
      const recentHistory = history.slice(-RECENT_HISTORY_LIMIT); 

      this.logger.debug(`💬 대화 기반 Gemini API 호출 (실시간): ${sessionId} (전체: ${history.length}개, 전송: ${recentHistory.length}개)`);
      
      if (systemInstruction) {
        this.logger.debug(`➡️ LLM 시스템 명령어 (Chat): ${systemInstruction.substring(0, 200)}...`);
      }
      
      this.logger.debug(`➡️ LLM 입력 사용자 메시지: ${userMessage.substring(0, 500)}...`);
      this.logger.debug(`➡️ LLM 대화 히스토리: ${JSON.stringify(recentHistory).substring(0, 500)}...`);
      const chat = model.startChat({
        history: recentHistory.map(msg => ({
          role: msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: msg.parts[0]?.text || '' }],
        })),
      });

      // --- 📍 [추가] (3) LLM (대화) 처리 시간 측정 시작 ---
      const llmStartTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (callGeminiWithHistory) LLM API 호출 시작...`);

      const result = await chat.sendMessage(userMessage);

      const llmEndTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (callGeminiWithHistory) LLM API 처리 시간: ${llmEndTime - llmStartTime}ms`);
      // --- 📍 LLM 처리 시간 측정 끝 ---

      const response = result.response;
      if (!response) {
          throw new Error('Gemini API 응답이 비어 있습니다 (sendMessage)');
      }
      
      const text = response.text();
      
      if (typeof text !== 'string') {
          throw new Error('Gemini 응답에서 텍스트를 추출할 수 없습니다 (sendMessage)');
      }
      this.logger.debug(`⬅️ LLM 원시 응답 텍스트 (대화 기반): ${text.substring(0, 500)}...`);
      
      const newUserMessage: GeminiMessage = {
        role: 'user',
        parts: [{ text: `사용자 음성: ${userMessage}` }], // 📍 "사용자 음성:" 접두사 여기서 추가
      };
      const modelMessage: GeminiMessage = {
        role: 'model',
        parts: [{ text }],
      };
      this.conversationHistory.set(sessionId, [
        ...history,
        newUserMessage,
        modelMessage,
      ]);
      this.logger.debug(`✅ 대화 저장 완료: ${sessionId} (총 ${history.length + 2}개 메시지)`);
      return text;
    } catch (error: any) {
      this.logger.error(`❌ 대화 기반 Gemini API 호출 실패`);
      this.logger.error(`세션 ID: ${sessionId}`);
      this.logger.error(`에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      throw error;
    }
  }
  initializeConversation(sessionId: string, systemPrompt?: string): void {
    if (systemPrompt) {
      this.conversationHistory.set(sessionId, [
        { role: 'user', parts: [{ text: systemPrompt }] },
        { role: 'model', parts: [{ text: '네, 이해했습니다. 함께 대화를 시작해볼까요?' }] },
      ]);
    } else {
      this.conversationHistory.set(sessionId, []);
    }
    this.logger.debug(`🎬 대화 세션 초기화: ${sessionId}`);
  }
  getConversationHistory(sessionId: string): GeminiMessage[] {
    return this.conversationHistory.get(sessionId) || [];
  }
  clearConversation(sessionId: string): void {
    this.conversationHistory.delete(sessionId);
    this.logger.debug(`🗑️ 대화 세션 삭제: ${sessionId}`);
  }
  getConversationTranscript(sessionId: string): string {
    const history = this.conversationHistory.get(sessionId) || [];
    return history
      .map(msg => `[${msg.role === 'user' ? '사용자' : 'AI'}]: ${msg.parts[0]?.text || ''}`)
      .join('\n\n');
  }
  async generateDiary(
    request: DiaryGenerationRequest
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!request.emotionData || request.emotionData.length === 0) {
        this.logger.warn('감정 데이터가 없어 일기 생성을 건너킵니다.');
        return { todayDiary: '', advice: '', date: new Date().toISOString().split('T')[0], emotionData: [] };
      }
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(request.emotionData, request.conversationTranscript);
      const dominantEmotion = request.emotionData.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          provider: 'gemini',
          model: process.env.LLM_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash', 
          temperature: Number(process.env.LLM_DIARY_TEMPERATURE) || 0.8,
          maxTokens: Number(process.env.LLM_DIARY_MAX_TOKENS) || 2000,
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (generateDiary): ${llmError?.message || llmError}`);
        throw llmError;
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          this.logger.error(`JSON 파싱 실패 (generateDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
          throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다.');
      }
      const parsed = JSON.parse(jsonText);
      return {
        todayDiary: parsed.todayDiary || '',
        advice: parsed.advice || '',
        date: new Date().toISOString().split('T')[0],
        emotionData: parsed.emotionData || [],
      };
    } catch (error: any) {
      this.logger.error(`일기 생성 실패: ${error?.message || error}`);
      if (responseText !== undefined) {
        this.logger.error(`JSON 파싱 실패 원시 응답: ${responseText.substring(0, 500)}...`);
      }
      throw error;
    }
  }
  async analyzeEmotions(
    emotions: { type: string; score: number }[]
  ): Promise<any> {
    let responseText: string | undefined;
    try {
      if (!emotions || emotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 LLM 감정 분석을 건너킵니다.');
        return {}; 
      }
      const prompt = DiaryPrompts.getEmotionAnalysisPrompt(emotions);
      const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          model: process.env.LLM_EMOTION_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash',
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (analyzeEmotions): ${llmError?.message || llmError}`);
        throw llmError;
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          this.logger.error(`JSON 파싱 실패 (analyzeEmotions). 원시 응답: ${responseText?.substring(0, 500)}...`);
          throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다.');
      }
      return JSON.parse(jsonText);
    } catch (error: any) {
      this.logger.error(`감정 분석 실패: ${error?.message || error}`);
      if (responseText !== undefined) {
        this.logger.error(`JSON 파싱 실패 원시 응답: ${responseText.substring(0, 500)}...`);
      }
      throw error;
    }
  }
  
  private extractJson(text: string | undefined): string | null {
      if (!text) return null;
      const jsonBlockMatch = text.match(/```json\n?([\s\S]*?)\n?```/);
      if (jsonBlockMatch && jsonBlockMatch[1]) {
          return jsonBlockMatch[1].trim();
      }
      const jsonObjectMatch = text.match(/\{[\s\S]*\}/);
      if (jsonObjectMatch && jsonObjectMatch[0]) {
          return jsonObjectMatch[0].trim();
      }
      return null;
  }
  async executeCustomPrompt(
    template: string,
    variables: Record<string, any>,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const prompt = DiaryPrompts.getCustomPrompt(template, variables);
    const newConfig = {
      ...config,
      model: config?.model || process.env.LLM_CUSTOM_PROMPT_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash',
    };
    return this.callGemini(prompt, newConfig);
  }
  async generateRealtimeDiary(
    sessionId: string,
    emotions: { type: string; score: number }[]
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!emotions || emotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 실시간 일기 생성을 건너킵니다.');
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }
      const history = this.conversationHistory.get(sessionId) || [];
      
      const lastUserUtterance = [...history]
        .reverse()
        .find(m => m.role === 'user' && typeof m.parts?.[0]?.text === 'string' && m.parts[0].text.startsWith('사용자 음성: '))?.parts?.[0]?.text
        ?.replace(/^사용자 음성:\s*/, '') || ''; // "사용자 음성: " 부분 제거
        
      const emotionSummaryLine = emotions.map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`).join(', ');
      const prompt = `실시간 대화 중입니다. 사용자의 최근 발화는 "${lastUserUtterance}"이고, 현재 감정은 ${emotionSummaryLine}입니다. 이 상황에 맞는 짧은 공감 일기와 조언을 JSON 형식({"todayDiary": "...", "advice": "...", "emotionData": [...]})으로 작성해주세요. JSON은 "todayDiary", "advice", "emotionData" 키만 포함해야 하며, 다른 어떠한 마크다운 형식이나 추가 텍스트 없이 순수한 JSON 객체만 반환해야 합니다.`;
      this.logger.debug(`🤖 실시간 일기 생성 시작 (대화 기반): ${sessionId} - 텍스트 우선 (${emotions[0].type} ${(emotions[0].score * 100).toFixed(0)}%)`);
      const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          provider: 'gemini',
          model: process.env.LLM_REALTIME_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash',
          temperature: Number(process.env.LLM_REALTIME_DIARY_TEMPERATURE) || 0.8,
          maxTokens: Number(process.env.LLM_REALTIME_DIARY_MAX_TOKENS) || 500,
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (generateRealtimeDiary): ${llmError?.message || llmError}`);
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] }; 
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          this.logger.error(`JSON 파싱 실패 (generateRealtimeDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
          return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }
      
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch (parseError) {
        this.logger.error(`JSON 파싱 중 에러 발생 (generateRealtimeDiary): ${parseError}`);
        this.logger.error(`파싱 시도 텍스트: ${jsonText.substring(0, 500)}...`);
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] }; 
      }
      const result = {
        todayDiary: parsed.todayDiary || 'AI가 응답을 생성하지 못했어요. 잠시 후 다시 시도해주세요.',
        date: new Date().toISOString().split('T')[0],
        advice: parsed.advice || '괜찮아요, 잠시 쉬었다가 다시 이야기 나눠봐요.',
        emotionData: parsed.emotionData || [],
      };
      this.logger.debug(`✅ 실시간 일기 생성 완료: "${result.todayDiary.substring(0, 30)}..."`);
      
      if (this.videoGateway && this.videoGateway.server) {
        try {
          this.videoGateway.server.to(sessionId).emit('realtime-diary', result);
          // --- 📍 [추가] (4) 서버가 프론트로 전송한 시점 로그 ---
          this.logger.debug(`[LATENCY] (4) (realtime-diary) 프론트엔드로 결과 전송 완료.`);
          // --- 📍 로그 끝 ---
        } catch (gatewayError: any) {
          this.logger.warn(`실시간 일기 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayError?.message || gatewayError})`);
        }
      } else {
        this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateRealtimeDiary)');
      }
      return result;
    } catch (error: any) {
      this.logger.error(`실시간 일기 생성 중 예측 불가 에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
    }
  }
  async generateFinalDiary(
    sessionId: string,
    allEmotions: { type: string; score: number }[]
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!allEmotions || allEmotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 최종 일기 생성을 건너킵니다.');
        this.clearConversation(sessionId);
        return { todayDiary: '', advice: '', date: new Date().toISOString().split('T')[0], emotionData: [] };
      }
      const conversationTranscript = this.getConversationTranscript(sessionId);
      const emotionSummary = this.summarizeEmotions(allEmotions);
      const prompt = DiaryPrompts.getFinalDiaryPrompt(emotionSummary, conversationTranscript);
      this.logger.debug(`📝 최종 일기 생성 시작: ${sessionId} (대화 내역: ${this.getConversationHistory(sessionId).length}개)`);
      const dominantEmotion = allEmotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          provider: 'gemini',
          model: process.env.LLM_FINAL_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash',
          temperature: Number(process.env.LLM_FINAL_DIARY_TEMPERATURE) || 0.7,
          maxTokens: Number(process.env.LLM_FINAL_DIARY_MAX_TOKENS) || 1000,
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (generateFinalDiary): ${llmError?.message || llmError}`);
        this.clearConversation(sessionId);
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          this.logger.error(`JSON 파싱 실패 (generateFinalDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
          this.clearConversation(sessionId);
          return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch (parseError) {
        this.logger.error(`JSON 파싱 중 에러 발생 (generateFinalDiary): ${parseError}`);
        this.logger.error(`파싱 시도 텍스트: ${jsonText.substring(0, 500)}...`);
        this.clearConversation(sessionId);
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] }; 
      }
      const result = {
        todayDiary: parsed.todayDiary || '오늘 하루 마무리하며 AI가 응답 생성에 실패했어요.',
        date: new Date().toISOString().split('T')[0],
        advice: parsed.advice || '푹 쉬고 내일 다시 만나요!',
        emotionData: parsed.emotionData || [],
      };
      this.logger.debug(`✅ 최종 일기 생성 완료: ${sessionId}`);
      this.clearConversation(sessionId);
      
      if (this.videoGateway && this.videoGateway.server) {
        try {
          this.videoGateway.server.to(sessionId).emit('final-diary', result);
        } catch (gatewayError: any) {
          this.logger.warn(`최종 일기 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayError?.message || gatewayError})`);
        }
      } else {
        this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateFinalDiary)');
      }
      return result;
    } catch (error: any) {
      this.logger.error(`최종 일기 생성 중 예측 불가 에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      this.clearConversation(sessionId);
      return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
    }
  }
  private summarizeEmotions(allEmotions: { type: string; score: number }[]): { type: string; score: number }[] {
    const emotionMap = new Map<string, number[]>();
    allEmotions.forEach(e => {
      if (!emotionMap.has(e.type)) {
        emotionMap.set(e.type, []);
      }
      emotionMap.get(e.type)?.push(e.score);
    });
    const summarized = Array.from(emotionMap.entries()).map(([type, scores]) => ({
      type,
      score: scores.reduce((a, b) => a + b, 0) / scores.length,
    }));
    return summarized.sort((a, b) => b.score - a.score);
  }
}
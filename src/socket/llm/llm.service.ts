import { Injectable, Logger } from '@nestjs/common';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  LLMConfig,
  LLMProvider,
  GeminiMessage,
  DiaryGenerationRequest,
  DiaryGenerationResponse,
} from './type/llm.types';
import { DiaryPrompts } from './prompts/diary-prompts';

@Injectable()
export class LLMService {
  private readonly logger = new Logger(LLMService.name);
  private readonly genAI: GoogleGenerativeAI;
  
  // 세션별 대화 내역 저장 (sessionId -> 대화 내역)
  private conversationHistory = new Map<string, GeminiMessage[]>();
  
  // Rate limiting: 마지막 API 호출 시간 추적
  private lastApiCallTime = 0;
  private readonly MIN_API_CALL_INTERVAL = 6000; // 6초 (분당 10개 제한 고려)

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    
    if (!apiKey) {
      this.logger.warn('GEMINI_API_KEY가 설정되지 않았습니다');
    }
    
    this.genAI = new GoogleGenerativeAI(apiKey);
  }

  /**
   * Gemini API 호출 (단일 프롬프트)
   */
  async callGemini(
    prompt: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    try {
      // ⏰ Rate limiting: 최소 간격 확인
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting: ${waitTime}ms 대기 중...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      
      this.lastApiCallTime = Date.now();
      
      const modelName = config?.model || 'gemini-1.5-flash'; // 가장 안정적인 무료 모델
      const model = this.genAI.getGenerativeModel({ model: modelName });

      this.logger.log(`🤖 Gemini API 호출 시작: ${modelName}`);

      const result = await model.generateContent(prompt);
      const text = result.response.text();

      if (!text) {
        throw new Error('Gemini 응답에서 텍스트를 찾을 수 없습니다');
      }
      
      this.logger.log(`✅ Gemini 응답 성공 (${text.length}자)`);
      return text;
    } catch (error: any) {
      this.logger.error(`❌ Gemini API 호출 실패`);
      this.logger.error(`에러: ${error?.message || error}`);
      throw error;
    }
  }

  /**
   * Gemini API 호출 (대화 내역 포함)
   */
  async callGeminiWithHistory(
    sessionId: string,
    userMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    try {
      // ⏰ Rate limiting: 최소 간격 확인
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting: ${waitTime}ms 대기 중...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      
      this.lastApiCallTime = Date.now();
      
      const modelName = config?.model || 'gemini-1.5-flash'; // 가장 안정적인 무료 모델
      const model = this.genAI.getGenerativeModel({ model: modelName });

      // 이전 대화 내역 가져오기
      const history = this.conversationHistory.get(sessionId) || [];

      this.logger.log(`💬 대화 기반 Gemini API 호출: ${sessionId} (히스토리: ${history.length}개)`);

      // 대화 세션 시작 (기존 히스토리 포함)
      const chat = model.startChat({
        history: history.map(msg => ({
          role: msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: msg.parts[0].text }],
        })),
      });

      // 새 메시지 전송
      const result = await chat.sendMessage(userMessage);
      const text = result.response.text();

      if (!text) {
        throw new Error('Gemini 응답에서 텍스트를 찾을 수 없습니다');
      }

      // 대화 내역에 사용자 메시지와 AI 응답 추가
      const newUserMessage: GeminiMessage = {
        role: 'user',
        parts: [{ text: userMessage }],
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

      this.logger.log(`✅ 대화 저장 완료: ${sessionId} (총 ${history.length + 2}개 메시지)`);

      return text;
    } catch (error: any) {
      this.logger.error(`❌ 대화 기반 Gemini API 호출 실패`);
      this.logger.error(`세션 ID: ${sessionId}`);
      this.logger.error(`에러: ${error?.message || error}`);
      throw error;
    }
  }

  /**
   * 대화 내역 초기화
   */
  initializeConversation(sessionId: string, systemPrompt?: string): void {
    if (systemPrompt) {
      // 시스템 프롬프트를 첫 대화로 설정
      this.conversationHistory.set(sessionId, [
        {
          role: 'user',
          parts: [{ text: systemPrompt }],
        },
        {
          role: 'model',
          parts: [{ text: '네, 이해했습니다. 함께 대화를 시작해볼까요?' }],
        },
      ]);
    } else {
      this.conversationHistory.set(sessionId, []);
    }
    this.logger.log(`🎬 대화 세션 초기화: ${sessionId}`);
  }

  /**
   * 대화 내역 가져오기
   */
  getConversationHistory(sessionId: string): GeminiMessage[] {
    return this.conversationHistory.get(sessionId) || [];
  }

  /**
   * 대화 내역 삭제
   */
  clearConversation(sessionId: string): void {
    this.conversationHistory.delete(sessionId);
    this.logger.log(`🗑️ 대화 세션 삭제: ${sessionId}`);
  }

  /**
   * 대화 내역을 텍스트로 변환
   */
  getConversationTranscript(sessionId: string): string {
    const history = this.conversationHistory.get(sessionId) || [];
    return history
      .map(msg => {
        const role = msg.role === 'user' ? '사용자' : 'AI';
        const text = msg.parts[0]?.text || '';
        return `[${role}]: ${text}`;
      })
      .join('\n\n');
  }

  /**
   * 일기 생성 (감정 데이터 기반)
   */
  async generateDiary(
    request: DiaryGenerationRequest
  ): Promise<DiaryGenerationResponse> {
    try {
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(
        request.emotionData,
        request.conversationTranscript
      );

      const responseText = await this.callGemini(prompt, {
        provider: LLMProvider.GEMINI,
        temperature: 0.8,
        maxTokens: 2000,
      });

      // JSON 파싱 (코드 블록 제거)
      const jsonMatch = responseText.match(/```json\n?([\s\S]*?)\n?```/) || 
                       responseText.match(/\{[\s\S]*\}/);
      
      const jsonText = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : responseText;
      const parsed = JSON.parse(jsonText.trim());

      return {
        todayDiary: parsed.todayDiary,
        advice: parsed.advice,
        emotionSummary: parsed.emotionSummary,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`일기 생성 실패: ${error}`);
      
      // 폴백 응답
      return {
        todayDiary: '오늘 하루도 수고하셨습니다.',
        advice: '내일은 더 좋은 하루가 될 거예요.',
        emotionSummary: [],
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * 감정 분석 (프롬프트만 실행)
   */
  async analyzeEmotions(
    emotions: { type: string; score: number }[]
  ): Promise<any> {
    try {
      const prompt = DiaryPrompts.getEmotionAnalysisPrompt(emotions);
      const responseText = await this.callGemini(prompt);

      const jsonMatch = responseText.match(/```json\n?([\s\S]*?)\n?```/) || 
                       responseText.match(/\{[\s\S]*\}/);
      
      const jsonText = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : responseText;
      return JSON.parse(jsonText.trim());
    } catch (error: any) {
      this.logger.error(`감정 분석 실패: ${error?.message || error}`);
      return { emotionSummary: [] };
    }
  }

  /**
   * 맞춤 프롬프트 실행
   */
  async executeCustomPrompt(
    template: string,
    variables: Record<string, any>,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const prompt = DiaryPrompts.getCustomPrompt(template, variables);
    return this.callGemini(prompt, config);
  }

  /**
   * 실시간 일기 생성 (대화 기반) - CreateDiaryDto 형태로 반환
   */
  async generateRealtimeDiary(
    sessionId: string,
    emotions: { type: string; score: number }[]
  ): Promise<{
    todayDiary: string;
    date: string;
    advice: string;
    emotionData: Array<{
      emotion: number;
      summary: string;
      cause: string;
    }>;
  }> {
    try {
      if (!emotions || emotions.length === 0) {
        return this.getFallbackDiary();
      }

      const prompt = DiaryPrompts.getRealtimeEmotionResponsePrompt(emotions);
      
      this.logger.log(`🤖 실시간 일기 생성 시작 (대화 기반): ${sessionId} - ${emotions[0].type}(${(emotions[0].score * 100).toFixed(0)}%)`);
      
      // 대화 내역을 포함하여 LLM 호출
      const responseText = await this.callGeminiWithHistory(sessionId, prompt, {
        provider: LLMProvider.GEMINI,
        temperature: 0.8,
        maxTokens: 500,
      });

      // JSON 파싱
      const jsonMatch = responseText.match(/```json\n?([\s\S]*?)\n?```/) || 
                       responseText.match(/\{[\s\S]*\}/);
      
      const jsonText = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : responseText;
      const parsed = JSON.parse(jsonText.trim());

      const result = {
        todayDiary: parsed.todayDiary || '오늘 하루도 수고하셨습니다.',
        date: new Date().toISOString().split('T')[0], // YYYY-MM-DD
        advice: parsed.advice || '내일은 더 좋은 하루가 될 거예요.',
        emotionData: parsed.emotionData || this.getDefaultEmotionData(emotions),
      };

      this.logger.log(`✅ 실시간 일기 생성 완료: "${result.todayDiary.substring(0, 30)}..."`);
      
      return result;
    } catch (error: any) {
      this.logger.error(`실시간 일기 생성 실패: ${error?.message || error}`);
      return this.getFallbackDiary(emotions);
    }
  }

  /**
   * 최종 일기 생성 (세션 종료 시, 전체 대화 내역 기반)
   */
  async generateFinalDiary(
    sessionId: string,
    allEmotions: { type: string; score: number }[]
  ): Promise<{
    todayDiary: string;
    date: string;
    advice: string;
    emotionData: Array<{
      emotion: number;
      summary: string;
      cause: string;
    }>;
  }> {
    try {
      // 대화 내역을 텍스트로 변환
      const conversationTranscript = this.getConversationTranscript(sessionId);
      
      // 전체 감정 데이터 요약
      const emotionSummary = this.summarizeEmotions(allEmotions);
      
      const prompt = DiaryPrompts.getFinalDiaryPrompt(emotionSummary, conversationTranscript);
      
      this.logger.log(`📝 최종 일기 생성 시작: ${sessionId} (대화 내역: ${this.getConversationHistory(sessionId).length}개)`);
      
      const responseText = await this.callGemini(prompt, {
        provider: LLMProvider.GEMINI,
        temperature: 0.7,
        maxTokens: 1000,
      });

      // JSON 파싱
      const jsonMatch = responseText.match(/```json\n?([\s\S]*?)\n?```/) || 
                       responseText.match(/\{[\s\S]*\}/);
      
      const jsonText = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : responseText;
      const parsed = JSON.parse(jsonText.trim());

      const result = {
        todayDiary: parsed.todayDiary || '오늘 하루도 수고하셨습니다.',
        date: new Date().toISOString().split('T')[0],
        advice: parsed.advice || '내일은 더 좋은 하루가 될 거예요.',
        emotionData: parsed.emotionData || this.getDefaultEmotionData(allEmotions),
      };

      this.logger.log(`✅ 최종 일기 생성 완료: ${sessionId}`);
      
      // 대화 내역 삭제
      this.clearConversation(sessionId);
      
      return result;
    } catch (error) {
      this.logger.error(`최종 일기 생성 실패: ${error}`);
      this.clearConversation(sessionId);
      return this.getFallbackDiary(allEmotions);
    }
  }

  /**
   * 감정 데이터 요약 (여러 감정 데이터를 하나로)
   */
  private summarizeEmotions(allEmotions: { type: string; score: number }[]): { type: string; score: number }[] {
    const emotionMap = new Map<string, number[]>();
    
    // 같은 감정 타입끼리 모으기
    allEmotions.forEach(e => {
      if (!emotionMap.has(e.type)) {
        emotionMap.set(e.type, []);
      }
      emotionMap.get(e.type).push(e.score);
    });

    // 각 감정의 평균 계산
    const summarized = Array.from(emotionMap.entries()).map(([type, scores]) => ({
      type,
      score: scores.reduce((a, b) => a + b, 0) / scores.length,
    }));

    // 점수 높은 순 정렬
    return summarized.sort((a, b) => b.score - a.score);
  }

  /**
   * 폴백 일기 데이터 생성
   */
  private getFallbackDiary(emotions?: { type: string; score: number }[]): any {
    const topEmotion = emotions?.[0]?.type || 'neutral';
    
    const fallbackMessages = {
      happy: {
        todayDiary: '기쁜 표정이 보이네요! 좋은 일이 있으셨나 봐요.',
        advice: '이 기쁨을 오래 간직하세요.',
        emotion: 1, // HAPPY
      },
      sad: {
        todayDiary: '힘든 시간을 보내고 계시는군요.',
        advice: '천천히 회복해가세요. 항상 응원합니다.',
        emotion: 4, // SAD
      },
      excited: {
        todayDiary: '설레는 마음이 느껴져요!',
        advice: '이 에너지를 잘 활용해보세요.',
        emotion: 2, // SURPRISED
      },
      angry: {
        todayDiary: '속상한 일이 있으셨군요.',
        advice: '깊은 호흡으로 마음을 진정시켜보세요.',
        emotion: 3, // ANGRY
      },
      neutral: {
        todayDiary: '평온한 시간을 보내고 계시네요.',
        advice: '오늘 하루도 수고하셨습니다.',
        emotion: 1, // HAPPY
      },
    };

    const message = fallbackMessages[topEmotion] || fallbackMessages.neutral;

    return {
      todayDiary: message.todayDiary,
      date: new Date().toISOString().split('T')[0],
      advice: message.advice,
      emotionData: [
        {
          emotion: message.emotion,
          summary: message.todayDiary,
          cause: '영상 통화 중 감지된 감정',
        },
      ],
    };
  }

  /**
   * 기본 감정 데이터 생성
   */
  private getDefaultEmotionData(emotions: { type: string; score: number }[]): any[] {
    const emotionTypeMap = {
      happy: 1,
      surprised: 2,
      excited: 2,
      angry: 3,
      sad: 4,
      disgusted: 5,
      hate: 6,
      fear: 7,
    };

    return emotions.slice(0, 3).map(e => ({
      emotion: emotionTypeMap[e.type] || 1,
      summary: `${e.type} 감정이 ${(e.score * 100).toFixed(0)}% 감지되었습니다`,
      cause: '영상 통화 중 감지된 감정',
    }));
  }
}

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
import { VideoGateway } from '../video/video.gateway'; // ❗️ VideoGateway 임포트
import { Namespace } from 'socket.io'; // Import Namespace

@Injectable()
export class LLMService {
  private readonly logger = new Logger(LLMService.name);
  private readonly genAI: GoogleGenerativeAI;
  
  // 세션별 대화 내역 저장 (sessionId -> 대화 내역)
  private conversationHistory = new Map<string, GeminiMessage[]>();
  
  // Rate limiting: 마지막 API 호출 시간 추적 (-2.5-flash 모델 전용)
  private lastApiCallTime = 0;
  // ❗️ 모델 통일로 인해 Rate Limit 값을 이전 'flash' 모델 기준으로 (예: 6초) 되돌리거나 환경변수 확인
  private readonly MIN_API_CALL_INTERVAL = Number(process.env.LLM_MIN_API_CALL_INTERVAL) || 6000; 

  constructor(
    private readonly configService: ConfigService, // ConfigService 주입
    @Inject(forwardRef(() => VideoGateway)) private readonly videoGateway: VideoGateway, // ❗️ VideoGateway 주입
  ) {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');
    
    if (!apiKey) {
      this.logger.warn('GEMINI_API_KEY가 설정되지 않았습니다');
    }
    
    this.genAI = new GoogleGenerativeAI(apiKey);
  }

  /**
   * 감정 상태에 따라 다른 시스템 명령어를 반환합니다.
   */
  private getSystemInstruction(emotion: string): string {
    // ... (이 함수 내용은 그대로 유지) ...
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

  /**
   * Gemini API 호출 (단일 프롬프트 - 분석/최종일기용)
   * [정상 작동 확인됨 - 수정 불필요]
   */
  async callGemini(
    prompt: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
  ): Promise<string> {
    try {
      // ⏰ Rate limiting 적용 (6초)
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        // 로그 레벨 변경: 너무 자주 찍히면 verbose로
        this.logger.debug(`⏸️ Rate limiting (flash): ${waitTime}ms 대기 중...`); 
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();
      
      // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
      const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite'; 
      const model = this.genAI.getGenerativeModel({ model: modelName, systemInstruction }); 

      this.logger.debug(`🤖 Gemini API 호출 시작 (단발성): ${modelName}`);
      if (systemInstruction) {
        this.logger.debug(`➡️ LLM 시스템 명령어: ${systemInstruction.substring(0, 200)}...`);
      }
      this.logger.debug(`➡️ LLM 입력 프롬프트: \n${prompt.substring(0, 500)}...`);

      const result = await model.generateContent(prompt);
      const response = result.response;
      
      // ❗️ 응답이 없을 경우를 대비한 안전 코드 추가
      if (!response) {
          throw new Error('Gemini API 응답이 비어 있습니다.');
      }      
      
      const text = response.text();
      
      // ❗️ 텍스트가 없을 경우도 대비
      if (typeof text !== 'string') {
          throw new Error('Gemini 응답에서 텍스트를 추출할 수 없습니다.');
      }

      this.logger.debug(`⬅️ LLM 원시 응답 텍스트: ${text.substring(0, 500)}...`);
      this.logger.debug(`✅ Gemini 응답 성공 (${text.length}자)`);
      
      return text;
    } catch (error: any) {
      this.logger.error(`❌ Gemini API 호출 실패`);
      this.logger.error(`에러: ${error?.message || error}`);
      // 에러 스택 로깅 추가 (디버깅 강화)
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      throw error; // 에러는 계속 던져서 상위에서 처리하도록 함
    }
  }

  /**
   * Gemini API 호출 (대화 내역 포함 - 실시간 대화용)
   * [최종 수정 버전 적용]
   */
  async callGeminiWithHistory(
    sessionId: string,
    userMessage: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
  ): Promise<string> {
    try {
      // ⏰ [추가] Rate limiting 적용 (callGemini와 동일하게 6초)
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting (chat): ${waitTime}ms 대기 중...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();

      // ❗️ 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash' (live 제거됨)
      const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite';
      
      // ❗️ systemInstruction을 getGenerativeModel에 전달
      const model = this.genAI.getGenerativeModel({ 
        model: modelName,
        systemInstruction: systemInstruction 
      });

      const history = this.conversationHistory.get(sessionId) || [];

      this.logger.debug(`💬 대화 기반 Gemini API 호출 (실시간): ${sessionId} (히스토리: ${history.length}개)`);
      
      if (systemInstruction) {
        this.logger.debug(`➡️ LLM 시스템 명령어 (Chat): ${systemInstruction.substring(0, 200)}...`);
      }
      
      this.logger.debug(`➡️ LLM 입력 사용자 메시지: ${userMessage.substring(0, 500)}...`);
      this.logger.debug(`➡️ LLM 대화 히스토리: ${JSON.stringify(history).substring(0, 500)}...`);

      const chat = model.startChat({
        history: history.map(msg => ({
          role: msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: msg.parts[0]?.text || '' }], // parts[0]이 없을 경우 대비
        })),
        // ❗️ startChat에서는 systemInstruction 제거
      });

      // 새 메시지 전송
      const result = await chat.sendMessage(userMessage);
      const response = result.response;

      if (!response) {
          throw new Error('Gemini API 응답이 비어 있습니다 (sendMessage)');
      }
      
      const text = response.text();
      
      if (typeof text !== 'string') {
          throw new Error('Gemini 응답에서 텍스트를 추출할 수 없습니다 (sendMessage)');
      }

      this.logger.debug(`⬅️ LLM 원시 응답 텍스트 (대화 기반): ${text.substring(0, 500)}...`);

      // 대화 내역 저장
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

  /**
   * 대화 내역 초기화
   */
  initializeConversation(sessionId: string, systemPrompt?: string): void {
    // ... (기존 로직 유지) ...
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
    this.logger.debug(`🗑️ 대화 세션 삭제: ${sessionId}`);
  }

  /**
   * 대화 내역을 텍스트로 변환
   */
  getConversationTranscript(sessionId: string): string {
    // ... (기존 로직 유지) ...
    const history = this.conversationHistory.get(sessionId) || [];
    return history
      .map(msg => `[${msg.role === 'user' ? '사용자' : 'AI'}]: ${msg.parts[0]?.text || ''}`)
      .join('\n\n');
  }

  /**
   * 일기 생성 (감정 데이터 기반)
   * [이전 코드와 거의 동일, 모델 이름 및 에러 처리만 확인]
   */
  async generateDiary(
    request: DiaryGenerationRequest
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!request.emotionData || request.emotionData.length === 0) {
        this.logger.warn('감정 데이터가 없어 일기 생성을 건너<0xEB><0x9A><0x81>니다.');
        return { todayDiary: '', advice: '', date: new Date().toISOString().split('T')[0], emotionData: [] };
      }
      // ... (prompt, dominantEmotion, systemInstruction 생성 로직 유지) ...
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(request.emotionData, request.conversationTranscript);
      const dominantEmotion = request.emotionData.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);

      try {
        responseText = await this.callGemini(prompt, {
          provider: LLMProvider.GEMINI,
          // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
          model: process.env.LLM_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite', 
          temperature: Number(process.env.LLM_DIARY_TEMPERATURE) || 0.8,
          maxTokens: Number(process.env.LLM_DIARY_MAX_TOKENS) || 2000,
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (generateDiary): ${llmError?.message || llmError}`);
        throw llmError;
      }

      // JSON 파싱 (코드 블록 제거 및 방어 코드)
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          this.logger.error(`JSON 파싱 실패 (generateDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
          throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다.');
      }
      const parsed = JSON.parse(jsonText);

      return {
        todayDiary: parsed.todayDiary || '', // 기본값 추가
        advice: parsed.advice || '', // 기본값 추가
        date: new Date().toISOString().split('T')[0], // date 필드 추가
        emotionData: parsed.emotionData || [], // emotionSummary 대신 emotionData 사용
      };
    } catch (error: any) {
      this.logger.error(`일기 생성 실패: ${error?.message || error}`);
      if (responseText !== undefined) {
        this.logger.error(`JSON 파싱 실패 원시 응답: ${responseText.substring(0, 500)}...`);
      }
      throw error; // 에러는 상위에서 처리하도록 던짐
    }
  }

  /**
   * 감정 분석 (프롬프트만 실행)
   * [이전 코드와 거의 동일, 모델 이름 및 에러 처리만 확인]
   */
  async analyzeEmotions(
    emotions: { type: string; score: number }[]
  ): Promise<any> {
    let responseText: string | undefined;
    try {
      if (!emotions || emotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 LLM 감정 분석을 건너<0xEB><0x9A><0x81>니다.');
        return {}; 
      }
      // ... (prompt, dominantEmotion, systemInstruction 생성 로직 유지) ...
      const prompt = DiaryPrompts.getEmotionAnalysisPrompt(emotions);
      const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);

      try {
        responseText = await this.callGemini(prompt, {
          // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
          model: process.env.LLM_EMOTION_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite',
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
  
  /**
   * 텍스트에서 JSON 코드 블록 또는 JSON 객체를 추출하는 헬퍼 함수
   */
  private extractJson(text: string | undefined): string | null {
      if (!text) return null;
      // ```json ... ``` 블록 찾기
      const jsonBlockMatch = text.match(/```json\n?([\s\S]*?)\n?```/);
      if (jsonBlockMatch && jsonBlockMatch[1]) {
          return jsonBlockMatch[1].trim();
      }
      // 일반 JSON 객체 찾기 (최대한 넓게)
      const jsonObjectMatch = text.match(/\{[\s\S]*\}/);
      if (jsonObjectMatch && jsonObjectMatch[0]) {
          return jsonObjectMatch[0].trim();
      }
      // 아무것도 못 찾으면 null 반환
      return null;
  }

  /**
   * 맞춤 프롬프트 실행
   * [이전 코드와 거의 동일, 모델 이름만 확인]
   */
  async executeCustomPrompt(
    template: string,
    variables: Record<string, any>,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const prompt = DiaryPrompts.getCustomPrompt(template, variables);
    const newConfig = {
      ...config,
      // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
      model: config?.model || process.env.LLM_CUSTOM_PROMPT_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite',
    };
    // ❗️ callGemini는 systemInstruction을 받을 수 있으므로, 필요하다면 전달 로직 추가
    return this.callGemini(prompt, newConfig /*, systemInstruction */);
  }

  /**
   * 실시간 일기 생성 (대화 기반) - CreateDiaryDto 형태로 반환
   * [최종 수정 버전 + Socket.IO 수정]
   */
  async generateRealtimeDiary(
    sessionId: string,
    emotions: { type: string; score: number }[]
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!emotions || emotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 실시간 일기 생성을 건너<0xEB><0x9A><0x81>니다.');
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }

      // ... (lastUserUtterance, prompt, dominantEmotion, systemInstruction 생성 로직 유지) ...
      const history = this.conversationHistory.get(sessionId) || [];
      const lastUserUtterance = [...history]
        .reverse()
        .find(m => m.role === 'user' && typeof m.parts?.[0]?.text === 'string' && m.parts[0].text.startsWith('사용자 음성: '))?.parts?.[0]?.text
        ?.replace(/^사용자 음성:\s*/, '') || '';
      const emotionSummaryLine = emotions.map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`).join(', ');
      // 프롬프트 간소화 및 명확화 (예시)
      const prompt = `실시간 대화 중입니다. 사용자의 최근 발화는 "${lastUserUtterance}"이고, 현재 감정은 ${emotionSummaryLine}입니다. 이 상황에 맞는 짧은 공감 일기와 조언을 JSON 형식({"todayDiary": "...", "advice": "...", "emotionData": [...]})으로 작성해주세요. JSON은 "todayDiary", "advice", "emotionData" 키만 포함해야 하며, 다른 어떠한 마크다운 형식이나 추가 텍스트 없이 순수한 JSON 객체만 반환해야 합니다.`;

      this.logger.debug(`🤖 실시간 일기 생성 시작 (대화 기반): ${sessionId} - 텍스트 우선 (${emotions[0].type} ${(emotions[0].score * 100).toFixed(0)}%)`);
      const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);

      try {
        responseText = await this.callGeminiWithHistory(sessionId, prompt, {
          provider: LLMProvider.GEMINI,
          // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
          model: process.env.LLM_REALTIME_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite',
          temperature: Number(process.env.LLM_REALTIME_DIARY_TEMPERATURE) || 0.8,
          maxTokens: Number(process.env.LLM_REALTIME_DIARY_MAX_TOKENS) || 500,
        }, systemInstruction);
      } catch (llmError: any) {
        this.logger.error(`LLM 호출 실패 (generateRealtimeDiary): ${llmError?.message || llmError}`);
        // LLM 실패 시 빈 결과 반환 (프론트엔드 오류 방지)
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] }; 
      }

      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
          // JSON 파싱 실패 시 빈 결과 반환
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
      
      // ❗️ [수정] 주입받은 videoGateway 인스턴스 사용
      if (this.videoGateway && this.videoGateway.server) {
        try {
          // const videoNamespace: Namespace = this.videoGateway.io.of('/video'); // 네임스페이스 명시
          this.videoGateway.server.to(sessionId).emit('realtime-diary', result);
        } catch (gatewayError: any) { // 타입 명시
          this.logger.warn(`실시간 일기 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayError?.message || gatewayError})`);
        }
      } else {
        this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateRealtimeDiary)');
      }
      return result;
    } catch (error: any) { // 최종 방어: 예상치 못한 에러 처리
      this.logger.error(`실시간 일기 생성 중 예측 불가 에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      // 최종 에러 시에도 빈 결과 반환
      return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
    }
  }

  /**
   * 최종 일기 생성 (세션 종료 시, 전체 대화 내역 기반)
   * [최종 수정 버전 + Socket.IO 수정]
   */
  async generateFinalDiary(
    sessionId: string,
    allEmotions: { type: string; score: number }[]
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      if (!allEmotions || allEmotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 최종 일기 생성을 건너<0xEB><0x9A><0x81>니다.');
        this.clearConversation(sessionId);
        return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
      }
      // ... (conversationTranscript, emotionSummary, prompt, dominantEmotion, systemInstruction 생성 로직 유지) ...
      const conversationTranscript = this.getConversationTranscript(sessionId);
      const emotionSummary = this.summarizeEmotions(allEmotions);
      const prompt = DiaryPrompts.getFinalDiaryPrompt(emotionSummary, conversationTranscript);
      this.logger.debug(`📝 최종 일기 생성 시작: ${sessionId} (대화 내역: ${this.getConversationHistory(sessionId).length}개)`);
      const dominantEmotion = allEmotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);

      try {
        responseText = await this.callGemini(prompt, {
          provider: LLMProvider.GEMINI,
          // 모델 이름 확인: 환경 변수 또는 기본값 'gemini-2.5-flash'
          model: process.env.LLM_FINAL_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.0-flash-lite',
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
      this.clearConversation(sessionId); // 성공 시에도 대화 내역 삭제
      
      // ❗️ [수정] 주입받은 videoGateway 인스턴스 사용
      if (this.videoGateway && this.videoGateway.server) {
        try {
          // const videoNamespace: Namespace = this.videoGateway.io.of('/video'); // 네임스페이스 명시
          this.videoGateway.server.to(sessionId).emit('final-diary', result);
        } catch (gatewayError: any) { // 타입 명시
          this.logger.warn(`최종 일기 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayError?.message || gatewayError})`);
        }
      } else {
        this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateFinalDiary)');
      }
      return result;
    } catch (error: any) { // 최종 방어
      this.logger.error(`최종 일기 생성 중 예측 불가 에러: ${error?.message || error}`);
      if (error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      this.clearConversation(sessionId); // 에러 시에도 대화 내역 삭제
      return { todayDiary: '', date: new Date().toISOString().split('T')[0], advice: '', emotionData: [] };
    }
  }

  /**
   * 감정 데이터 요약 (여러 감정 데이터를 하나로)
   */
  private summarizeEmotions(allEmotions: { type: string; score: number }[]): { type: string; score: number }[] {
    // ... (기존 로직 유지) ...
    const emotionMap = new Map<string, number[]>();
    allEmotions.forEach(e => {
      if (!emotionMap.has(e.type)) {
        emotionMap.set(e.type, []);
      }
      emotionMap.get(e.type)?.push(e.score); // Optional chaining
    });
    const summarized = Array.from(emotionMap.entries()).map(([type, scores]) => ({
      type,
      score: scores.reduce((a, b) => a + b, 0) / scores.length,
    }));
    return summarized.sort((a, b) => b.score - a.score);
  }
}
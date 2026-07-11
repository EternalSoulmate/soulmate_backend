import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { GoogleGenerativeAI, GenerativeModel, GenerateContentStreamResult } from '@google/generative-ai';
import { ConfigService } from '@nestjs/config';
import {
  LLMConfig,
  LLMProvider,
  GeminiMessage,
  DiaryGenerationRequest,
  DiaryGenerationResponse,
  EmotionAnalysisResult,
  CustomPromptVariables,
} from './type/llm.types';
import { DiaryPrompts } from './prompts/diary-prompts';
import { LambdaEmotionType } from '../video/type/video.types';
import { VideoGateway } from '../video/video.gateway';
import { getIntEnv, getFloatEnv } from '../../common/config/env.util';

@Injectable()
export class LLMService {
  private readonly logger = new Logger(LLMService.name);

  private readonly genAI: GoogleGenerativeAI;

  private conversationHistory = new Map<string, GeminiMessage[]>();

  private lastApiCallTime = 0;

  private readonly MIN_API_CALL_INTERVAL = getIntEnv('LLM_MIN_API_CALL_INTERVAL', 10000); // 💡 6초 -> 10초로 증가

  constructor(
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => VideoGateway)) public readonly videoGateway: VideoGateway,
  ) {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');

    if (!apiKey) {
      throw new Error('Missing required environment variable: GEMINI_API_KEY');
    }
    this.logger.debug(`[LLMService] GEMINI_API_KEY 로드됨 (길이: ${apiKey.length}자)`); // 💡 API 키 로드 확인 로그
    this.logger.debug(`[LLMService] 설정된 LLM_MIN_API_CALL_INTERVAL: ${this.MIN_API_CALL_INTERVAL}ms`); // 💡 실제 적용 값 로그 추가
    
    this.genAI = new GoogleGenerativeAI(apiKey);
  }

  private getSystemInstruction(emotion: string): string {
    // ... (이하 동일, 내용 생략) ...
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
  
  private async _callGeminiStream(
    model: GenerativeModel,
    prompt: string,
    callerInfo: string = 'Unknown',
    sessionId: string | undefined,
  ): Promise<GenerateContentStreamResult> {
    try {
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting (stream - ${callerInfo}): ${waitTime}ms 대기 중... (Session ID: ${sessionId || 'N/A'})`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();
      
      this.logger.debug(`🤖 Gemini API 호출 시작 (스트리밍 - ${callerInfo}) (Session ID: ${sessionId || 'N/A'})`);
      this.logger.debug(`➡️ LLM 입력 프롬프트: \n${prompt.substring(0, 500)}...`);
      
      const streamStartTime = Date.now();
      this.logger.debug('[LATENCY] (3) (Stream-Text) LLM API 호출 시작...');
      
      const resultStream = await model.generateContentStream(prompt);
      
      const streamEndTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (Stream-Text) LLM API 처리 시간: ${streamEndTime - streamStartTime}ms`);
      this.logger.debug(`✅ Gemini 스트림 응답 성공 (스트리밍 - ${callerInfo})`);
      
      return resultStream;
    } catch (error: unknown) {
      this.logger.error(`❌ Gemini 스트리밍 API 호출 실패 (${callerInfo})`);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`에러: ${errorMessage}`);
      if (error instanceof Error && error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      throw error;
    }
  }

  async callGemini(
    prompt: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
    callerInfo: string = 'Unknown', // 💡 호출자 정보 파라미터 추가
  ): Promise<string> {
    const maxRetries = getIntEnv('LLM_MAX_RETRIES', 3);
    const baseDelay = getIntEnv('LLM_RETRY_DELAY_MS', 1000);
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const now = Date.now();
        const timeSinceLastCall = now - this.lastApiCallTime;
        
        if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
          const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
          this.logger.debug(`⏸️ Rate limiting (flash - ${callerInfo}): ${waitTime}ms 대기 중... (Session ID: ${this.currentSessionId || 'N/A'})`); // 💡 호출자 정보 로그에 추가
          await new Promise(resolve => setTimeout(resolve, waitTime));
        }
        this.lastApiCallTime = Date.now();
        
        const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite'; 
        const model = this.genAI.getGenerativeModel({ model: modelName, systemInstruction }); 
        this.logger.debug(`🤖 Gemini API 호출 시작 (단발성 - ${callerInfo}): ${modelName} (Session ID: ${this.currentSessionId || 'N/A'})`); // 💡 호출자 정보 로그에 추가
        if (systemInstruction) {
          this.logger.debug(`➡️ LLM 시스템 명령어: ${systemInstruction.substring(0, 200)}...`);
        }
        this.logger.debug(`➡️ LLM 입력 프롬프트: \n${prompt.substring(0, 500)}...`);
        
        const llmStartTime = Date.now();
        this.logger.debug('[LATENCY] (3) (callGemini) LLM API 호출 시작...');

        const result = await model.generateContent(prompt);
        
        const llmEndTime = Date.now();
        this.logger.debug(`[LATENCY] (3) (callGemini) LLM API 처리 시간: ${llmEndTime - llmStartTime}ms`);
        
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
      } catch (error: unknown) {
        this.logger.error(`❌ Gemini API 호출 실패 (Attempt ${attempt}/${maxRetries})`);
        const errorMessage = error instanceof Error ? error.message : String(error);
        this.logger.error(`에러: ${errorMessage}`);
        
        const errorStatus = (error as { status?: number })?.status;
        if (errorStatus === 400 || errorStatus === 401 || errorStatus === 403) {
          this.logger.error('Client error, not retrying');
          throw error;
        }
        
        if (attempt < maxRetries) {
          const delay = baseDelay * Math.pow(2, attempt - 1); // Exponential backoff
          this.logger.warn(`Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        } else {
          this.logger.error('Max retries reached, giving up');
          throw error;
        }
      }
    }
    
    throw new Error('Max retries exceeded');
  }

  async callGeminiWithHistory(
    sessionId: string,
    userMessage: string,
    config?: Partial<LLMConfig>,
    systemInstruction?: string,
    callerInfo: string = 'Unknown', // 💡 호출자 정보 파라미터 추가
  ): Promise<string> {
    // ... (이하 동일, 내용 생략) ...
    try {
      const now = Date.now();
      const timeSinceLastCall = now - this.lastApiCallTime;
      
      if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
        const waitTime = this.MIN_API_CALL_INTERVAL - timeSinceLastCall;
        this.logger.debug(`⏸️ Rate limiting (chat - ${callerInfo}): ${waitTime}ms 대기 중... (Session ID: ${sessionId})`); // 💡 호출자 정보 로그에 추가
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      this.lastApiCallTime = Date.now();
      const modelName = config?.model || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite';
      
      const model = this.genAI.getGenerativeModel({ 
        model: modelName,
        systemInstruction: systemInstruction, 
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

      const llmStartTime = Date.now();
      this.logger.debug('[LATENCY] (3) (callGeminiWithHistory) LLM API 호출 시작...');

      const result = await chat.sendMessage(userMessage);

      const llmEndTime = Date.now();
      this.logger.debug(`[LATENCY] (3) (callGeminiWithHistory) LLM API 처리 시간: ${llmEndTime - llmStartTime}ms`);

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
        parts: [{ text: `사용자 음성: ${userMessage}` }],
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
    } catch (error: unknown) {
      this.logger.error('❌ 대화 기반 Gemini API 호출 실패');
      this.logger.error(`세션 ID: ${sessionId}`);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`에러: ${errorMessage}`);
      if (error instanceof Error && error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      throw error;
    }
  }

  initializeConversation(sessionId: string, systemPrompt?: string): void {
    // ... (이하 동일, 내용 생략) ...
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
    // ... (이하 동일, 내용 생략) ...
    return this.conversationHistory.get(sessionId) || [];
  }

  clearConversation(sessionId: string): void {
    // ... (이하 동일, 내용 생략) ...
    this.conversationHistory.delete(sessionId);
    this.logger.debug(`🗑️ 대화 세션 삭제: ${sessionId}`);
  }

  getConversationTranscript(sessionId: string): string {
    // ... (이하 동일, 내용 생략) ...
    const history = this.conversationHistory.get(sessionId) || [];
    return history
      .map(msg => `[${msg.role === 'user' ? '사용자' : 'AI'}]: ${msg.parts[0]?.text || ''}`)
      .join('\n\n');
  }

  async generateDiary(
    request: DiaryGenerationRequest,
    callerInfo: string = 'Unknown', // 💡 호출자 정보 파라미터 추가
  ): Promise<DiaryGenerationResponse> {
    // ... (이하 동일, 내용 생략) ...
    let responseText: string | undefined;
    try {
      if (!request.emotionData || request.emotionData.length === 0) {
        this.logger.warn('감정 데이터가 없어 일기 생성을 건너킵니다.');
        return { todayDiary: '', advice: '', date: new Date(), emotionData: [] };
      }
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(request.emotionData, request.conversationTranscript);
      const dominantEmotion = request.emotionData.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          provider: 'gemini',
          model: process.env.LLM_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite', 
          temperature: getFloatEnv('LLM_DIARY_TEMPERATURE', 0.8),
          maxTokens: getIntEnv('LLM_DIARY_MAX_TOKENS', 2000),
        }, systemInstruction, callerInfo); // 💡 호출자 정보 전달
      } catch (llmError: unknown) {
        const errorMessage = llmError instanceof Error ? llmError.message : String(llmError);
        this.logger.error(`LLM 호출 실패 (generateDiary): ${errorMessage}`);
        throw llmError;
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
        this.logger.error(`JSON 파싱 실패 (generateDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
        throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다.');
      }
      // LLM이 반환한 JSON은 스키마가 보장되지 않는 외부 입력이므로 Partial로
      // 다뤄 누락 필드를 명시적으로 허용하고, 아래에서 기본값으로 채운다.
      const parsed = JSON.parse(jsonText) as Partial<DiaryGenerationResponse>;
      return {
        todayDiary: parsed.todayDiary || '',
        advice: parsed.advice || '',
        date: new Date(),
        emotionData: parsed.emotionData || [],
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`일기 생성 실패: ${errorMessage}`);
      if (responseText !== undefined) {
        this.logger.error(`JSON 파싱 실패 원시 응답: ${responseText.substring(0, 500)}...`);
      }
      throw error;
    }
  }

  async analyzeEmotions(
    emotions: { type: string; score: number }[],
    callerInfo: string = 'Unknown',
  ): Promise<EmotionAnalysisResult> {
    // ... (이하 동일, 내용 생략) ...
    let responseText: string | undefined;
    try {
      if (!emotions || emotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 LLM 감정 분석을 건너킵니다.');
        return {
          analysis: '',
          dominantEmotion: '',
          potentialCause: '',
        }; 
      }
      const prompt = DiaryPrompts.getEmotionAnalysisPrompt(emotions);
      const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      try {
        responseText = await this.callGemini(prompt, {
          model: process.env.LLM_EMOTION_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite',
        }, systemInstruction, callerInfo); // 💡 호출자 정보 전달
      } catch (llmError: unknown) {
        const errorMessage = llmError instanceof Error ? llmError.message : String(llmError);
        this.logger.error(`LLM 호출 실패 (analyzeEmotions): ${errorMessage}`);
        throw llmError;
      }
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
        this.logger.error(`JSON 파싱 실패 (analyzeEmotions). 원시 응답: ${responseText?.substring(0, 500)}...`);
        throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다.');
      }
      const parsed = JSON.parse(jsonText) as Partial<EmotionAnalysisResult>;
      return {
        analysis: parsed.analysis || '',
        dominantEmotion: parsed.dominantEmotion || '',
        potentialCause: parsed.potentialCause || '',
      };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`감정 분석 실패: ${errorMessage}`);
      if (responseText !== undefined) {
        this.logger.error(`JSON 파싱 실패 원시 응답: ${responseText.substring(0, 500)}...`);
      }
      throw error;
    }
  }
  
  private extractJson(text: string | undefined): string | null {
    // ... (이하 동일, 내용 생략) ...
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
    variables: CustomPromptVariables,
    config?: Partial<LLMConfig>,
  ): Promise<string> {
    // ... (이하 동일, 내용 생략) ...
    const prompt = DiaryPrompts.getCustomPrompt(template, variables);
    const newConfig = {
      ...config,
      model: config?.model || process.env.LLM_CUSTOM_PROMPT_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite',
    };
    return this.callGemini(prompt, newConfig);
  }

  async generateRealtimeDiaryStream(
    sessionId: string,
    emotions: { type: string; score: number }[],
    callerInfo: string = 'Unknown', // 💡 호출자 정보 파라미터 추가
  ): Promise<void> {
    // ... (이하 동일, 내용 생략) ...
    if (!emotions || emotions.length === 0) {
      this.logger.warn('감정 데이터가 없어 실시간 일기 생성을 건너킵니다.');
      return;
    }

    if (!this.videoGateway || !this.videoGateway.server) {
      this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateRealtimeDiaryStream)');
      return;
    }

    const history = this.conversationHistory.get(sessionId) || [];
    const lastUserUtterance = [...history]
      .reverse()
      .find(m => m.role === 'user' && typeof m.parts?.[0]?.text === 'string' && m.parts[0].text.startsWith('사용자 음성: '))?.parts?.[0]?.text
      ?.replace(/^사용자 음성:\s*/, '') || '';
      
    const emotionSummaryLine = emotions.map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`).join(', ');
    const dominantEmotion = emotions.sort((a, b) => b.score - a.score)[0].type;
    const systemInstruction = this.getSystemInstruction(dominantEmotion);
    const modelName = process.env.LLM_REALTIME_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite';
    const model = this.genAI.getGenerativeModel({ 
      model: modelName, 
      systemInstruction, 
    });

    this.logger.debug(`🤖 실시간 일기 스트림 생성 시작: ${sessionId} (모델: ${modelName})`);

    // --- 1차 호출: 일기 텍스트 스트리밍 (generateContentStream) ---
    try {
      this.logger.debug(`[LLMService] (Realtime Stream) 1차 호출 시작 (Session: ${sessionId}, API: generateContentStream)`); // 💡 API 종류 로그 추가
      const promptText = `실시간 대화 중입니다. 사용자의 최근 발화는 "${lastUserUtterance}"이고, 현재 감정은 ${emotionSummaryLine}입니다. 이 상황에 맞는 공감 일기를 작성해주세요. 응답은 오직 '일기 본문'만 포함해야 하며, 다른 어떠한 서론, 결론, 설명, 마크다운 형식이나 추가 텍스트도 포함해서는 안 됩니다.`;
      
      // 💡 [수정] _callGeminiStream 헬퍼 함수를 사용하여 Rate Limit 적용
      const resultStream = await this._callGeminiStream(
        model,
        promptText,
        'generateRealtimeDiaryStream_1차',
        sessionId,
      );
      
      this.videoGateway.server.to(sessionId).emit('diary-stream-start');
      
      for await (const chunk of resultStream.stream) {
        const chunkText = chunk.text();
        this.videoGateway.server.to(sessionId).emit('diary-stream-chunk', chunkText);
      }
      
      this.videoGateway.server.to(sessionId).emit('diary-stream-end');
      // 이전 [LATENCY] 로그는 _callGeminiStream 내부로 이동
      this.logger.debug(`[LLMService] (Realtime Stream) 1차 호출 완료 (Session: ${sessionId})`);
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`❌ 일기 텍스트 스트리밍 실패: ${errorMessage}`);
      this.videoGateway.server.to(sessionId).emit('diary-stream-error', { error: '일기 텍스트 생성 실패' });
      return;
    }

    // --- 💡 [추가] 1차 호출과 2차 호출 사이에 충분한 대기 시간 추가 ---
    const delayBeforeSecondCall = 5000; // 5초 대기
    this.logger.debug(`[LLMService] (Realtime Stream) 1차 호출 후 ${delayBeforeSecondCall}ms 대기 중... (Session: ${sessionId})`);
    await new Promise(resolve => setTimeout(resolve, delayBeforeSecondCall));
    // --- 💡 [추가 끝] ---

    // --- 2차 호출: 조언 및 감정 데이터 (JSON) (callGemini) ---
    try {
      this.logger.debug(`[LLMService] (Realtime Stream) 2차 호출 시작 (Session: ${sessionId}, API: callGemini)`); // 💡 API 종류 로그 추가
      const promptAdvice = `사용자의 최근 발화는 "${lastUserUtterance}"이고, 현재 감정은 ${emotionSummaryLine}입니다. 이 상황에 맞는 짧은 조언과 감정 데이터를 JSON 형식({"advice": "...", "emotionData": [...]})으로 작성해주세요. 응답은 오직 JSON 객체여야 합니다.`;
      
      const responseText = await this.callGemini(promptAdvice, {
        model: modelName,
        temperature: getFloatEnv('LLM_REALTIME_DIARY_TEMPERATURE', 0.8),
        maxTokens: 500,
      }, systemInstruction, 'generateRealtimeDiaryStream_2차'); // 💡 호출자 정보 전달

      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
        throw new Error('LLM 응답에서 유효한 JSON을 찾을 수 없습니다 (Advice).');
      }
      
      const parsed = JSON.parse(jsonText) as Partial<Pick<DiaryGenerationResponse, 'advice' | 'emotionData'>>;
      const analysisResult = {
        advice: parsed.advice || '괜찮아요, 잠시 쉬었다가 다시 이야기 나눠봐요.',
        emotionData: parsed.emotionData || [],
      };

      this.videoGateway.server.to(sessionId).emit('diary-analysis', analysisResult);
      this.logger.debug('[LATENCY] (4) (diary-analysis) 조언/감정 데이터 전송 완료.');

    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`❌ 조언/감정 데이터 생성 실패: ${errorMessage}`);
    }
  }


  // generateFinalDiary의 실패 경로들이 전부 `{todayDiary:'', ...}`을 조용히
  // return만 하고 소켓 emit이 없어서, 클라이언트는 'final-diary' 이벤트를
  // 영원히 못 받고 하염없이 대기하는 상태가 됐다(응답 자체는 성공 경로에서만
  // emit됐음). 실패 시에도 클라이언트가 알 수 있도록 별도 이벤트를 쏜다.
  private emitFinalDiaryError(sessionId: string, reason: string): void {
    if (this.videoGateway && this.videoGateway.server) {
      try {
        this.videoGateway.server.to(sessionId).emit('final-diary-error', { sessionId, error: reason });
      } catch (gatewayError: unknown) {
        const gatewayErrorMessage = gatewayError instanceof Error ? gatewayError.message : String(gatewayError);
        this.logger.warn(`최종 일기 실패 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayErrorMessage})`);
      }
    } else {
      this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateFinalDiary error path)');
    }
  }

  async generateFinalDiary(
    sessionId: string,
    allEmotions: { type: string; score: number }[],
    callerInfo: string = 'Unknown', // 💡 호출자 정보 파라미터 추가
  ): Promise<DiaryGenerationResponse> {
    let responseText: string | undefined;
    try {
      // 💡 [수정] KST 기준 '오늘' 날짜 객체 생성
      const today = new Date();

      if (!allEmotions || allEmotions.length === 0) {
        this.logger.warn('감정 데이터가 없어 최종 일기 생성을 건너킵니다.');
        this.clearConversation(sessionId);
        this.emitFinalDiaryError(sessionId, '분석된 감정 데이터가 없어 일기를 생성할 수 없습니다.');
        // 💡 [수정] string이 아닌 Date 객체 반환
        return { todayDiary: '', advice: '', date: today, emotionData: [] };
      }
      
      const conversationTranscript = this.getConversationTranscript(sessionId);
      const emotionSummary = this.summarizeEmotions(allEmotions);
      const prompt = DiaryPrompts.getFinalDiaryPrompt(emotionSummary, conversationTranscript);
      this.logger.debug(`📝 최종 일기 생성 시작: ${sessionId} (대화 내역: ${this.getConversationHistory(sessionId).length}개)`);
      const dominantEmotion = allEmotions.sort((a, b) => b.score - a.score)[0].type;
      const systemInstruction = this.getSystemInstruction(dominantEmotion);
      
      try {
        this.logger.debug(`[LLMService] (Final Diary) LLM 호출 시작 (Session: ${sessionId}, API: callGemini)`); // 💡 API 종류 로그 추가
        responseText = await this.callGemini(prompt, {
          provider: 'gemini',
          model: process.env.LLM_FINAL_DIARY_MODEL || process.env.LLM_FLASH_MODEL || 'gemini-2.5-flash-lite',
          temperature: getFloatEnv('LLM_FINAL_DIARY_TEMPERATURE', 0.7),
          maxTokens: getIntEnv('LLM_FINAL_DIARY_MAX_TOKENS', 1000),
        }, systemInstruction, 'generateFinalDiary'); // 💡 호출자 정보 전달
        this.logger.debug(`[LLMService] (Final Diary) LLM 호출 완료 (Session: ${sessionId})`);
        this.logger.debug(`[LLMService] LLM Raw Response Text: ${responseText?.substring(0, 1000)}`);
      } catch (llmError: unknown) {
        const errorMessage = llmError instanceof Error ? llmError.message : String(llmError);
        this.logger.error(`LLM 호출 실패 (generateFinalDiary): ${errorMessage}`);
        this.clearConversation(sessionId);
        this.emitFinalDiaryError(sessionId, 'AI 응답을 받아오지 못했습니다.');
        return { todayDiary: '', date: today, advice: '', emotionData: [] };
      }
      
      const jsonText = this.extractJson(responseText);
      if (!jsonText) {
        this.logger.error(`JSON 파싱 실패 (generateFinalDiary). 원시 응답: ${responseText?.substring(0, 500)}...`);
        this.clearConversation(sessionId);
        this.emitFinalDiaryError(sessionId, 'AI 응답 형식이 올바르지 않습니다.');
        // 💡 [수정] string이 아닌 Date 객체 반환
        return { todayDiary: '', date: today, advice: '', emotionData: [] };
      }
      this.logger.debug(`[LLMService] Extracted JSON Text: ${jsonText?.substring(0, 1000)}`);
      
      let parsed: Partial<DiaryGenerationResponse>;
      try {
        parsed = JSON.parse(jsonText) as Partial<DiaryGenerationResponse>;
        this.logger.debug(`[LLMService] Parsed LLM Response Object: ${JSON.stringify(parsed)}`);
      } catch (parseError: unknown) {
        const parseErrorMessage = parseError instanceof Error ? parseError.message : String(parseError);
        this.logger.error(`JSON 파싱 중 에러 발생 (generateFinalDiary): ${parseErrorMessage}`);
        this.logger.error(`파싱 시도 텍스트: ${jsonText.substring(0, 500)}...`);
        this.clearConversation(sessionId);
        this.emitFinalDiaryError(sessionId, 'AI 응답 형식이 올바르지 않습니다.');
        return { todayDiary: '', date: today, advice: '', emotionData: [] };
      }
      
      const result: DiaryGenerationResponse = {
        todayDiary: parsed.todayDiary || '오늘 하루 마무리하며 AI가 응답 생성에 실패했어요.',
        // 💡 [수정] string이 아닌 Date 객체 반환
        date: today,
        advice: parsed.advice || '푹 쉬고 내일 다시 만나요!',
        emotionData: parsed.emotionData || [],
      };
      
      this.logger.debug(`✅ 최종 일기 생성 완료: ${sessionId}`);
      this.clearConversation(sessionId);
      
      if (this.videoGateway && this.videoGateway.server) {
        try {
          this.videoGateway.server.to(sessionId).emit('final-diary', result);
        } catch (gatewayError: unknown) {
          const gatewayErrorMessage = gatewayError instanceof Error ? gatewayError.message : String(gatewayError);
          this.logger.warn(`최종 일기 emit 실패: VideoGateway 서버에 접근 중 오류 발생 (${gatewayErrorMessage})`);
        }
      } else {
        this.logger.warn('VideoGateway 서버 인스턴스 없어 emit 실패 (generateFinalDiary)');
      }
      return result;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`최종 일기 생성 중 예측 불가 에러: ${errorMessage}`);
      if (error instanceof Error && error.stack) {
        this.logger.error(`Stack: ${error.stack}`);
      }
      this.clearConversation(sessionId);
      this.emitFinalDiaryError(sessionId, '일기 생성 중 알 수 없는 오류가 발생했습니다.');
      return { todayDiary: '', date: new Date(), advice: '', emotionData: [] };
    }
  }

  private summarizeEmotions(allEmotions: { type: string; score: number }[]): { type: string; score: number }[] {
    // ... (이하 동일, 내용 생략) ...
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

  // 💡 Session ID를 로깅하기 위해 추가
  private currentSessionId: string | undefined;

  public setCurrentSessionId(sessionId: string): void {
    this.currentSessionId = sessionId;
  }
}
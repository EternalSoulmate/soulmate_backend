import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { LLMService } from './llm.service';
import { VideoGateway } from '../video/video.gateway';

describe('LLMService', () => {
  let service: LLMService;

  const mockConfigService = {
    get: jest.fn().mockReturnValue('fake-gemini-api-key'),
  };

  beforeAll(() => {
    // 재시도 백오프/레이트리밋 대기를 짧게 유지해 테스트를 빠르게 만든다.
    process.env.LLM_MIN_API_CALL_INTERVAL = '0';
    process.env.LLM_RETRY_DELAY_MS = '5';
    process.env.LLM_MAX_RETRIES = '3';
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockConfigService.get.mockReturnValue('fake-gemini-api-key');

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        LLMService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: VideoGateway, useValue: {} },
      ],
    }).compile();

    service = moduleRef.get(LLMService);
  });

  describe('constructor', () => {
    it('throws when GEMINI_API_KEY is not configured', async () => {
      mockConfigService.get.mockReturnValue(undefined);

      await expect(
        Test.createTestingModule({
          providers: [
            LLMService,
            { provide: ConfigService, useValue: mockConfigService },
            { provide: VideoGateway, useValue: {} },
          ],
        }).compile(),
      ).rejects.toThrow('Missing required environment variable: GEMINI_API_KEY');
    });
  });

  describe('getSystemInstruction', () => {
    it.each([
      ['ANGER', 'ANGRY'],
      ['SADNESS', 'SAD'],
      ['WOUND', 'SAD'],
      ['HAPPINESS', 'HAPPY'],
      ['ANXIETY', 'ANXIOUS'],
      ['PANIC', 'ANXIOUS'],
      ['NEUTRAL', 'NEUTRAL'],
    ])('returns an instruction mentioning the mood for %s', (emotion, expectedWord) => {
      const instruction = (service as any).getSystemInstruction(emotion);
      expect(instruction).toContain(expectedWord);
    });

    it('is case-insensitive', () => {
      const upper = (service as any).getSystemInstruction('ANGER');
      const lower = (service as any).getSystemInstruction('anger');
      expect(upper).toBe(lower);
    });

    it('falls back to a generic instruction for an unknown emotion', () => {
      const instruction = (service as any).getSystemInstruction('mystery');
      expect(instruction).toContain('mystery');
    });
  });

  describe('callGemini retry behavior', () => {
    it('retries on transient failure and returns the text on eventual success', async () => {
      const mockResponse = { text: () => 'generated diary text' };
      const mockGenerateContent = jest
        .fn()
        .mockRejectedValueOnce(new Error('transient failure'))
        .mockResolvedValueOnce({ response: mockResponse });
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: mockGenerateContent,
      });

      const result = await service.callGemini('prompt');

      expect(result).toBe('generated diary text');
      expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    });

    it('does not retry on a client error (4xx) and rethrows immediately', async () => {
      const clientError = Object.assign(new Error('bad request'), { status: 400 });
      const mockGenerateContent = jest.fn().mockRejectedValue(clientError);
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: mockGenerateContent,
      });

      await expect(service.callGemini('prompt')).rejects.toThrow('bad request');
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    });

    it('gives up after MAX_RETRIES and throws the last error', async () => {
      const mockGenerateContent = jest.fn().mockRejectedValue(new Error('persistent failure'));
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: mockGenerateContent,
      });

      await expect(service.callGemini('prompt')).rejects.toThrow('persistent failure');
      expect(mockGenerateContent).toHaveBeenCalledTimes(3); // LLM_MAX_RETRIES=3
    });

    it('throws when the Gemini response is empty', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({ response: null }),
      });

      await expect(service.callGemini('prompt')).rejects.toThrow('Gemini API 응답이 비어 있습니다');
    });

    it('throws when response.text() does not return a string', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({ response: { text: () => undefined } }),
      });

      await expect(service.callGemini('prompt')).rejects.toThrow('텍스트를 추출할 수 없습니다');
    });
  });

  describe('conversation history helpers', () => {
    it('initializeConversation seeds a greeting when given a system prompt', () => {
      service.initializeConversation('s1', 'system prompt');

      const history = service.getConversationHistory('s1');
      expect(history).toHaveLength(2);
      expect(history[0].role).toBe('user');
      expect(history[1].role).toBe('model');
    });

    it('initializeConversation starts an empty history without a system prompt', () => {
      service.initializeConversation('s1');

      expect(service.getConversationHistory('s1')).toEqual([]);
    });

    it('getConversationHistory returns an empty array for an unknown session', () => {
      expect(service.getConversationHistory('unknown')).toEqual([]);
    });

    it('clearConversation removes the session history', () => {
      service.initializeConversation('s1', 'hi');
      service.clearConversation('s1');

      expect(service.getConversationHistory('s1')).toEqual([]);
    });

    it('getConversationTranscript formats user/model turns in order', () => {
      service.initializeConversation('s1');
      (service as any).conversationHistory.set('s1', [
        { role: 'user', parts: [{ text: '안녕' }] },
        { role: 'model', parts: [{ text: '반가워요' }] },
      ]);

      const transcript = service.getConversationTranscript('s1');

      expect(transcript).toBe('[사용자]: 안녕\n\n[AI]: 반가워요');
    });
  });

  describe('callGeminiWithHistory', () => {
    it('sends the message with recent history and appends the exchange to conversationHistory', async () => {
      service.initializeConversation('s1');
      const mockSendMessage = jest.fn().mockResolvedValue({ response: { text: () => 'reply text' } });
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        startChat: jest.fn().mockReturnValue({ sendMessage: mockSendMessage }),
      });

      const result = await service.callGeminiWithHistory('s1', 'hello');

      expect(result).toBe('reply text');
      expect(service.getConversationHistory('s1')).toHaveLength(2);
    });

    it('throws when the response is empty', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        startChat: jest.fn().mockReturnValue({ sendMessage: jest.fn().mockResolvedValue({ response: null }) }),
      });

      await expect(service.callGeminiWithHistory('s1', 'hello')).rejects.toThrow('sendMessage');
    });
  });

  describe('generateDiary', () => {
    it('returns an empty diary without calling the LLM when there is no emotion data', async () => {
      const result = await service.generateDiary({ emotionData: [], conversationTranscript: '' } as never);

      expect(result.todayDiary).toBe('');
    });

    it('parses the LLM JSON response into a DiaryGenerationResponse', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({
          response: { text: () => '```json\n{"todayDiary":"오늘 기록","advice":"조언","emotionData":[]}\n```' },
        }),
      });

      const result = await service.generateDiary({
        emotionData: [{ type: 'happiness', score: 0.9, summary: 's', cause: 'c' }],
        conversationTranscript: 'hi',
      } as never);

      expect(result.todayDiary).toBe('오늘 기록');
      expect(result.advice).toBe('조언');
    });

    it('propagates the error when the LLM call fails', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockRejectedValue(Object.assign(new Error('quota exceeded'), { status: 429 })),
      });

      await expect(
        service.generateDiary({ emotionData: [{ type: 'happiness', score: 0.9 }], conversationTranscript: '' } as never),
      ).rejects.toThrow();
    });

    it('throws when the LLM response contains no extractable JSON', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({ response: { text: () => 'not json at all' } }),
      });

      await expect(
        service.generateDiary({ emotionData: [{ type: 'happiness', score: 0.9 }], conversationTranscript: '' } as never),
      ).rejects.toThrow('유효한 JSON을 찾을 수 없습니다');
    });
  });

  describe('analyzeEmotions', () => {
    it('returns an empty result without calling the LLM when there are no emotions', async () => {
      const result = await service.analyzeEmotions([]);

      expect(result).toEqual({ analysis: '', dominantEmotion: '', potentialCause: '' });
    });

    it('parses the LLM JSON response', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({
          response: { text: () => '{"analysis":"분석","dominantEmotion":"happiness","potentialCause":"원인"}' },
        }),
      });

      const result = await service.analyzeEmotions([{ type: 'happiness', score: 0.9 }]);

      expect(result).toEqual({ analysis: '분석', dominantEmotion: 'happiness', potentialCause: '원인' });
    });
  });

  describe('executeCustomPrompt', () => {
    it('renders the template and calls the LLM with the configured model', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({ response: { text: () => 'custom response' } }),
      });

      const result = await service.executeCustomPrompt('Hello {{name}}', { name: 'world' });

      expect(result).toBe('custom response');
    });
  });

  describe('generateFinalDiary', () => {
    // 회귀 테스트: 실패 경로들이 예외 없이 빈 todayDiary만 반환하고 소켓 emit이
    // 전혀 없어서, 클라이언트가 'final-diary' 이벤트를 영원히 못 받고 대기하던
    // 버그가 있었다. 실패 시 'final-diary-error'를 emit해야 한다.
    it('returns an empty diary, clears the conversation, and emits final-diary-error when there are no emotions', async () => {
      service.initializeConversation('s1', 'hi');
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };

      const result = await service.generateFinalDiary('s1', []);

      expect(result.todayDiary).toBe('');
      expect(service.getConversationHistory('s1')).toEqual([]);
      expect(to).toHaveBeenCalledWith('s1');
      expect(emit).toHaveBeenCalledWith('final-diary-error', expect.objectContaining({ sessionId: 's1' }));
    });

    it('returns a fallback diary, clears the conversation, and emits final-diary-error when the LLM call fails', async () => {
      service.initializeConversation('s1', 'hi');
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockRejectedValue(new Error('LLM down')),
      });
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };

      const result = await service.generateFinalDiary('s1', [{ type: 'sadness', score: 0.8 }]);

      expect(result.todayDiary).toBe('');
      expect(service.getConversationHistory('s1')).toEqual([]);
      expect(emit).toHaveBeenCalledWith('final-diary-error', expect.objectContaining({ sessionId: 's1' }));
    });

    it('parses a successful response, clears the conversation, and emits final-diary to the room', async () => {
      service.initializeConversation('s1', 'hi');
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({
          response: { text: () => '{"todayDiary":"최종 일기","advice":"조언","emotionData":[]}' },
        }),
      });
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };

      const result = await service.generateFinalDiary('s1', [{ type: 'happiness', score: 0.9 }]);

      expect(result.todayDiary).toBe('최종 일기');
      expect(to).toHaveBeenCalledWith('s1');
      expect(emit).toHaveBeenCalledWith('final-diary', result);
      expect(service.getConversationHistory('s1')).toEqual([]);
    });

    it('still returns the parsed diary when the VideoGateway server is unavailable', async () => {
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContent: jest.fn().mockResolvedValue({
          response: { text: () => '{"todayDiary":"최종 일기","advice":"조언","emotionData":[]}' },
        }),
      });
      (service as any).videoGateway.server = undefined;

      const result = await service.generateFinalDiary('s1', [{ type: 'happiness', score: 0.9 }]);

      expect(result.todayDiary).toBe('최종 일기');
    });
  });

  describe('generateRealtimeDiaryStream', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('does nothing when there are no emotions', async () => {
      const getGenerativeModel = jest.spyOn((service as any).genAI, 'getGenerativeModel');

      await service.generateRealtimeDiaryStream('s1', []);

      expect(getGenerativeModel).not.toHaveBeenCalled();
    });

    it('does nothing when the VideoGateway server is not yet available', async () => {
      (service as any).videoGateway.server = undefined;
      const getGenerativeModel = jest.spyOn((service as any).genAI, 'getGenerativeModel');

      await service.generateRealtimeDiaryStream('s1', [{ type: 'happiness', score: 0.9 }]);

      expect(getGenerativeModel).not.toHaveBeenCalled();
    });

    it('streams diary chunks then emits diary-analysis after the second call succeeds', async () => {
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };

      const chunks = [{ text: () => 'chunk-1' }, { text: () => 'chunk-2' }];
      async function* streamGen() {
        for (const chunk of chunks) yield chunk;
      }
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContentStream: jest.fn().mockResolvedValue({ stream: streamGen() }),
        generateContent: jest.fn().mockResolvedValue({
          response: { text: () => '{"advice":"조언","emotionData":[]}' },
        }),
      });

      const resultPromise = service.generateRealtimeDiaryStream('s1', [{ type: 'happiness', score: 0.9 }]);
      // 1차/2차 호출 사이의 5초 하드코딩 대기를 가짜 타이머로 건너뛴다.
      await jest.advanceTimersByTimeAsync(5000);
      await resultPromise;

      expect(to).toHaveBeenCalledWith('s1');
      expect(emit).toHaveBeenCalledWith('diary-stream-start');
      expect(emit).toHaveBeenCalledWith('diary-stream-chunk', 'chunk-1');
      expect(emit).toHaveBeenCalledWith('diary-stream-end');
      expect(emit).toHaveBeenCalledWith('diary-analysis', expect.objectContaining({ advice: '조언' }));
    });

    it('emits diary-stream-error and stops early when the first (streaming) call fails', async () => {
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContentStream: jest.fn().mockRejectedValue(new Error('stream failed')),
      });

      await service.generateRealtimeDiaryStream('s1', [{ type: 'happiness', score: 0.9 }]);

      expect(emit).toHaveBeenCalledWith('diary-stream-error', expect.any(Object));
      expect(emit).not.toHaveBeenCalledWith('diary-analysis', expect.anything());
    });

    it('swallows the error when only the second (advice) call fails — first call already succeeded', async () => {
      const emit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit });
      (service as any).videoGateway.server = { to };
      async function* streamGen() {
        yield { text: () => 'chunk' };
      }
      jest.spyOn((service as any).genAI, 'getGenerativeModel').mockReturnValue({
        generateContentStream: jest.fn().mockResolvedValue({ stream: streamGen() }),
        generateContent: jest.fn().mockRejectedValue(new Error('advice call failed')),
      });

      const resultPromise = service.generateRealtimeDiaryStream('s1', [{ type: 'happiness', score: 0.9 }]);
      // 1차/2차 사이 5초 대기 + 2차 callGemini() 내부의 재시도 백오프까지 전부
      // 가짜 타이머 위에 있으므로, 남은 타이머가 없어질 때까지 전부 흘려보낸다.
      await jest.runAllTimersAsync();
      await expect(resultPromise).resolves.toBeUndefined();

      expect(emit).toHaveBeenCalledWith('diary-stream-end');
      expect(emit).not.toHaveBeenCalledWith('diary-analysis', expect.anything());
    });
  });

  describe('setCurrentSessionId', () => {
    it('stores the session id for later log lines', () => {
      service.setCurrentSessionId('s1');

      expect((service as any).currentSessionId).toBe('s1');
    });
  });

  describe('throttleApiCall (rate-limiter concurrency regression)', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    // 회귀 테스트: 예전엔 "마지막 호출 시각 읽기 → 대기 → 갱신" 세 단계가
    // 호출마다 독립적이라, 동시에 두 번 호출하면 둘 다 같은(오래된)
    // lastApiCallTime을 보고 같은 대기시간을 계산한 뒤 거의 동시에 끝나버렸다
    // (스로틀링 무력화). 직렬화가 제대로 되면 두 번째 호출은 첫 번째가
    // lastApiCallTime을 갱신하고 락을 놓은 뒤에야 자기 차례의 대기를 시작하므로,
    // 두 완료 시각 사이에 최소 MIN_API_CALL_INTERVAL만큼의 간격이 있어야 한다.
    it('serializes concurrent calls instead of letting both compute the same wait time from a stale snapshot', async () => {
      jest.useFakeTimers();
      (service as any).MIN_API_CALL_INTERVAL = 1000;
      (service as any).lastApiCallTime = Date.now(); // "방금 막 호출함" 상태로 시작

      const completionTimes: number[] = [];
      const call = async () => {
        await (service as any).throttleApiCall();
        completionTimes.push(Date.now());
      };

      const p1 = call();
      const p2 = call(); // 거의 동시에(레이스 시나리오) 두 번째 호출

      await jest.advanceTimersByTimeAsync(2500);
      await Promise.all([p1, p2]);

      expect(completionTimes).toHaveLength(2);
      expect(completionTimes[1] - completionTimes[0]).toBeGreaterThanOrEqual(1000);
    });
  });
});

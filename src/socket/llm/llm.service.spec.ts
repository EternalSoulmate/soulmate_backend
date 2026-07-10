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
  });
});

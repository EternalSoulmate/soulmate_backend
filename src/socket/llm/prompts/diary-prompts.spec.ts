import { DiaryPrompts } from './diary-prompts';

describe('DiaryPrompts', () => {
  const emotionData = [
    { type: 'happiness', score: 0.8 },
    { type: 'sadness', score: 0.2 },
  ];

  describe('getDiaryGenerationPrompt', () => {
    it('includes the emotion summary and conversation transcript', () => {
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(emotionData, 'hello world');

      expect(prompt).toContain('happiness: 80%');
      expect(prompt).toContain('sadness: 20%');
      expect(prompt).toContain('hello world');
    });

    // 회귀 테스트: conversationTranscript가 없어도(undefined) 크래시하지 않아야 한다
    it('defaults the transcript to an empty string when omitted', () => {
      expect(() => DiaryPrompts.getDiaryGenerationPrompt(emotionData)).not.toThrow();
      const prompt = DiaryPrompts.getDiaryGenerationPrompt(emotionData);
      expect(prompt).not.toContain('undefined');
    });
  });

  describe('getEmotionAnalysisPrompt', () => {
    it('includes the emotion summary', () => {
      const prompt = DiaryPrompts.getEmotionAnalysisPrompt(emotionData);

      expect(prompt).toContain('happiness: 80%');
    });
  });

  describe('getCustomPrompt', () => {
    it('replaces all occurrences of a template variable', () => {
      const result = DiaryPrompts.getCustomPrompt('오늘 기분은 {mood}, 정말 {mood}입니다', {
        mood: '좋음',
      });

      expect(result).toBe('오늘 기분은 좋음, 정말 좋음입니다');
    });

    it('leaves unknown placeholders untouched', () => {
      const result = DiaryPrompts.getCustomPrompt('{known} and {unknown}', { known: 'A' });

      expect(result).toBe('A and {unknown}');
    });
  });

  describe('getRealtimeDiaryPrompt', () => {
    it('includes the last utterance and emotion summary', () => {
      const prompt = DiaryPrompts.getRealtimeDiaryPrompt('배고파요', emotionData);

      expect(prompt).toContain('배고파요');
      expect(prompt).toContain('happiness(80%)');
    });
  });

  describe('getFinalDiaryPrompt', () => {
    it('includes the emotion summary and full transcript', () => {
      const prompt = DiaryPrompts.getFinalDiaryPrompt(emotionData, 'full transcript here');

      expect(prompt).toContain('happiness: 80%');
      expect(prompt).toContain('full transcript here');
    });
  });
});

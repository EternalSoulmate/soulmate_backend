import { EmotionType } from '../../../common/databases/postgre/entity/diary.entity';

export class DiaryPrompts {
  // 감정 분석 프롬프트
  static getEmotionAnalysisPrompt(emotions: { type: string; score: number }[]): string {
    const emotionList = emotions
      .map(e => `${e.type}: ${(e.score * 100).toFixed(1)}%`)
      .join(', ');

    return `
다음은 사용자가 대화 중 보인 감정 데이터입니다:
${emotionList}

이 감정 데이터를 분석하여 다음 형식으로 JSON을 반환해주세요:
{
  "emotionSummary": [
    {
      "emotion": 1, // 1:HAPPY, 2:SURPRISED, 3:ANGRY, 4:SAD, 5:DISGUSTED, 6:HATE, 7:FEAR
      "summary": "감정에 대한 간단한 요약",
      "cause": "해당 감정의 원인 분석"
    }
  ]
}

주요 감정 2-3개만 선택하여 분석해주세요.
`;
  }

  // 일기 생성 프롬프트
  static getDiaryGenerationPrompt(
    emotionData: { type: string; score: number }[],
    conversationTranscript?: string
  ): string {
    const emotionList = emotionData
      .map(e => `${e.type}: ${(e.score * 100).toFixed(1)}%`)
      .join(', ');

    const conversationPart = conversationTranscript
      ? `\n대화 내용:\n${conversationTranscript}\n`
      : '';

    return `
당신은 공감 능력이 뛰어난 AI 일기 작성 도우미입니다.

사용자의 감정 데이터:
${emotionList}
${conversationPart}

위 정보를 바탕으로 따뜻하고 공감하는 톤으로 일기를 작성해주세요.
일기는 200-300자 정도의 길이로, 사용자의 하루를 요약하고 감정을 표현해주세요.

다음 JSON 형식으로 반환해주세요:
{
  "todayDiary": "오늘의 일기 내용",
  "advice": "사용자에게 전하는 따뜻한 조언",
  "emotionSummary": [
    {
      "emotion": 1,
      "summary": "감정 요약",
      "cause": "감정 원인"
    }
  ]
}
`;
  }

  // 맞춤형 프롬프트 (사용자 정의)
  static getCustomPrompt(template: string, variables: Record<string, any>): string {
    let prompt = template;
    
    // 변수 치환 {{variable}} -> value
    Object.keys(variables).forEach(key => {
      const regex = new RegExp(`{{${key}}}`, 'g');
      prompt = prompt.replace(regex, variables[key]);
    });
    
    return prompt;
  }

  // 감정별 조언 프롬프트
  static getAdvicePrompt(dominantEmotion: string): string {
    const emotionAdvice = {
      happy: '기쁨을 느끼는 순간들을 소중히 간직하세요',
      sad: '슬픔도 삶의 일부입니다. 천천히 회복해가세요',
      angry: '화가 나는 상황이었군요. 깊은 호흡으로 마음을 진정시켜보세요',
      excited: '설레는 마음이 느껴집니다. 이 에너지를 잘 활용해보세요',
      neutral: '평온한 하루를 보내셨네요',
    };

    return `
사용자의 주된 감정: ${dominantEmotion}

${emotionAdvice[dominantEmotion] || '오늘 하루도 수고하셨습니다'}

위 감정 상태에 맞춰 50-100자 정도의 따뜻하고 공감하는 조언을 작성해주세요.
`;
  }

  // 실시간 감정 응답 프롬프트 (영상 스트림 중) - 일기 형태 반환
  static getRealtimeEmotionResponsePrompt(emotions: { type: string; score: number }[]): string {
    const topEmotion = emotions[0]; // 가장 높은 감정
    const emotionList = emotions
      .slice(0, 3) // 상위 3개만
      .map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`)
      .join(', ');

    return `
당신은 공감 능력이 뛰어난 AI 친구입니다.
사용자가 영상 통화 중이며, 현재 감정 상태는 다음과 같습니다:
${emotionList}

가장 우세한 감정: ${topEmotion.type} (${(topEmotion.score * 100).toFixed(0)}%)

이 감정 상태에 대해 짧고 따뜻한 실시간 일기를 작성해주세요.

다음 JSON 형식으로 반환해주세요:
{
  "todayDiary": "현재 감정 상태를 반영한 짧은 일기 (50-100자)",
  "advice": "따뜻한 조언 (30-50자)",
  "emotionData": [
    {
      "emotion": 1, // 1:HAPPY, 2:SURPRISED, 3:ANGRY, 4:SAD, 5:DISGUSTED, 6:HATE, 7:FEAR
      "summary": "감정에 대한 간단한 요약",
      "cause": "해당 감정의 원인 추측"
    }
  ]
}

주요 감정 1-2개만 선택하여 emotionData에 포함해주세요.
`;
  }

  // 최종 일기 생성 프롬프트 (세션 종료 시, 전체 대화 기반)
  static getFinalDiaryPrompt(
    emotionSummary: { type: string; score: number }[],
    conversationTranscript: string
  ): string {
    const emotionList = emotionSummary
      .slice(0, 5) // 상위 5개
      .map(e => `${e.type}(${(e.score * 100).toFixed(0)}%)`)
      .join(', ');

    return `
당신은 공감 능력이 뛰어난 AI 일기 작성 도우미입니다.
사용자와의 영상 통화가 종료되었고, 이제 오늘 하루를 정리하는 최종 일기를 작성할 차례입니다.

전체 세션 동안의 감정 데이터 요약:
${emotionList}

대화 내역:
${conversationTranscript}

위 정보를 바탕으로 오늘 하루를 따뜻하게 정리하는 일기를 작성해주세요.
- 일기는 200-300자 정도
- 대화 내용과 감정 변화를 반영
- 공감하고 격려하는 톤

다음 JSON 형식으로 반환해주세요:
{
  "todayDiary": "오늘 하루를 정리한 일기 (200-300자)",
  "advice": "따뜻한 조언과 격려 (50-100자)",
  "emotionData": [
    {
      "emotion": 1, // 1:HAPPY, 2:SURPRISED, 3:ANGRY, 4:SAD, 5:DISGUSTED, 6:HATE, 7:FEAR
      "summary": "감정에 대한 요약",
      "cause": "감정의 원인"
    }
  ]
}

주요 감정 2-3개를 선택하여 emotionData에 포함해주세요.
`;
  }
}
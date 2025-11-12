import { DiaryGenerationRequest } from '../type/llm.types'; // 경로는 실제 프로젝트에 맞게 수정하세요

/**
 * LLM에 전달할 프롬프트 문자열을 생성하는 서비스입니다.
 * 이 서비스는 API 호출이나 비즈니스 로직을 포함하지 않고,
 * 순수하게 텍스트를 조합하는 역할만 담당합니다.
 */
export class DiaryPrompts {
  /**
   * (사용 중단 가능성 있음) '오늘의 일기' 생성용 프롬프트를 반환합니다.
   * @param emotionData - 감정 데이터 배열
   * @param conversationTranscript - 전체 대화록
   * @returns {string} LLM에 전달될 프롬프트 문자열
   */
  static getDiaryGenerationPrompt(
    emotionData: { type: string; score: number }[],
    conversationTranscript: string,
  ): string {
    const emotionSummary = emotionData
      .map((e) => `${e.type}: ${(e.score * 100).toFixed(0)}%`)
      .join(', ');

    // 기존 DiaryPrompts.getDiaryGenerationPrompt의 로직을 그대로 가져옴
    return `
      다음은 사용자와의 대화 기록 및 감정 분석 데이터입니다.
      이를 바탕으로 사용자를 공감하고 위로하는 따뜻한 어조의 일기와 조언을 작성해주세요.
      
      [감정 요약]
      ${emotionSummary}
      
      [대화 기록]
      ${conversationTranscript}
      
      [요청]
      100자로 제한하여 응답해주세요.
      아래 JSON 형식을 "반드시" 준수하여 응답해주세요.
      {
        "todayDiary": "오늘 하루를 요약하는 공감 일기...",
        "advice": "감정 상태에 기반한 짧은 조언...",
        "emotionData": ${JSON.stringify(emotionData)}
      }
    `;
  }

  /**
   * 감정 데이터 분석용 프롬프트를 반환합니다.
   * @param emotions - 감정 데이터 배열
   * @returns {string} LLM에 전달될 프롬프트 문자열
   */
  static getEmotionAnalysisPrompt(
    emotions: { type: string; score: number }[],
  ): string {
    const emotionSummary = emotions
      .map((e) => `${e.type}: ${(e.score * 100).toFixed(0)}%`)
      .join(', ');

    // 기존 DiaryPrompts.getEmotionAnalysisPrompt의 로직을 그대로 가져옴
    return `
      다음은 사용자의 감정 데이터입니다. 이 감정들의 연관성을 분석하고,
      현재 사용자의 심리 상태를 추론하여 JSON 형식으로 반환해주세요.
      
      [감정 데이터]
      ${emotionSummary}
      
      [요청]
      {
        "analysis": "감정 데이터에 대한 심층 분석...",
        "dominantEmotion": "가장 두드러진 감정",
        "potentialCause": "예상되는 감정의 원인 (대화 기반 추론)"
      }
    `;
  }

  /**
   * (어드민/테스트용) 커스텀 프롬프트 템플릿을 처리합니다.
   * @param template - 변수가 포함된 템플릿 (e.g., "오늘 기분은 {mood}")
   * @param variables - 템플릿에 주입할 값 (e.g., { mood: "좋음" })
   * @returns {string} 완성된 프롬프트 문자열
   */
  static getCustomPrompt(
    template: string,
    variables: Record<string, any>,
  ): string {
    // 기존 DiaryPrompts.getCustomPrompt의 로직을 그대로 가져옴
    let prompt = template;
    for (const key in variables) {
      prompt = prompt.replace(new RegExp(`\\{${key}\\}`, 'g'), variables[key]);
    }
    return prompt;
  }

  /**
   * 실시간 일기 생성용 프롬프트를 반환합니다.
   * @param lastUserUtterance - 사용자의 마지막 발화
   * @param emotions - 현재 감정 데이터
   * @returns {string} LLM에 전달될 프롬프트 문자열
   */
  static getRealtimeDiaryPrompt(
    lastUserUtterance: string,
    emotions: { type: string; score: number }[],
  ): string {
    const emotionSummaryLine = emotions
      .map((e) => `${e.type}(${(e.score * 100).toFixed(0)}%)`)
      .join(', ');

    // 기존 LLMService에서 하드코딩된 프롬프트를 이곳으로 이동
    return `실시간 대화 중입니다. 사용자의 최근 발화는 \"${lastUserUtterance}\"이고, 현재 감정은 ${emotionSummaryLine}입니다. 이 상황에 맞는 짧은 공감 일기와 조언을 JSON 형식({\"todayDiary\": \"...\", \"advice\": \"...\", \"emotionData\": [...]})으로 작성해주세요. 응답은 오직 JSON 객체여야 하며, 다른 어떠한 서론, 결론, 설명, 마크다운 형식이나 추가 텍스트도 포함해서는 안 됩니다.`;
  }

  /**
   * 최종 일기 생성용 프롬프트를 반환합니다.
   * @param emotionSummary - 세션 전체의 요약된 감정
   * @param conversationTranscript - 전체 대화록
   * @returns {string} LLM에 전달될 프롬프트 문자열
   */
  static getFinalDiaryPrompt(
    emotionSummary: { type: string; score: number }[],
    conversationTranscript: string,
  ): string {
    const emotionSummaryText = emotionSummary
      .map((e) => `${e.type}: ${(e.score * 100).toFixed(0)}%`)
      .join(', ');
    //
    // 기존 DiaryPrompts.getFinalDiaryPrompt의 로직을 그대로 가져옴
    return `
      오늘 하루 대화가 종료되었습니다.
      다음은 사용자와의 전체 대화 기록 및 대화 전반의 평균 감정 분석입니다.
      
      [평균 감정 요약]
      ${emotionSummaryText}
      
      [전체 대화 기록]
      ${conversationTranscript}
      
      [요청]
      오늘 하루를 총정리하는 공감 일기와 따뜻한 조언을 작성해주세요.
      응답은 오직 JSON 객체로만 구성되어야 하며, 다른 어떠한 서론, 결론, 설명, 마크다운 형식, 추가 텍스트 또는 비 JSON 내용도 포함해서는 안 됩니다.
      그렇지 않으면 백앤드 서버가 작동하지 않습니다.
      
      emotionData 배열의 각 객체는 다음 필드를 반드시 포함해야 합니다:
      - "emotion": 람다에서 분석된 감정의 타입 (예: happiness, sadness, wound, anger, anxiety, neutral, panic). 이 필드는 람다의 'type'을 그대로 사용합니다.
      - "score": 람다에서 분석된 감정의 점수 (0-100 사이의 숫자). 이 필드는 람다의 'score'를 그대로 0-100 범위의 정수로 변환하여 사용합니다.
      - "summary": 해당 감정이 오늘 하루 대화에 어떻게 나타났는지에 대한 LLM의 짧은 요약 (한국어, 20자 이내, 필수). 비워둘 수 없습니다.
      - "cause": 해당 감정의 주요 원인 또는 대화 속 구체적인 상황을 한국어로 30자 이내로 작성 (필수). 비워둘 수 없습니다.

      예시 JSON 형식:
      {
        "todayDiary": "오늘 하루를 총정리하는 최종 일기...",
        "advice": "대화 전체 내용을 바탕으로 한 따뜻한 조언...",
        "emotionData": [
          {
            "emotion": "wound",
            "score": 92,
            "summary": "마음속 깊은 상처로 인해 힘든 하루였습니다.",
            "cause": "택배 업무에 대한 칭찬 요청과 스스로를 잘하고 있는지에 대한 고민 때문입니다."
          },
          {
            "emotion": "sadness",
            "score": 5,
            "summary": "작은 슬픔이 마음 한구석에 자리했습니다.",
            "cause": "본인의 상황에 대한 불확실성에서 비롯된 감정입니다."
          }
        ]
      }
    `;
  }
}
# video_processor.py
import cv2
import numpy as np
from datetime import datetime, timezone
from typing import Dict, List
from emotion_inference import EmotionInferenceProcessor
import config # config.py에서 설정 가져오기

EmotionData = Dict[str, float]
FrameResult = Dict[str, str | List[EmotionData]]

def process_video(local_video_path: str, processor: EmotionInferenceProcessor) -> Dict[str, List[EmotionData] | List[FrameResult]]:
    """
    비디오 파일을 열고, 프레임별 추론을 수행한 뒤,
    요약(summary)과 프레임(frames) 결과를 딕셔너리로 반환합니다.
    """
    cap = cv2.VideoCapture(local_video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Failed to open video file: {local_video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    # fps가 0은 아니지만 낮은 값(컨테이너 메타데이터 이슈 등)이면
    # int(fps * FRAME_INTERVAL_SEC)가 0이 될 수 있고, 그러면 아래
    # frame_count % frame_interval에서 ZeroDivisionError로 전체 분석이 죽는다.
    frame_interval = max(1, int(fps * config.FRAME_INTERVAL_SEC))
    frame_count = 0

    frame_results: List[FrameResult] = []
    emotion_accumulator = {}

    print(f"🚀 추론 시작 (간격: {config.FRAME_INTERVAL_SEC}초 / {frame_interval}프레임)")

    while True:
        ret, frame = cap.read()
        if not ret:
            break # 비디오 끝

        frame_count += 1
        if frame_count % frame_interval != 0:
            continue

        # 추론 위임 (emotion_inference.py)
        dominant_emotion, emotions_list = processor.process_frame(frame)
        timestamp_iso = datetime.now(timezone.utc).isoformat(timespec="milliseconds")

        for emo in emotions_list:
            emotion_accumulator.setdefault(emo["type"], []).append(emo["score"])

        frame_results.append({
            "timestamp": timestamp_iso,
            "emotions": emotions_list
        })

    cap.release()
    print(f"🏁 추론 완료. 총 {len(frame_results)}개 프레임 처리.")

    # --- 평균 감정 비율 계산 ---
    avg_emotions = []
    if not emotion_accumulator:
         print("⚠️ 감지된 얼굴/감정이 없어 요약 정보가 없습니다.")
    else:
        for emotion, scores in emotion_accumulator.items():
            avg_emotions.append({
                "type": emotion,
                "avg_score": round(np.mean(scores), 3)
            })
        avg_emotions.sort(key=lambda x: x["avg_score"], reverse=True)
    
    top3_emotions = avg_emotions[:3]
    
    # 결과 딕셔너리 반환
    return {
        "summary": top3_emotions,
        "frames": frame_results
    }
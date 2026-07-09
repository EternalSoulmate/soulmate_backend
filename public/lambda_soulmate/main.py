# main.py
import warnings
import json
import os
import cv2
import numpy as np
from datetime import datetime, timezone
from typing import Dict, Any, List
from dotenv import load_dotenv

# 로컬 모듈 임포트
from s3_processor import download_file_from_s3, upload_json_to_s3, download_file_from_url
from emotion_inference import EmotionInferenceProcessor
import config

warnings.filterwarnings('ignore')
load_dotenv()

# ------------------------------
# 환경 변수
# ------------------------------
S3_MODEL_BUCKET = os.getenv('S3_MODEL_BUCKET_NAME', 'bucket-soulmate')  # 오타 수정: buket -> bucket
S3_MODEL_KEY = 'pth/best_model.pth'  # 모델 파일 경로
LOCAL_MODEL_PATH = '/tmp/best_model.pth'  # Lambda 내 임시 저장 경로
FRAME_INTERVAL_SEC = 5  # 5초마다 추론
OUTPUT_BUCKET = os.getenv('S3_RESULT_BUCKET', S3_MODEL_BUCKET)
RESULT_PREFIX = "results/"


# ------------------------------
# Lambda Entry Point
# ------------------------------
def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """
    Lambda entrypoint:
    POST 요청을 받아 영상 URL을 전달받아 감정 추론 수행
    요청 예시:
      { "videoUrl": "s3://bucket/video/session/segment_1.webm" }
    """

    try:
        # --- Step 1. 요청 파싱 ---
        print("📩 Incoming event:", event)

        # API Gateway 형태 (body에 문자열이 들어올 때)
        if "body" in event:
            body = event["body"]
            # body가 JSON 문자열인지 확인
            if isinstance(body, str):
                try:
                    data = json.loads(body)
                except json.JSONDecodeError:
                    # body가 {"videoUrl": "s3://..."} 형태가 아닌 경우, 단일 문자열로 처리
                    data = {"videoUrl": body.strip('"')}
            else:
                data = body
        else:
            data = event

        # videoUrl 확인
        video_s3_url = data.get("videoUrl")
        if not video_s3_url or not isinstance(video_s3_url, str):
            raise ValueError("Invalid or missing 'videoUrl' in request body.")

        if video_s3_url.startswith("s3://"):
            parts = video_s3_url.replace("s3://", "").split("/", 1)
            video_bucket_name = parts[0]
            video_key = parts[1]
            LOCAL_VIDEO_PATH = f"/tmp/{os.path.basename(video_key)}"
            download_file_from_s3(video_bucket_name, video_key, LOCAL_VIDEO_PATH)
        else:
            LOCAL_VIDEO_PATH = f"/tmp/{os.path.basename(video_s3_url)}"
            download_file_from_url(video_s3_url, LOCAL_VIDEO_PATH)
        
        # 모델 초기화 (config.py의 설정 사용)
        processor = EmotionInferenceProcessor(
            emotion_model_path=config.LOCAL_EMOTION_MODEL_PATH,
            scrfd_model_path=config.LOCAL_SCRFD_MODEL_PATH
        )

        local_video_path = LOCAL_VIDEO_PATH
        cap = cv2.VideoCapture(local_video_path)
        if not cap.isOpened():
            raise RuntimeError("Failed to open video file after download.")

        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        frame_interval = int(fps * FRAME_INTERVAL_SEC)
        frame_count = 0

        # 결과 저장 리스트
        frame_results: List[Dict[str, Any]] = []
        emotion_accumulator = {}

        # --- Step 4. 추론 루프 ---
        while True:
            ret, frame = cap.read()
            if not ret:
                break

            frame_count += 1
            if frame_count % frame_interval != 0:
                continue

            dominant_emotion, emotions_list = processor.process_frame(frame)
            timestamp_iso = datetime.now(timezone.utc).isoformat(timespec="milliseconds")

            # 감정 누적 평균 계산용
            for emo in emotions_list:
                emotion_accumulator.setdefault(emo["type"], []).append(emo["score"])

            frame_results.append({
                "timestamp": timestamp_iso,
                "emotions": emotions_list
            })

        cap.release()

        # --- Step 5. 평균 감정 비율 계산 ---
        avg_emotions = []
        for emotion, scores in emotion_accumulator.items():
            avg_emotions.append({
                "type": emotion,
                "avg_score": round(np.mean(scores), 3)
            })
        avg_emotions.sort(key=lambda x: x["avg_score"], reverse=True)
        top3_emotions = avg_emotions[:3]

        # --- Step 6. 결과 업로드 ---
        result_payload = {
            "video": video_s3_url,
            "summary": top3_emotions,
            "frames": frame_results,
            "processed_at": datetime.now(timezone.utc).isoformat()
        }

        result_key = f"{RESULT_PREFIX}{os.path.basename(video_key)}_result.json"
        result_s3_url = upload_json_to_s3(OUTPUT_BUCKET, result_key, result_payload)

        print(f"✅ Upload complete: {result_s3_url}")

        # --- Step 7. 응답 반환 ---
        return {
            "statusCode": 200,
            "body": json.dumps({
                "result_url": result_s3_url,
                "summary": top3_emotions
            })
        }

    except Exception as e:
        print(f"❌ Error: {e}")
        return {
            "statusCode": 500,
            "body": json.dumps({"error": str(e)})
        }

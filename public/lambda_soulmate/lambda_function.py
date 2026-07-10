import os
import urllib.parse
from datetime import datetime, timezone
from typing import Dict, Optional
import json 
import sys 

# 분리된 모듈 임포트
import config
from s3_processor import download_file_from_s3, upload_json_to_s3, download_file_from_url
from emotion_inference import EmotionInferenceProcessor 
from video_processor import process_video

def lambda_handler(event: Dict[str, Optional[str]], context: Optional[object]) -> Dict[str, str]:
    """
    Lambda entrypoint:
    [최종 수정] API Gateway '비-프록시' 통합을 위해 '알맹이' JSON을 반환
    """
    print("--- Lambda Invocation Start ---")
    sys.stdout.flush() 

    video_key = "external_file" 
    local_video_path = None 

    try:
        # --- Step 1. 요청 파싱 ---
        print("📩 Incoming event:", json.dumps(event, indent=2))
        sys.stdout.flush()

        # [수정] 비-프록시 모드에서는 event 자체가 '알맹이'일 수 있습니다.
        if 'videoUrl' not in event:
             # 만약 'body'에 JSON 문자열이 통째로 들어오는 경우
             # (API Gateway 매핑 템플릿을 $input.body로 설정한 경우)
             if 'body' in event and isinstance(event['body'], str):
                 try:
                     request_body = json.loads(event['body'])
                 except json.JSONDecodeError as decode_error:
                     # 이전엔 여기서 잡히지 않은 JSONDecodeError가 그대로 터져서
                     # 아래 except ValueError/Exception 분기가 의도한
                     # "잘못된 요청" 메시지 대신 원인 불명의 스택트레이스를 반환했다.
                     raise ValueError(f"'body'가 유효한 JSON이 아닙니다: {decode_error}") from decode_error
                 video_url_input = request_body.get('videoUrl')
             else:
                 # 표준 비-프록시 호출 (event가 이미 { "videoUrl": "..." } 형태)
                 video_url_input = event.get('videoUrl')
        else:
            video_url_input = event.get('videoUrl')


        print(f"Video URL received: {video_url_input}")
        sys.stdout.flush()

        if not video_url_input:
            raise ValueError("Invalid or missing 'videoUrl' in request body.")

        # --- Step 2. 비디오 다운로드 ---
        if video_url_input.startswith("s3://"):
            parts = video_url_input.replace("s3://", "").split("/", 1)
            video_bucket_name = parts[0]
            video_key = parts[1] 
            video_filename = os.path.basename(video_key)
            local_video_path = f"{config.LOCAL_VIDEO_DIR}/{video_filename}"
            print(f"⬇️ {video_url_input} 다운로드 시작 (S3 모드)...")
            sys.stdout.flush()
            download_file_from_s3(video_bucket_name, video_key, local_video_path)

        else:
            parsed_url = urllib.parse.urlparse(video_url_input)
            file_name_with_ext = os.path.basename(parsed_url.path)
            video_key = f"external/{file_name_with_ext}" 
            video_filename = file_name_with_ext
            local_video_path = f"{config.LOCAL_VIDEO_DIR}/{video_filename}"
            print(f"⬇️ {video_url_input} 다운로드 시작 (외부 URL 모드)...")
            sys.stdout.flush()
            download_file_from_url(video_url_input, local_video_path)

        print(f"✅ 비디오 다운로드 완료: {local_video_path}")
        sys.stdout.flush()

        # --- Step 3. AI 모델 다운로드 (이미 있으면 건너뜀) ---
        # 📍 [수정] 모델이 /tmp에 이미 존재하면 다운로드를 건너뛰도록 수정
        if not os.path.exists(config.LOCAL_EMOTION_MODEL_PATH) or not os.path.exists(config.LOCAL_SCRFD_MODEL_PATH):
            print(f"⬇️ AI 모델 (ONNX) 2개 다운로드 시작... (Warm start 실패)")
            sys.stdout.flush()
            download_file_from_s3(config.S3_MODEL_BUCKET, config.S3_EMOTION_MODEL_KEY, config.LOCAL_EMOTION_MODEL_PATH)
            download_file_from_s3(config.S3_MODEL_BUCKET, config.S3_SCRFD_MODEL_KEY, config.LOCAL_SCRFD_MODEL_PATH)
            print(f"✅ 모든 모델 다운로드 완료: {config.LOCAL_EMOTION_MODEL_PATH}, {config.LOCAL_SCRFD_MODEL_PATH}")
            sys.stdout.flush()
        else:
            print(f"✅ 모델이 이미 존재합니다 (Warm start). 다운로드 건너뜀.")
            sys.stdout.flush()


        # --- Step 4. 추론기 초기화 ---
        print("⚙️ 추론기 초기화 시작...")
        sys.stdout.flush()
        # (참고: 추론기 자체도 전역 변수로 빼면 더 빠르지만, 일단은 모델 다운로드만 수정)
        processor = EmotionInferenceProcessor(
            emotion_model_path=config.LOCAL_EMOTION_MODEL_PATH,
            scrfd_model_path=config.LOCAL_SCRFD_MODEL_PATH
        )
        print("✅ 추론기 초기화 완료.")
        sys.stdout.flush()

        # --- Step 5. 비디오 처리 및 추론 실행 ---
        print(f"🎥 비디오 처리 및 추론 실행 시작: {local_video_path}")
        sys.stdout.flush()
        analysis_result = process_video(local_video_path, processor)
        print("✅ 비디오 처리 및 추론 실행 완료.")
        sys.stdout.flush()

        # --- Step 6. 결과 S3 업로드 ---
        result_payload = {
            "video": video_url_input,
            "summary": analysis_result["summary"],
            "frames": analysis_result["frames"],
            "processed_at": datetime.now(timezone.utc).isoformat()
        }
        
        base_key = os.path.splitext(video_key)[0]
        result_filename = f"{os.path.basename(base_key)}_result.json"
        result_key = f"{config.RESULT_PREFIX}{result_filename}"

        result_s3_url = upload_json_to_s3(config.OUTPUT_BUCKET, result_key, result_payload)
        print(f"✅ 결과 업로드 완료: {result_s3_url}")

        # --- Step 7. [최종 수정] 성공 응답 반환 (알맹이) ---
        backend_response_body = {
            "result_url": result_s3_url,
            "summary": analysis_result["summary"]
        }
        
        print("✅ 추론 및 S3 업로드 완료. 백엔드 응답(알맹이) 반환.")
        sys.stdout.flush()
        
        # [수정] utils.format_response() 포장지를 쓰지 않고
        # 딕셔너리(알맹이)를 직접 반환합니다.
        return backend_response_body

    except ValueError as ve: 
        print(f"❌ Client Error in Lambda: {ve}")
        sys.stdout.flush()
        # [수정] 비-프록시 환경에서는 오류를 직접 raise
        raise Exception(f"ValueError: {ve}")
        
    except Exception as e:
        print(f"❌ Server Error in Lambda: {e}")
        sys.stdout.flush()
        # [수정] 비-프록시 환경에서는 오류를 직접 raise
        raise Exception(f"ServerError: {e}")

    finally:
        # [통합] 비디오 + 모델 2개 정리
        print("--- Lambda Invocation End ---")
        
        # 비디오 파일은 매번 바뀌므로 항상 삭제
        if local_video_path and os.path.exists(local_video_path):
            os.remove(local_video_path)
            print(f"🧹 Cleaned up temporary file: {local_video_path}")
            
        # 📍 [수정] 모델 파일은 재사용을 위해 절대 삭제하지 않습니다.
        # if os.path.exists(config.LOCAL_EMOTION_MODEL_PATH):
        #     os.remove(config.LOCAL_EMOTION_MODEL_PATH)
        #     print(f"🧹 Cleaned up model: {config.LOCAL_EMOTION_MODEL_PATH}")
            
        # if os.path.exists(config.LOCAL_SCRFD_MODEL_PATH):
        #     os.remove(config.LOCAL_SCRFD_MODEL_PATH)
        #     print(f"🧹 Cleaned up model: {config.LOCAL_SCRFD_MODEL_PATH}")
            
        sys.stdout.flush()
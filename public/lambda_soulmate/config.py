# ----------------------------------------------
# config.py (수정본)
# ----------------------------------------------
import os

# 로컬 디버깅 여부 플래그
IS_LOCAL_DEBUG = os.getenv('IS_LOCAL_DEBUG', 'False').lower() == 'true'

# --- 1. S3 버킷 설정 ---
# (주의!) 'buket-soulmate' 오타가 맞는지 확인하세요. 'bucket-soulmate'일 수 있습니다.
S3_MODEL_BUCKET = os.getenv('S3_MODEL_BUCKET_NAME', 'buket-soulmate')

# --- 2. S3 모델 '파일' 경로 ---
# 
# [수정] 
# 'S3_MODEL_KEY' 대신 lambda_function.py가 요구하는
# 'S3_EMOTION_MODEL_KEY'와 'S3_SCRFD_MODEL_KEY'를 사용해야 합니다.
# 
# 님의 기존 파일명(pth/best_model.pth, /pth/scrfd.onnx)을 기반으로 추정했습니다.
# S3에 있는 실제 전체 경로로 수정하세요.

S3_EMOTION_MODEL_KEY = "pth/ResEmoteNet.onnx" 
S3_SCRFD_MODEL_KEY = "pth/scrfd.onnx"

# --- 3. Lambda 임시 저장소 경로 ---
# 
# [수정] 
# 'LOCAL_MODEL_PATH' 대신 lambda_function.py가 요구하는
# 'LOCAL_EMOTION_MODEL_PATH'를 사용해야 합니다.

if IS_LOCAL_DEBUG:
    # 로컬 환경에서 현재 작업 디렉토리 내의 'tmp' 폴더 사용
    LOCAL_BASE_DIR = os.path.join(os.getcwd(), "tmp")
    os.makedirs(LOCAL_BASE_DIR, exist_ok=True)
    LOCAL_VIDEO_DIR = LOCAL_BASE_DIR
    LOCAL_EMOTION_MODEL_PATH = os.path.join(LOCAL_BASE_DIR, "ResEmoteNet.onnx")
    LOCAL_SCRFD_MODEL_PATH = os.path.join(LOCAL_BASE_DIR, "scrfd.onnx")
else:
    # Lambda 환경에서는 /tmp/ 사용
    LOCAL_VIDEO_DIR = "/tmp" # 비디오는 /tmp/ 에 저장
    LOCAL_EMOTION_MODEL_PATH = "/tmp/ResEmoteNet.onnx"
    LOCAL_SCRFD_MODEL_PATH = "/tmp/scrfd.onnx"

# --- 4. 기타 설정 (수정 없음) ---
OUTPUT_BUCKET = os.getenv('S3_RESULT_BUCKET', S3_MODEL_BUCKET)
RESULT_PREFIX = "results/"
FRAME_INTERVAL_SEC = 1
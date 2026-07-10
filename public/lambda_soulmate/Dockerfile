# -----------------------------------------------------------------
# Dockerfile: x86_64 (Intel) 최종본
# C++ 컴파일 도구(yum)를 아예 설치하지 않아 충돌을 원천 회피
# -----------------------------------------------------------------

# [수정] -arm64 태그를 제거하여 x86_64 (amd64) 베이스 이미지를 사용
# 이 이미지에는 Python 3.10과 pip가 이미 설치되어 있습니다.
FROM amazon/aws-lambda-python:3.10

WORKDIR ${LAMBDA_TASK_ROOT}

# 1. 의존성 설치 (requirements.txt만 복사)
COPY requirements.txt .

# [핵심] yum install 블록 전체를 삭제!
# pip install만 실행합니다. (pre-compiled wheel이 설치됩니다)
RUN pip install --upgrade pip && \
    pip install -r requirements.txt --target "${LAMBDA_TASK_ROOT}"

# 2. 모든 소스 코드 복사
COPY lambda_function.py .
COPY main.py .
COPY emotion_inference.py .
COPY video_processor.py .
COPY s3_processor.py .
COPY utils.py .
COPY config.py .
# (scrfd.py 파일이나 scrfd 폴더가 있다면 COPY scrfd* . 추가)

RUN chmod -R 755 ${LAMBDA_TASK_ROOT}

# 3. CMD (수정 없음)
CMD [ "lambda_function.lambda_handler" ]
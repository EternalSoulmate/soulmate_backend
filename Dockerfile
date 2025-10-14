# 개발용 베이스 이미지
FROM node:20-alpine AS development

WORKDIR /usr/src/app

# 빌드 도구 및 FFmpeg 설치
RUN apk add --no-cache python3 make g++ git curl ffmpeg

# 패키지 설치
COPY package*.json ./
RUN npm install && npm install -g nodemon

# 전체 소스 복사
COPY . .

# nodemon 설정 포함
COPY nodemon.json .

# 개발용 디버그 실행
CMD ["npm", "run", "start:dev"]
# 개발용 베이스 이미지
FROM node:20-alpine AS development

WORKDIR /usr/src/app

# KST (Korean Standard Time) 타임존 설정
ENV TZ=Asia/Seoul
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

# 빌드 도구 및 FFmpeg 설치
RUN apk add --no-cache python3 make g++ git curl ffmpeg

# 패키지 설치
COPY package*.json ./
RUN npm install && npm install -g nodemon

# 전체 소스 복사
COPY . .

# 개발용 디버그 실행
CMD ["npm", "run", "start:dev"]

FROM node:20-alpine AS builder

WORKDIR /usr/src/app

RUN apk add --no-cache python3 make g++ ffmpeg

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:20-alpine AS production

WORKDIR /usr/src/app

ENV NODE_ENV=production
ENV TZ=Asia/Seoul

RUN apk add --no-cache ffmpeg curl

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /usr/src/app/dist ./dist
COPY --from=builder /usr/src/app/public ./public

USER node

HEALTHCHECK --interval=20s --timeout=5s --start-period=30s --retries=5 \
  CMD curl -f http://localhost:3000/ || exit 1

CMD ["node", "dist/main.js"]
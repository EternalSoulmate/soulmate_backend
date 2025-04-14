# 개발용 (Base) 이미지
FROM --platform=linux/arm64 node:20-alpine AS development

WORKDIR /usr/src/app

# 빌드 도구 설치 (더 완전한 빌드 환경 구성)
RUN apk add --no-cache python3 make g++ git curl

COPY package*.json ./

# node_modules 가 있다면 먼저 완전히 제거하고 새로 설치
RUN rm -rf node_modules && \
    npm cache clean --force && \
    npm install && \
    npm install -g nodemon && \
    # bcrypt 재빌드
    npm rebuild bcrypt --build-from-source

COPY . .

# 개발 환경을 위한 nodemon 설정 파일 추가
COPY nodemon.json .

# 빌드 이미지: dist 폴더 생성
FROM --platform=linux/amd64 development AS build

RUN npm run build

# 프로덕션 이미지: 빌드된 파일만 사용
FROM --platform=linux/amd64 node:20-alpine AS production

ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

WORKDIR /usr/src/app

COPY package*.json ./

# 프로덕션용 빌드 도구 설치 및 패키지 설치
RUN apk add --no-cache python3 make g++ git curl && \
    rm -rf node_modules && \
    npm cache clean --force && \
    npm install --only=production && \
    # bcrypt 재빌드
    npm rebuild bcrypt --build-from-source

COPY --from=build /usr/src/app/dist ./dist

CMD ["node", "dist/main"]

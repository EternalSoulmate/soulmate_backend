# Soulmate Backend

<p align="center">
  <a href="http://nestjs.com/" target="_blank"><img src="https://nestjs.com/img/logo-small.svg" width="200" alt="Nest Logo" /></a>
</p>

<p align="center">
  NestJS 기반의 효율적이고 확장 가능한 서버 애플리케이션인 Soulmate 백엔드 저장소입니다.
</p>

## ✨ 프로젝트 개요 (Project Overview)

Soulmate 프로젝트는 사용자의 감정 분석 및 AI 기반 일기 생성을 위한 백엔드 시스템입니다. 영상 스트림, 음성 데이터, LLM(Large Language Model)과의 상호작용을 통해 사용자의 감정 상태를 파악하고, 이를 바탕으로 개인화된 일기를 생성하여 정서적 지원을 제공하는 것을 목표로 합니다.

## 🚀 주요 기능 (Key Features)

*   **실시간 감정 분석:** 사용자의 영상 스트림에서 얼굴 표정을 분석하여 실시간으로 감정 변화를 감지합니다.
*   **AI 기반 일기 생성:** 분석된 감정 데이터와 사용자의 대화 기록을 바탕으로 AI가 자동으로 일기를 생성합니다.
*   **영상 및 음성 처리:** S3를 통한 영상 프레임 및 음성 세그먼트 업로드 및 관리.
*   **사용자 인증 및 관리:** JWT 기반 인증 및 사용자 정보 관리.
*   **WebSocket 통신:** 프론트엔드와의 실시간 데이터 교환을 위한 WebSocket Gateway.
*   **대규모 언어 모델 연동:** Google Gemini API를 활용하여 자연어 처리 및 콘텐츠 생성.

## 🏗️ 아키텍처 (Architecture)

Soulmate 백엔드는 NestJS 프레임워크를 기반으로 하며, 모듈화된 아키텍처를 채택하여 각 기능이 독립적으로 작동하면서도 유기적으로 결합될 수 있도록 설계되었습니다.

*   **NestJS Framework:** TypeORM, Class Validator, Passport.js 등 강력한 NestJS 에코시스템 활용.
*   **Microservices (for AI Analysis):** AWS API Gateway와 Lambda를 활용하여 영상 감정 분석을 위한 서버리스 마이크로서비스 아키텍처 구성.
*   **Queue System (Bull):** 장시간 소요되는 영상/음성 병합 및 최종 일기 생성 등의 작업을 비동기적으로 처리하기 위한 큐 시스템 도입.
*   **Database (PostgreSQL):** 사용자, 일기, 감정 데이터 저장을 위한 관계형 데이터베이스.
*   **Cache (Redis):** 사용자 세션 관리, JWT 토큰 저장 등 빠른 데이터 접근을 위한 캐싱.
*   **Cloud Storage (AWS S3):** 영상 프레임 및 음성 세그먼트 저장.

## 💻 기술 스택 (Tech Stack)

*   **Backend Framework:** NestJS, TypeScript
*   **Database:** PostgreSQL
*   **ORM:** TypeORM
*   **Cache:** Redis
*   **Cloud:** AWS (S3, Lambda, API Gateway)
*   **AI/ML:** Google Generative AI (Gemini API)
*   **Queue:** Bull (Redis 기반)
*   **Realtime Communication:** Socket.IO
*   **Validation:** Class-validator, Class-transformer
*   **Deployment:** Docker, Docker Compose, GitHub Actions

## 🧩 주요 모듈 및 함수 (Core Modules & Functions)

프로젝트의 핵심 로직을 담당하는 주요 모듈 및 함수들은 다음과 같습니다.

*   **`src/socket/video/video.gateway.ts`**: 프론트엔드와 실시간 영상 스트림 및 AI 분석 결과를 주고받는 WebSocket 게이트웨이.
*   **`src/socket/video/video.service.ts`**: 영상 스트림 처리, S3 업로드, AWS Lambda를 통한 AI 분석 호출, LLM과의 연동 로직 포함.
    *   `handleVideoStream()`: 클라이언트로부터 영상 프레임을 받아 S3에 업로드하고, Lambda를 호출하여 감정 분석을 요청합니다.
    *   `callLambdaForAnalysis()`: S3에 업로드된 `videoURL`을 AWS API Gateway를 통해 Lambda 함수로 전송하고, 감정 분석 결과를 받습니다.
    *   `stopVideoStream()`: 영상 스트림 종료 시 호출되며, 최종 일기 생성 및 세션 정리 로직을 포함합니다.
*   **`src/socket/llm/llm.service.ts`**: Google Gemini API를 활용하여 실시간 대화 및 일기 생성을 담당하는 서비스.
    *   `callGeminiWithHistory()`: 이전 대화 기록을 기반으로 Gemini 모델과 대화하여 응답을 생성합니다.
    *   `generateDiary()`: 감정 분석 결과와 대화 내용을 종합하여 일기 초안을 생성합니다.
    *   `generateFinalDiary()`: 세션 종료 시 최종 일기를 생성하고 데이터베이스에 저장합니다.
*   **`src/common/exceptions/http-exception.filter.ts`**: 애플리케이션 전역에서 발생하는 `HttpException`을 일관된 형식으로 처리하는 예외 필터.
*   **`src/diaries/diaries.service.ts`**: 일기 생성, 조회, 수정, 삭제 등 일기 관련 비즈니스 로직을 처리하는 서비스.

## ⚙️ 프로젝트 설정 (Project Setup)

### 1. 환경 변수 설정 (.env)

프로젝트 루트에 `.env` 파일을 생성하고 다음 환경 변수를 설정합니다.

```ini
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_USERNAME=user
DATABASE_PASSWORD=password
DATABASE_NAME=soulmate

REDIS_HOST=localhost
REDIS_PORT=6379

AWS_REGION=ap-northeast-2
AWS_ACCESS_KEY_ID=YOUR_AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY=YOUR_AWS_SECRET_ACCESS_KEY
AWS_S3_BUCKET_NAME=YOUR_S3_BUCKET_NAME
AWS_S3_LAMBDA_TRIGGER_URL=YOUR_API_GATEWAY_URL # API Gateway 엔드포인트

GOOGLE_GEMINI_API_KEY=YOUR_GOOGLE_GEMINI_API_KEY

JWT_SECRET_KEY=YOUR_JWT_SECRET
```

### 2. 설치 (Installation)

```bash
$ npm install
```

### 3. 애플리케이션 실행 (Running the App)

#### 개발 모드 (Development)

```bash
# development
$ npm run start

# watch mode (코드 변경 시 자동 재시작)
$ npm run start:dev
```

#### 프로덕션 모드 (Production)

```bash
# production mode
$ npm run start:prod
```

### 4. Docker를 이용한 실행 (Running with Docker)

```bash
# Docker Compose를 사용하여 빌드 및 실행
$ docker-compose up --build
```

## 📄 API 문서 (API Documentation)

Swagger UI를 통해 API 문서를 확인할 수 있습니다.

*   **URL:** `http://localhost:3000/api` (로컬 개발 환경 기준)

## ☁️ 배포 (Deployment)

본 프로젝트는 Docker와 GitHub Actions를 활용하여 EC2 인스턴스에 배포됩니다.
`.github/workflows/docker-image.yml` 파일을 통해 CI/CD 파이프라인을 확인할 수 있습니다.

## 👋 Contributing (기여)

프로젝트 기여에 관심이 있으시다면, 언제든지 환영합니다.
다음 단계를 따르세요:

1.  이 저장소를 Fork 합니다.
2.  새로운 기능 브랜치를 생성합니다 (`git checkout -b feature/your-feature-name`).
3.  변경 사항을 커밋합니다 (`git commit -m 'Add some feature'`).
4.  원격 저장소에 푸시합니다 (`git push origin feature/your-feature-name`).
5.  Pull Request를 생성합니다.

## 📝 License (라이선스)

이 프로젝트는 MIT 라이선스에 따라 배포됩니다. 자세한 내용은 [LICENSE](LICENSE) 파일을 참조하십시오.

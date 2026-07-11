# Soulmate Backend

실시간 영상/음성 통화 → 감정 분석 → AI 공감 응답 → 자동 일기 생성으로 이어지는 파이프라인을 가진 NestJS 백엔드.

## 개요

사용자가 앱에서 영상/음성 통화를 하면:
1. 클라이언트가 Socket.IO로 영상/오디오 프레임을 실시간 전송
2. 오디오는 Google Cloud Speech-to-Text로 텍스트 변환 → Gemini로 실시간 공감 응답 생성
3. 영상은 세그먼트 단위로 병합(FFmpeg) → S3 저장 → AWS Lambda(Python)로 감정 분석
4. 통화가 끝나면 누적된 감정 데이터를 바탕으로 Gemini가 최종 일기(요약/조언)를 자동 생성해 DB에 저장

이 리포지토리는 이 전체 파이프라인의 백엔드(REST API + Socket.IO 게이트웨이)를 담당한다. 아키텍처/설계 결정/하드닝 히스토리의 상세 기록은 [`BACKEND_ARCHITECTURE.md`](./BACKEND_ARCHITECTURE.md)를 참고.

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 프레임워크 | NestJS 10 (TypeScript) |
| DB | PostgreSQL + TypeORM |
| 캐시/세션 | Redis (ioredis) |
| 실시간 통신 | Socket.IO |
| 비동기 작업 큐 | Bull (Redis 기반) |
| 파일 저장 | AWS S3 |
| 음성 인식 | Google Cloud Speech-to-Text |
| LLM | Google Gemini |
| 영상 분석 | AWS Lambda (Python, 별도 리포지토리성 코드 — `public/lambda_soulmate/`) |
| 영상 병합 | FFmpeg (자식 프로세스로 호출) |
| 인증 | JWT (access/refresh 분리) + 카카오/구글/애플 소셜 로그인 |

## 코드 구조

```
src/
├── auth/            # 로그인(로컬+소셜), JWT 발급/검증, 리프레시 토큰 회전
├── users/           # 회원가입, 이메일 인증, 프로필 관리
├── diaries/         # 일기 CRUD (소유권 검증 포함)
├── emotion/         # 감정 아이콘 카탈로그
├── socket/
│   ├── video/       # 영상/오디오 소켓 게이트웨이 + 세션 관리 + 처리 파이프라인 (핵심 모듈)
│   └── llm/         # Gemini 연동 (실시간 응답, 최종 일기 생성)
└── common/
    ├── databases/   # Postgres/Redis/S3 커넥션, 트랜잭션 매니저
    ├── security/    # HMAC 서명/해시 기반 프레임 무결성 검증(CryptoService)
    ├── email/       # 이메일 인증 코드 발송
    └── exceptions/  # 전역 예외 필터 (응답 포맷 통일)
```

### `socket/video` — 이 서비스의 핵심

- **`video.gateway.ts`**: Socket.IO 이벤트 핸들러(`start-video-stream`/`video-frame`/`audio-frame`/`stop-video-stream` 등). JWT 인증, userId 스푸핑 방지, 세션 소유권 검증을 여기서 한다.
- **`video.service.ts`**: 세션 생명주기(시작/종료/타임아웃), 동시 세션 수 제한 + 대기열, 프레임 버퍼링, 메모리 사용량 추적, STT/Lambda 호출(재시도 포함)을 담당하는 핵심 서비스.
- **`segment-interval.policy.ts`**: 최근 업로드 지연시간을 보고 다음 세그먼트 업로드 주기를 조절하는 적응형 정책(네트워크 상태에 따라 자동 조절).
- **`video-processing.processor.ts`**: Bull 큐 워커. `merge-video`(FFmpeg 병합, CPU 바운드)와 `analyze-segment`(Lambda 호출, I/O 바운드)를 별도 job으로 분리해서 각자 다른 동시성(concurrency)으로 처리한다 — 하나로 묶으면 무거운 FFmpeg 쪽 한계에 전체가 끌려가기 때문.
- **영상 프레임 보안**: `fileHash`(SHA-256 무결성), `signature`(HMAC 인증), `nonce`+`timestamp`(재전송 공격 방지)를 프레임마다 검증한다. 오디오 프레임도 동일한 정책.

## 시작하기

### 1. 환경 변수

`.env.example`을 참고해 `.env`를 작성한다. 주요 항목:

```env
# Database
DB_HOST=localhost
DB_PORT=5555
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_NAME=soulmate

# JWT
JWT_SECRET=... # 최소 32자
JWT_REFRESH_SECRET=... # 최소 32자

# 보안 (프레임 서명/암호화)
HMAC_SECRET_KEY=... # 최소 32자
ENCRYPTION_KEY=... # 최소 32자

# AWS S3
AWS_REGION=ap-northeast-2
AWS_S3_BUCKET_NAME=your-s3-bucket-name
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...

# Google Cloud STT
GOOGLE_CLOUD_PROJECT_ID=...
GOOGLE_CLOUD_KEYFILE_PATH=/absolute/path/to/keyfile.json

# Google Gemini
GEMINI_API_KEY=...

# AI API Gateway (영상 감정 분석 Lambda 호출용)
AI_API_GATEWAY_URL=https://....execute-api.region.amazonaws.com/stage/resource

# Email (인증 코드 발송)
EMAIL_USER=...
EMAIL_PASSWORD=...

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# 영상 처리 큐 동시성 (배포 서버 스펙에 맞춰 조절)
VIDEO_MERGE_CONCURRENCY=2      # FFmpeg 병합 — CPU 바운드, 대략 vCPU 수만큼
VIDEO_ANALYZE_CONCURRENCY=20   # Lambda 호출 — I/O 바운드, 훨씬 높게 가능
```

전체 목록은 `.env.example` 참고.

### 2. Docker로 실행 (권장)

```bash
docker compose up --build
```

NestJS 앱 + PostgreSQL + Redis가 함께 뜬다. 코드 변경 시 hot-reload.

**프로덕션**: `docker-compose.prod.yml`은 로컬에서 직접 빌드하지 않고, CI가 이미 빌드해서 Docker Hub에 올린 이미지를 pull해서 띄운다 — `.github/workflows/docker-image.yml`이 관리하며 수동으로 돌릴 일은 거의 없다.

### 3. Docker 없이 로컬 실행

```bash
npm install
npm run db:migrate:run   # 마이그레이션 적용
npm run start:dev
```

기본적으로 `http://localhost:3000`에서 뜨고, Swagger 문서는 `/api`에서 확인 가능.

### 4. 테스트

```bash
npm test              # 유닛 테스트
npm run test:cov       # 커버리지 포함
npm run test:e2e       # 실제 Postgres/Redis가 떠 있어야 함 (test/README.md 참고)
```

부하 테스트 스크립트(`test/load-test/`)는 `test/README.md`에 별도로 정리되어 있다.

## 더 알아보기

- 설계 결정, 발견한 버그와 수정 히스토리, 트러블슈팅 사례: [`BACKEND_ARCHITECTURE.md`](./BACKEND_ARCHITECTURE.md)
- 테스트 구성(e2e/부하 테스트): [`test/README.md`](./test/README.md)

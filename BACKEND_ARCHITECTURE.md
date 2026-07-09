# 소울메이트 백엔드 아키텍처 문서

## 1. 전체 아키텍처 개요

소울메이트 백엔드는 NestJS 기반의 TypeScript 서버로, 실시간 비디오 스트리밍, AI 기반 감정 분석, 일기 생성 기능을 제공합니다.

### 기술 스택

- **프레임워크**: NestJS (TypeScript)
- **데이터베이스**: PostgreSQL (TypeORM)
- **캐시/세션**: Redis
- **파일 스토리지**: AWS S3
- **AI/ML**: 
  - Google Cloud Speech-to-Text (STT)
  - Google Gemini API (LLM)
  - AWS Lambda (감정 분석)
- **실시간 통신**: Socket.io (WebSocket)
- **작업 큐**: Bull (Redis 기반)
- **인증**: JWT (Access/Refresh Token)
- **컨테이너**: Docker, docker-compose

---

## 2.1 기술 선정 이유

### NestJS (TypeScript)

**선정 이유**:
- **구조화된 아키텍처**: 모듈, 컨트롤러, 서비스, 가드 등의 명확한 계층 구조 제공
- **TypeScript 지원**: 정적 타이핑으로 런타임 에러 감소, 코드 자동완성 향상
- **의존성 주입**: 테스트 용이성, 코드 재사용성 향상
- **내장 기능**: 파이프, 인터셉터, 미들웨어 등 강력한 기능 제공
- **생태계**: Express 기반으로 방대한 미들웨어 호환
- **확장성**: 마이크로서비스 아키텍처로의 확장 용이

### PostgreSQL (TypeORM)

**PostgreSQL 선정 이유**:
- **ACID 준수**: 트랜잭션 무결성 보장 (재무/데이터 정확성 중요)
- **JSON 지원**: 감정 데이터 등 복잡한 구조를 JSON 컬럼으로 저장 가능
- **확장성**: 배열, JSONB, 전문 텍스트 검색 등 고급 기능
- **안정성**: 오랜 개발 역사, 엔터프라이즈급 안정성
- **오픈소스**: 라이선스 비용 없음

**TypeORM 선정 이유**:
- **TypeScript 친화적**: 데코레이터 기반 직관적인 엔티티 정의
- **활성 개발**: 지속적인 업데이트, 커뮤니티 지원
- **마이그레이션**: 데이터베이스 스키마 버전 관리 용이
- **관계 매핑**: OneToOne, OneToMany 등 관계 정의 간편
- **쿼리 빌더**: 복잡한 쿼리를 타입 안전하게 작성 가능

### Redis

**선정 이유**:
- **고성능 인메모리**: 초당 수만 명의 요청 처리 가능
- **다양한 데이터 구조**: String, Hash, List, Set 등
- **토큰 블랙리스트**: 빠른 조회로 로그아웃 토큰 검증
- **세션 저장소**: 분산 환경에서 세션 공유
- **레이트 리미팅**: IP/사용자별 요청 제한 구현
- **Pub/Sub**: 실시간 메시징 (현재는 미사용, 확장성 고려)
- **만료 지원**: TTL로 자동 데이터 삭제 (인증 코드, nonce)

### AWS S3

**선정 이유**:
- **무한 확장성**: 스토리지 용량 제한 없음
- **높은 가용성**: 99.999999999% 내구성
- **CDN 통합**: CloudFront와 연동하여 전 세계 빠른 전송
- **비용 효율**: 사용량 기반 과금, 스토리지 클래스 선택
- **보안**: 버킷 정책, 액세스 제어, 암호화 지원
- **간편한 API**: AWS SDK로 쉬운 통합

### Google Cloud Speech-to-Text

**선정 이유**:
- **높은 정확도**: 한국어 STT 성능 우수
- **실시간 스트리밍**: 실시간 음성 인식 지원
- **화자 분리**: 다중 화자 식별 가능 (확장성)
- **자동 언어 감지**: 다국어 지원
- **API 간편성**: 간단한 REST/gRPC API
- **가격 경쟁력**: 사용량 기반 합리적 가격

### Google Gemini API

**선정 이유**:
- **최신 LLM**: GPT-4와 경쟁하는 성능
- **스트리밍 지원**: 실시간 응답 생성 가능
- **멀티모달**: 텍스트, 이미지, 오디오 처리 (확장성)
- **경쟁력 있는 가격**: GPT-4 대비 저렴
- **한국어 지원**: 한국어 자연어 처리 우수
- **컨텍스트 윈도우**: 긴 대화 히스토리 처리 가능

### AWS Lambda

**선정 이유**:
- **서버리스**: 인프라 관리 불필요
- **자동 확장**: 트래픽에 따른 자동 스케일링
- **비용 효율**: 실제 사용 시간만 과금
- **감정 분석 모델**: Python 기반 ML 모델 배포 용이
- **API Gateway 통합**: RESTful API 엔드포인트 제공
- **Cold Start 최소화**: 프로비저닝된 동시성 설정

### Socket.io (WebSocket)

**선정 이유**:
- **실시간 양방향 통신**: 비디오/오디오 스트리밍에 필수
- **자동 재연결**: 네트워크 불안정성 대응
- **룸 기능**: 세션별 그룹화 용이
- **CORS 지원**: 크로스 오리진 문제 해결
- **폴백**: WebSocket 지원 안 될 시 HTTP 폴백
- **TypeScript 지원**: 타입 안전한 이벤트 정의

### Bull (Redis 기반 작업 큐)

**선정 이유**:
- **비동기 작업 처리**: 비디오 세그먼트 처리 등 백그라운드 작업
- **재시도 메커니즘**: 실패 시 자동 재시도
- **우선순위**: 중요 작업 우선 처리
- **모니터링**: Bull Board로 작업 상태 시각화
- **Redis 활용**: 이미 사용 중인 Redis 활용
- **분산 처리**: 여러 워커에서 작업 분산 가능

### JWT (Access/Refresh Token)

**선정 이유**:
- **무상태**: 서버에 세션 저장 불필요 (확장성)
- **크로스 도메인**: 여러 도메인에서 인증 가능
- **토큰 기반**: 모바일/웹 통일 인증
- **만료 설정**: Access(단기)/Refresh(장기) 토큰 분리
- **표준**: RFC 7519 표준, 광범위한 라이브러리 지원
- **보안**: 서명으로 위조 방지

### Docker & docker-compose

**Docker 선정 이유**:
- **환경 일관성**: 개발/스테이징/프로덕션 환경 동일
- **의존성 격리**: 시스템 라이브러리 충돌 방지
- **빠른 배포**: 이미지 빌드 후 즉시 배포
- **버전 관리**: 이미지 태그로 롤백 용이
- **리소스 효율**: 컨테이너 가벼움, 빠른 시작

**docker-compose 선정 이유**:
- **로컬 개발**: PostgreSQL, Redis 등 서비스 일관성
- **간편한 설정**: YAML 파일로 전체 스택 정의
- **네트워크**: 컨테이너 간 통신 자동 구성
- **볼륨**: 데이터 영속성 보장
- **멀티 환경**: .env 파일로 환경별 설정

---

## 2. 프로젝트 구조

```
soulmate_backend/
├── src/
│   ├── main.ts                          # 애플리케이션 진입점
│   ├── app.module.ts                    # 루트 모듈
│   ├── app.controller.ts                # 루트 컨트롤러
│   │
│   ├── auth/                            # 인증 모듈
│   │   ├── auth.module.ts
│   │   ├── auth.controller.ts           # 로그인, 소셜 로그인, 토큰 갱신, 로그아웃
│   │   ├── auth.service.ts              # 인증 비즈니스 로직
│   │   ├── common/
│   │   │   ├── auth.guard.ts            # JWT 인증 가드
│   │   │   └── auth.exception.ts        # 인증 예외
│   │   ├── dto/                         # 데이터 전송 객체
│   │   └── service/
│   │       ├── auth.jwt.service.ts      # JWT 토큰 생성/검증
│   │       └── auth.service.interface.ts
│   │
│   ├── users/                           # 사용자 모듈
│   │   ├── users.module.ts
│   │   ├── users.controller.ts          # 사용자 CRUD, 이메일 인증
│   │   ├── users.service.ts             # 사용자 비즈니스 로직
│   │   ├── users.repository.ts          # 데이터베이스 접근
│   │   ├── dto/                         # 사용자 DTO
│   │   └── users.exception.ts           # 사용자 예외
│   │
│   ├── diaries/                         # 일기 모듈
│   │   ├── diaries.module.ts
│   │   ├── diaries.controller.ts        # 일기 CRUD
│   │   ├── diaries.service.ts           # 일기 비즈니스 로직
│   │   ├── diaries.repository.ts        # 일기 데이터 접근
│   │   ├── dto/                         # 일기 DTO
│   │   ├── diaries.exception.ts         # 일기 예외
│   │   └── diaries.validation.ts        # 일기 검증
│   │
│   ├── emotion/                         # 감정 모듈
│   │   ├── emotion.module.ts
│   │   ├── emotion.controller.ts
│   │   ├── emotion.service.ts
│   │   ├── emotion.repository.ts
│   │   └── dto/
│   │
│   ├── socket/                          # WebSocket 모듈
│   │   ├── video/
│   │   │   ├── video.module.ts
│   │   │   ├── video.gateway.ts         # 비디오 WebSocket 게이트웨이
│   │   │   ├── video.service.ts         # 비디오 스트리밍 처리
│   │   │   ├── dto/                     # 비디오 DTO
│   │   │   └── type/                    # 비디오 타입 정의
│   │   └── llm/
│   │       ├── llm.module.ts
│   │       ├── llm.service.ts           # LLM 서비스 (Gemini)
│   │       ├── prompts/                 # LLM 프롬프트
│   │       └── type/                    # LLM 타입 정의
│   │
│   ├── common/                          # 공통 모듈
│   │   ├── databases/
│   │   │   ├── database.module.ts       # 데이터베이스 모듈
│   │   │   ├── database.interface.ts
│   │   │   ├── postgre/
│   │   │   │   ├── postgre.config.ts    # PostgreSQL 설정
│   │   │   │   ├── transaction.manager.ts # 트랜잭션 관리
│   │   │   │   └── entity/              # DB 엔티티
│   │   │   │       ├── base.entity.ts
│   │   │   │       ├── user.entity.ts
│   │   │   │       ├── localAuth.entity.ts
│   │   │   │       ├── socialAuth.entity.ts
│   │   │   │       ├── diary.entity.ts
│   │   │   │       └── emotion.entity.ts
│   │   │   └── redis/
│   │   │       └── redisConnect.ts      # Redis 연결
│   │   ├── s3/
│   │   │   └── s3Connect.ts             # S3 연결
│   │   ├── email/
│   │   │   ├── email.module.ts
│   │   │   └── email.service.ts         # 이메일 발송
│   │   ├── security/
│   │   │   ├── security.module.ts
│   │   │   ├── security.middleware.ts   # 보안 미들웨어 (HMAC, Nonce)
│   │   │   └── crypto.service.ts        # 암호화 서비스
│   │   ├── exceptions/
│   │   │   └── http-exception.filter.ts # 전역 예외 필터
│   │   ├── filters/
│   │   │   └── filters.module.ts
│   │   ├── pipeline/
│   │   │   └── pipeline.module.ts
│   │   ├── health/
│   │   │   └── health.controller.ts    # 헬스체크
│   │   ├── common/
│   │   │   └── base.service.ts         # 베이스 서비스
│   │   └── testSeeding/
│   │       └── seed.module.ts
│   │
│   └── public/                          # 정적 파일
│       └── lambda_soulmate/
│
├── .env.example                         # 환경변수 예시
├── Dockerfile                           # Docker 이미지 설정
├── docker-compose.yml                   # Docker Compose 설정
├── package.json                         # 의존성 관리
└── tsconfig.json                        # TypeScript 설정
```

---

## 3. 데이터베이스 구조

### 3.1 엔티티 관계도

```
User (1) ---- (1) LocalAuth
User (1) ---- (1) SocialAuth
User (1) ---- (N) Diary
```

### 3.2 엔티티 상세

#### User Entity
```typescript
@Entity('users')
export class User extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;                          // UUID 기반 사용자 ID

  @Column({ unique: true })
  email: string;                       // 이메일 (고유)

  @Column({ type: 'varchar' })
  name: string;                        // 사용자 이름

  @Column({ type: 'varchar', nullable: true })
  profileImage: string;                 // 프로필 이미지 URL (S3)

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;                 // 이메일 인증 여부

  @OneToOne(() => LocalAuth)
  localAccount?: LocalAuth;             // 로컬 인증 계정

  @OneToOne(() => SocialAuth)
  socialAccount?: SocialAuth;           // 소셜 인증 계정
}
```

#### LocalAuth Entity
```typescript
@Entity('localAuth')
export class LocalAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  password: string;                    // bcrypt 해시된 비밀번호

  @Column({ name: 'userId' })
  userId: string;                       // User ID (외래 키)

  @OneToOne(() => User)
  user: User;                           // 연결된 사용자
}
```

#### SocialAuth Entity
```typescript
@Entity('socialAuth')
export class SocialAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar' })
  socialId: string;                     // 소셜 플랫폼 사용자 ID

  @Column({ type: 'varchar' })
  provider: Provider;                   // Provider: GOOGLE | KAKAO | APPLE

  @Column({ name: 'userId' })
  userId: string;                       // User ID (외래 키)

  @OneToOne(() => User)
  user: User;                           // 연결된 사용자
}
```

#### Diary Entity
```typescript
@Entity()
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  date: Date;                           // 일기 날짜 (UTC 기준)

  @Column('json')
  emotionData: EmotionData[];           // 감정 데이터 (JSON)

  @Column()
  todayDiary: string;                   // 일기 내용

  @Column()
  advice: string;                       // AI 조언

  @Column({ default: false })
  isScrap: boolean;                     // 스크랩 여부

  @Column({ default: true })
  isPublic: boolean;                    // 공개 여부

  @Column({ nullable: true })
  singURL: string;                      // 노래 URL

  @Column({ nullable: true })
  image: string;                        // 일기 이미지 URL

  @Column({ nullable: true })
  beforeId: number;                     // 이전 일기 ID

  @ManyToOne(() => User)
  user: User;                           // 작성자
}
```

#### Emotion Entity
```typescript
@Entity()
export class Emotion extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'enum', enum: EmotionType })
  emotionType: EmotionType;             // 감정 타입 (1-7)

  @Column()
  imageUrl: string;                     // 감정 이미지 URL
}
```

#### EmotionType Enum
```typescript
export enum EmotionType {
  HAPPINESS = 1,    // 행복
  ANGER = 2,       // 분노
  ANXIETY = 3,     // 불안
  NEUTRAL = 4,     // 중립
  PANIC = 5,       // 공황
  SADNESS = 6,     // 슬픔
  WOUND = 7,       // 상처
}
```

---

## 4. 통신 방식

### 4.1 REST API

#### 인증 관련
- `POST /auth/login` - 로컬 로그인
- `POST /auth/social/login` - 소셜 로그인
- `POST /auth/refresh` - 토큰 갱신
- `POST /auth/logout` - 로그아웃 (토큰 블랙리스트)

#### 사용자 관련
- `GET /users/:id` - 사용자 정보 조회
- `POST /users/send-email-verification` - 이메일 인증 코드 발송
- `POST /users/create-local` - 로컬 계정 생성
- `POST /users/create-social` - 소셜 계정 생성
- `POST /users/verify-email` - 이메일 인증
- `PATCH /users/:id` - 사용자 정보 수정
- `POST /users/:id/restore` - 삭제된 계정 복구
- `DELETE /users/:id` - 계정 삭제 (soft delete)

#### 일기 관련
- `GET /diaries` - 전체 일기 조회
- `GET /diaries/user/:userId` - 사용자별 일기 조회
- `GET /diaries/date` - 특정 날짜 일기 조회
- `GET /diaries/month` - 월별 일기 조회
- `POST /diaries` - 일기 생성
- `PATCH /diaries/:id` - 일기 수정
- `DELETE /diaries/:id` - 일기 삭제

#### 감정 관련
- `GET /emotions` - 감정 목록 조회
- `POST /emotions` - 감정 생성
- `PATCH /emotions/:id` - 감정 수정
- `DELETE /emotions/:id` - 감정 삭제

#### 헬스체크
- `GET /health` - 서버 헬스체크
- `GET /` - 루트 경로

### 4.2 WebSocket (Socket.io)

#### 네임스페이스: `/video`

#### 이벤트 목록

**클라이언트 → 서버**
- `start-video-stream` - 비디오 스트리밍 시작
- `video-frame` - 비디오 프레임 전송
- `audio-frame` - 오디오 프레임 전송 (STT)
- `stop-video-stream` - 비디오 스트리밍 중지
- `get-stream-status` - 스트림 상태 조회
- `get-active-streams` - 활성 스트림 목록 조회

**서버 → 클라이언트**
- `connection-established` - 연결 성공
- `heartbeat` - 하트비트 (30초 간격)
- `video-stream-started` - 스트리밍 시작 완료
- `video-stream-error` - 스트리밍 에러
- `video-stream-stopped` - 스트리밍 중지 완료
- `video-stream-ended` - 스트리밍 종료 알림
- `video-frame-display` - 비디오 프레임 브로드캐스트
- `stt-transcript` - STT 변환 결과
- `audio-frame-error` - 오디오 처리 에러
- `diary-stream-start` - 실시간 일기 생성 시작
- `diary-stream-chunk` - 실시간 일기 텍스트 청크
- `diary-stream-end` - 실시간 일기 생성 완료
- `diary-stream-error` - 일기 생성 에러
- `diary-analysis` - 일기 분석 결과 (조언, 감정 데이터)
- `final-diary` - 최종 일기 생성 완료
- `stream-status-response` - 스트림 상태 응답
- `active-streams-response` - 활성 스트림 목록 응답
- `new-video-stream` - 새로운 스트림 알림

---

## 5. 모듈별 상세 설명

### 5.1 Auth Module

**역할**: 사용자 인증 및 JWT 토큰 관리

**주요 기능**:
- 이메일/비밀번호 로그인
- 소셜 로그인 (Google, Kakao, Apple)
- JWT Access/Refresh Token 발급
- 토큰 갱신
- 로그아웃 (토큰 블랙리스트)
- 소셜 로그인 코드 재사용 방지 (Redis)

**보안 기능**:
- 비밀번호 bcrypt 해싱 (salt rounds: 10)
- JWT 토큰 블랙리스트 (Redis)
- 레이트 리미팅 (Redis 기반)
- IP 기반 레이트 리미팅

### 5.2 Users Module

**역할**: 사용자 계정 관리

**주요 기능**:
- 사용자 CRUD
- 이메일 인증 코드 발송
- 이메일 인증 검증
- 프로필 이미지 업로드 (S3)
- 소프트 삭제 및 복구

**보안 기능**:
- 이메일 형식 검증
- 비밀번호 강도 검증 (8자 이상, 대문자/소문자/숫자 포함)
- 인증 코드 재사용 방지
- XSS 방지 (HTML sanitization)

### 5.3 Diaries Module

**역할**: 일기 CRUD 및 관리

**주요 기능**:
- 일기 생성/수정/삭제
- 사용자별 일기 조회
- 날짜별 일기 조회
- 월별 일기 조회
- 소유권 검증

**보안 기능**:
- 소유권 검증 (사용자 본인만 접근)
- 입력값 검증
- XSS 방지 (HTML sanitization)
- 날짜 범위 검증

### 5.4 Video Module (Socket)

**역할**: 실시간 비디오 스트리밍 처리

**주요 기능**:
- 비디오 스트리밍 세션 관리
- 동시 세션 제한 (최대 50개)
- 대기열 관리 (최대 100개)
- 비디오 프레임 처리
- 오디오 프레임 처리 (STT)
- 세션 타임아웃 (30분)
- 레이트 리미팅 (초당 최대 500 요청)
- 메모리 사용량 모니터링
- 디스크 버퍼링 (선택적)

**동시성 제어**:
- 세션별 레이트 리미팅
- 전역 동시 세션 제한
- 대기열 처리 (FIFO)
- 실패한 세션 자동 제거
- 메모리 제한 (세션별)

### 5.5 LLM Module

**역할**: AI 기반 일기 생성 및 감정 분석

**주요 기능**:
- Google Gemini API 연동
- 실시간 대화 기반 일기 생성
- 최종 일기 생성
- 감정 분석
- 대화 히스토리 관리
- 스트리밍 응답 지원
- 레이트 리미팅 (최소 10초 간격)

**LLM 모델**:
- gemini-2.5-flash-lite (기본)
- 환경변수로 모델 설정 가능

### 5.6 Security Module

**역할**: 보안 미들웨어 및 암호화

**주요 기능**:
- HMAC 서명 검증
- Nonce 기반 리플레이 공격 방지
- 타임스탬프 검증 (30초 허용)
- AES-256-GCM 암호화/복호화
- SHA-256 해싱
- 분산 nonce 저장소 (Redis 지원)

**보안 헤더**:
- `x-signature`: HMAC 서명
- `x-timestamp`: 요청 타임스탬프
- `x-nonce`: 고유 nonce 값

---

## 6. 외부 서비스 연동

### 6.1 PostgreSQL

**용도**: 주 데이터베이스

**연동 방식**: TypeORM

**설정**:
```typescript
{
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  synchronize: process.env.NODE_ENV === 'development',
  logging: process.env.NODE_ENV === 'development',
  poolSize: 20,
}
```

### 6.2 Redis

**용도**: 캐시, 세션, 토큰 블랙리스트, 레이트 리미팅, nonce 저장소

**연동 방식**: ioredis

**주요 사용처**:
- JWT 토큰 블랙리스트 (`blacklist:token:{token}`)
- 이메일 인증 코드 (`email-verify:{email}`)
- 소셜 로그인 코드 (`social-login-code:{code}`)
- 레이트 리미팅 (`auth-rate-limit:{ip}`)
- Nonce 저장소 (`nonce:{nonce}`)
- 대기열 관리

### 6.3 AWS S3

**용도**: 파일 스토리지 (프로필 이미지, 비디오 세그먼트)

**연동 방식**: AWS SDK v3

**버킷 구조**:
- `users/` - 프로필 이미지
- `videos/` - 비디오 세그먼트

### 6.4 Google Cloud Speech-to-Text

**용도**: 오디오를 텍스트로 변환 (STT)

**연동 방식**: @google-cloud/speech

**설정**:
- 프로젝트 ID: 환경변수
- 키 파일: 환경변수 경로

### 6.5 Google Gemini API

**용도**: LLM 기반 일기 생성 및 감정 분석

**연동 방식**: @google/generative-ai

**설정**:
- API Key: 환경변수
- 모델: gemini-2.5-flash-lite (기본)

### 6.6 AWS Lambda

**용도**: 비디오 감정 분석

**연동 방식**: HTTP API Gateway

**API Gateway URL**: 환경변수

**재시도 정책**:
- 최대 재시도 횟수: 3
- 재시도 간격: 지수 백오프

---

## 7. 보안 구조

### 7.1 인증 흐름

```
1. 로그인 요청
   ↓
2. 사용자 검증 (이메일/비밀번호 또는 소셜)
   ↓
3. JWT Access Token 발급 (1h 만료)
4. JWT Refresh Token 발급 (7d 만료)
   ↓
5. 토큰 반환
   ↓
6. 이후 요청 시 Authorization 헤더에 Bearer 토큰 포함
   ↓
7. AuthGuard에서 토큰 검증
   - 서명 검증
   - 만료 검증
   - 블랙리스트 검증 (Redis)
   ↓
8. 요청 처리
```

### 7.2 보안 미들웨어

**적용 범위**: 특정 경로 제외 (`/health`, `/`, `/api`)

**검증 순서**:
1. 보안 헤더 존재 확인 (`x-signature`, `x-timestamp`, `x-nonce`)
2. 타임스탬프 검증 (±30초 허용)
3. Nonce 검증 (중복 방지, Redis/메모리)
4. HMAC 서명 검증

### 7.3 레이트 리미팅

**인증 요청**:
- 기본: 100회/분
- Redis 기반 분산 레이트 리미팅
- IP 기반 키

**비디오 스트리밍**:
- 세션별: 500 요청/초
- 전역: 최대 50 동시 세션
- 대기열: 최대 100개

**LLM API**:
- 최소 10초 간격

### 7.4 암호화

**비밀번호**: bcrypt (salt rounds: 10)

**민감 데이터**: AES-256-GCM
- 키 길이: 32바이트 이상
- IV: 16바이트 랜덤
- Auth Tag: 인증

**HMAC 서명**: SHA-256
- 키: 환경변수 (32바이트 이상)

---

## 8. 배포 구조

### 8.1 Docker

**멀티 스테이지 빌드**:
1. `development` - 개발용 (nodemon)
2. `builder` - 빌드용
3. `production` - 프로덕션용

**기본 이미지**: node:20-alpine

**추가 패키지**:
- FFmpeg (비디오 처리)
- Python3, make, g++ (네이티브 모듈 빌드)

**타임존**: Asia/Seoul (KST)

### 8.2 Docker Compose

**서비스**:
- `app` - NestJS 애플리케이션
- `postgres` - PostgreSQL 16
- `redis` - Redis 7

**네트워크**: `soulmate_network` (bridge)

**볼륨**:
- `postgres_data` - DB 데이터 영구 저장
- `redis_data` - Redis 데이터 영구 저장

**포트**:
- App: 3000 (HTTP), 9230 (Debug)
- PostgreSQL: 5555 (외부 접근용)
- Redis: 6380 (외부 접근용)

**헬스체크**:
- App: HTTP GET /
- PostgreSQL: pg_isready
- Redis: redis-cli ping

---

## 9. 환경변수 설정

### 필수 환경변수

```env
# 서버 설정
PORT=3000
NODE_ENV=development

# 데이터베이스
DB_HOST=postgres
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_NAME=soulmate

# Redis
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=redis_password
REDIS_PREFIX=soulmate:

# JWT
JWT_SECRET=your_jwt_secret_min_32_chars
JWT_ACCESS_EXPIRES_IN=1h
JWT_REFRESH_EXPIRES_IN=7d

# 보안
HMAC_SECRET_KEY=your_hmac_secret_min_32_chars
ENCRYPTION_KEY=your_encryption_key_min_32_chars

# CORS
CORS_ORIGIN=http://localhost:3000,http://localhost:3001,https://soulmate.kro.kr

# 이메일
EMAIL_SERVICE=your_email_service
EMAIL_USER=your_email_user
EMAIL_PASSWORD=your_email_password

# AWS S3
AWS_REGION=ap-northeast-2
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_S3_BUCKET_NAME=your_bucket_name

# Google Cloud
GOOGLE_CLOUD_PROJECT_ID=your_project_id
GOOGLE_CLOUD_KEYFILE_PATH=/path/to/keyfile.json

# AI API
GEMINI_API_KEY=your_gemini_api_key
AI_API_GATEWAY_URL=https://your-api-gateway-url

# 비디오 스트리밍
MAX_CONCURRENT_SESSIONS=50
MAX_QUEUE_SIZE=100
SESSION_TIMEOUT_MS=1800000
MAX_REQUESTS_PER_SECOND=500

# LLM
LLM_MIN_API_CALL_INTERVAL=10000
LLM_FLASH_MODEL=gemini-2.5-flash-lite
LLM_DIARY_MODEL=gemini-2.5-flash-lite
LLM_REALTIME_DIARY_MODEL=gemini-2.5-flash-lite
LLM_FINAL_DIARY_MODEL=gemini-2.5-flash-lite

# 레이트 리미팅
AUTH_RATE_LIMIT=100
AUTH_RATE_TTL=60000
```

---

## 10. 주요 흐름

### 10.1 로그인 흐름

```
클라이언트
  ↓ POST /auth/login
  ↓ { email, password }
서버
  ↓ UsersService.findUserByEmail()
  ↓ 비밀번호 검증 (bcrypt)
  ↓ JWT 생성 (Access + Refresh)
  ↓ Redis에 토큰 저장 (선택적)
  ↓ 토큰 반환
클라이언트
  ↓ 토큰 저장 (localStorage/cookie)
```

### 10.2 비디오 스트리밍 흐름

```
클라이언트
  ↓ WebSocket 연결 (/video)
  ↓ emit('start-video-stream')
  ↓ { sessionId, userId, quality }
서버 (VideoGateway)
  ↓ VideoService.startVideoStream()
  ↓ 세션 ID 중복 검증
  ↓ 동시 세션 제한 검증
  ↓ 대기열 또는 세션 생성
  ↓ emit('video-stream-started')
클라이언트
  ↓ emit('video-frame') (주기적)
  ↓ { sessionId, frameId, frameData, ... }
서버
  ↓ VideoService.processVideoFrame()
  ↓ 레이트 리미팅 검증
  ↓ 메모리 제한 검증
  ↓ 프레임 버퍼링
  ↓ S3 업로드 (세그먼트)
  ↓ Lambda API 호출 (감정 분석)
  ↓ emit('video-frame-display')
클라이언트
  ↓ emit('audio-frame') (주기적)
  ↓ { sessionId, frameId, audioData }
서버
  ↓ VideoService.processAudioFrame()
  ↓ Google Cloud STT
  ↓ emit('stt-transcript')
  ↓ LLMService.callGeminiWithHistory()
  ↓ emit('diary-stream-*')
클라이언트
  ↓ emit('stop-video-stream')
서버
  ↓ VideoService.stopVideoStream()
  ↓ 세션 정리
  ↓ 최종 일기 생성
  ↓ emit('final-diary')
```

### 10.3 일기 생성 흐름

```
서버 (VideoService)
  ↓ 감정 데이터 수집
  ↓ 대화 히스토리 수집
  ↓ LLMService.generateFinalDiary()
  ↓ Gemini API 호출
  ↓ JSON 파싱
  ↓ DiariesService.createDiary()
  ↓ PostgreSQL 저장
클라이언트
  ↓ emit('final-diary')
  ↓ { todayDiary, advice, emotionData, date }
```

### 10.4 이메일 인증 흐름

```
클라이언트
  ↓ POST /users/send-email-verification
  ↓ { email }
서버
  ↓ UsersService.sendEmailVerificationCode()
  ↓ 8자리 인증 코드 생성
  ↓ Redis 저장 (5분 만료)
  ↓ EmailService.sendEmail()
  ↓ 인증 코드 전송
클라이언트
  ↓ POST /users/verify-email
  ↓ { email, verificationCode }
서버
  ↓ UsersService.verifyEmailVerificationCode()
  ↓ Redis에서 코드 조회
  ↓ 코드 검증
  ↓ UsersRepository.updateUserIsVerified()
  ↓ Redis에서 코드 삭제
  ↓ 성공 응답
```

---

## 11. 에러 처리

### 11.1 전역 예외 필터

**파일**: `http-exception.filter.ts`

**응답 형식**:
```json
{
  "success": false,
  "message": "에러 메시지",
  "errorCode": "ERROR_CODE",
  "statusCode": 400,
  "data": null,
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

### 11.2 로깅

**로그 레벨**:
- `error`: 서버 에러 (5xx)
- `warn`: 클라이언트 에러 (4xx)
- `log`: 일반 정보
- `debug`: 디버깅 정보

**로그 대상**:
- 콘솔 (개발)
- 파일 (프로덕션, 선택적)

---

## 12. 성능 최적화

### 12.1 데이터베이스

- **커넥션 풀**: 최대 20개
- **인덱싱**: 이메일, 사용자 ID, 날짜
- **쿼리 최적화**: 관계 로딩 최적화

### 12.2 캐싱

- **Redis**: 토큰 블랙리스트, 인증 코드, nonce
- **메모리**: 세션 데이터, 프레임 버퍼

### 12.3 비디오 처리

- **세그먼트 업로드**: 비동기 처리
- **디스크 버퍼링**: 메모리 부하 감소
- **동시성 제어**: 세션 제한, 레이트 리미팅

### 12.4 LLM 호출

- **레이트 리미팅**: 최소 10초 간격
- **스트리밍**: 실시간 응답
- **캐싱**: 대화 히스토리 관리

---

## 13. 모니터링

### 13.1 헬스체크

**엔드포인트**: `GET /health`

**체크 항목**:
- 서버 상태
- 데이터베이스 연결
- Redis 연결

### 13.2 메트릭

**수집 항목**:
- 활성 세션 수
- 메모리 사용량
- API 호출 횟수
- 에러 발생률

### 13.3 로그

**로그 파일**: `./logs/`

**로그 형식**: JSON (선택적)

---

## 14. 개발 가이드

### 14.1 로컬 개발

```bash
# 의존성 설치
npm install

# 개발 서버 시작
npm run start:dev

# 디버그 모드
npm run start:debug

# 빌드
npm run build

# 프로덕션 실행
npm run start:prod
```

### 14.2 Docker 개발

```bash
# Docker Compose 시작
docker-compose up -d

# 로그 확인
docker-compose logs -f app

# 중지
docker-compose down

# 볼륨 포함 중지
docker-compose down -v
```

### 14.3 데이터베이스 마이그레이션

```bash
# 동기화 (개발용)
# TypeORM synchronize 옵션 사용

# 프로덕션 마이그레이션
# 별도 마이그레이션 툴 필요
```

---

## 15. 보안 권장사항

### 15.1 환경변수

- 모든 시크릿 키는 32바이트 이상
- 프로덕션에서는 강력한 랜난 값 사용
- .env 파일은 .gitignore에 포함

### 15.2 HTTPS

- 프로덕션에서는 HTTPS 필수
- SSL/TLS 인증서 사용

### 15.3 의존성

- 정기적으로 의존성 업데이트
- 취약점 스캔 (npm audit)

### 15.4 입력 검증

- 모든 사용자 입력 검증
- SQL Injection 방지 (TypeORM 파라미터화)
- XSS 방지 (HTML sanitization)

---

## 16. 트러블슈팅

### 16.1 데이터베이스 연결 실패

- 환경변수 확인 (DB_HOST, DB_PORT, etc.)
- PostgreSQL 컨테이너 상태 확인
- 네트워크 연결 확인

### 16.2 Redis 연결 실패

- Redis 컨테이너 상태 확인
- 비밀번호 확인
- 네트워크 연결 확인

### 16.3 비디오 스트리밍 지연

- 세션 수 확인 (최대 50개)
- 메모리 사용량 확인
- 네트워크 대역폭 확인

### 16.4 LLM API 호출 실패

- API 키 확인
- 할당량 확인
- 네트워크 연결 확인

---

## 17. 향후 개선사항

### 17.1 보안

- API Gateway 도입
- WAF (Web Application Firewall)
- 더 강력한 레이트 리미팅

### 17.2 성능

- CDN 도입
- 로드 밸런싱
- 데이터베이스 리플리카

### 17.3 모니터링

- APM 도입 (Datadog, New Relic)
- 로그 집계 (ELK Stack)
- 메트릭 대시보드 (Grafana)

### 17.4 기능

- WebSocket 인증 강화
- 파일 업로드 크기 제한
- 더 다양한 소셜 로그인 지원

---

## 18. 보안 및 안정성 개선사항

### 18.1 인증 및 보안 강화

**WebSocket 인증**
- VideoGateway에 JWT 토큰 검증 추가
- 연결 시 토큰 필수 (Bearer 토큰 또는 auth.token)
- 사용자 ID 검증으로 세션 하이재킹 방지
- 인증 실패 시 연결 즉시 종료

**로그인 시도 제한**
- Redis 기반 로그인 실패 횟수 추적
- 최대 5회 실패 시 15분 계정 잠금
- 환경변수로 설정 가능 (`MAX_LOGIN_ATTEMPTS`, `LOGIN_LOCKOUT_TIME`)
- 성공 시 실패 횟수 초기화
- Brute Force 공격 방지

**비밀번호 관리**
- 비밀번호 변경 기능 (현재 비밀번호 검증 필요)
- 비밀번호 재설정 기능 (이메일 기반)
- 보안 토큰 (15분 유효, Redis 저장)
- 재설정 토큰 사용 후 즉시 삭제
- 로컬 계정만 비밀번호 변경 가능

### 18.2 데이터베이스 무결성

**외래 키 제약조건**
- User-LocalAuth: CASCADE 삭제
- User-SocialAuth: CASCADE 삭제
- User-Diary: CASCADE 삭제
- 고아 레코드 방지
- 데이터 일관성 보장

**연결 재시도 로직**
- 최대 5회 재시도 (환경변수 `DB_MAX_RETRIES`)
- 지수 백오프 (2초, 4초, 8초...)
- 상세 로깅으로 디버깅 지원
- 연결 상태 검증 (`healthCheck`)

**커넥션 풀 설정**
- 환경변수로 동적 설정
- `DB_POOL_SIZE`: 기본 20
- `DB_POOL_MAX`: 기본 50
- `DB_POOL_MIN`: 기본 5
- `DB_IDLE_TIMEOUT`: 기본 30초
- `DB_CONNECTION_TIMEOUT`: 기본 10초

**트랜잭션 관리**
- 사용자 생성: User + LocalAuth/SocialAuth를 하나의 트랜잭션으로 처리
- 실패 시 자동 롤백으로 데이터 일관성 보장
- QueryRunner를 통한 트랜잭션 제어

### 18.3 외부 API 안정성

**LLM API 재시도**
- 최대 3회 재시도 (환경변수 `LLM_MAX_RETRIES`)
- 지수 백오프 (1초, 2초, 4초...)
- 클라이언트 에러 (400, 401, 403) 시 재시도 안 함
- 레이트 리미팅 (최소 10초 간격)

**Redis 연결 안정성**
- 내장 재시도 로직 (최대 10회)
- 지수 백오프 (최대 3초)
- READONLY 에러 시 자동 재연결
- 요청별 최대 3회 재시도
- 연결 상태 모니터링

### 18.4 파일 업로드 보안

**크기 제한**
- 프로필 이미지: 최대 5MB
- MIME 타입 검증 (jpeg, png, jpg, gif, webp)
- Multer FileInterceptor 적용

### 18.5 비디오 스트리밍 최적화

**바이너리 전송**
- Base64 직렬화 제거로 33% 전송량 감소
- ArrayBuffer 직접 전송 지원
- 기존 Base64 호환성 유지 (하위 호환)
- 프레임 버퍼를 Buffer로 유지하여 불필요한 변환 제거

**적응형 세그먼트 크기**
- 네트워크 지연 시간 기반 동적 조절
- 최근 10개 샘플의 평균 지연 시간 계산
- 지연 시간 <500ms: 1초 간격 (빠른 네트워크)
- 지연 시간 <2000ms: 5초 간격 (기본)
- 지연 시간 <5000ms: 7.5초 간격 (느린 네트워크)
- 지연 시간 >5000ms: 10초 간격 (매우 느린 네트워크)
- 20% 이상 변화 시에만 조절 (불필요한 변경 방지)
- 환경변수로 설정 가능 (`MIN_SEGMENT_INTERVAL_MS`, `MAX_SEGMENT_INTERVAL_MS`)

**향후 개선 계획**
- WebP 압축: 품질 유지하면서 50-70% 크기 감소 (sharp 라이브러리 필요)
- 델타 인코딩: 정적 화면에서 이전 프레임과 차이만 전송

### 18.6 환경변수 추가

```env
# 로그인 시도 제한
MAX_LOGIN_ATTEMPTS=5
LOGIN_LOCKOUT_TIME=900000

# 데이터베이스 재시도
DB_MAX_RETRIES=5
DB_RETRY_DELAY_MS=2000
DB_POOL_SIZE=20
DB_POOL_MAX=50
DB_POOL_MIN=5
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=10000

# LLM 재시도
LLM_MAX_RETRIES=3
LLM_RETRY_DELAY_MS=1000

# 비밀번호 재설정
FRONTEND_URL=https://soulmate.kro.kr

# 비디오 스트리밍 최적화
MIN_SEGMENT_INTERVAL_MS=1000
MAX_SEGMENT_INTERVAL_MS=10000
VIDEO_SEGMENT_UPLOAD_INTERVAL_MS=5000
```

---

## 19. 테스트 및 CI/CD

### 19.1 테스트 프레임워크

**Jest 설정**
- 단위 테스트 및 통합 테스트 지원
- 커버리지 보고 (text, lcov, html 형식)
- 70% 커버리지 임계값 (branches, functions, lines, statements)
- 테스트 파일 패턴: `*.spec.ts`, `*.test.ts`
- 데이터베이스 관련 파일 제외

**테스트 스크립트**
```bash
npm test          # 단위 테스트 실행
npm run test:cov  # 커버리지 포함 테스트
npm run test:watch # 감시 모드 테스트
```

### 19.2 CI/CD 파이프라인

**GitHub Actions 워크플로우**
- **Test Job**: 린팅, 단위 테스트, 커버리지 업로드
- **Build Job**: 애플리케이션 빌드, 아티팩트 업로드
- **Deploy Job**: 테스트/빌드 통과 후 EC2 서버 배포

**트리거 조건**
- Push: dev, main 브랜치
- Pull Request: dev, main 브랜치

**배포 조건**
- 테스트 통과
- 빌드 성공
- dev 또는 main 브랜치로 push

**코드커버리지**
- Codecov에 자동 업로드
- PR 시 커버리지 리포트 표시

### 19.3 테스트 커버리지 목표

**현재 상태**
- 테스트 프레임워크 설정 완료
- CI/CD 파이프라인 구축 완료
- 커버리지 리포팅 설정 완료

**향후 작업**
- AuthService 단위 테스트 추가
- UsersService 단위 테스트 추가
- DiariesService 단위 테스트 추가
- Video 스트리밍 통합 테스트 추가
- E2E 테스트 추가

---

## 20. 참고 자료

- [NestJS 문서](https://docs.nestjs.com/)
- [TypeORM 문서](https://typeorm.io/)
- [Socket.io 문서](https://socket.io/docs/)
- [Google Cloud Speech-to-Text](https://cloud.google.com/speech-to-text)
- [Google Gemini API](https://ai.google.dev/gemini-api/docs)
- [AWS SDK v3](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/)

---

**문서 버전**: 1.0  
**최종 수정일**: 2024-01-07  
**작성자**: Cascade AI Assistant

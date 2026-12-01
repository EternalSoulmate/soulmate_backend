# 소울메이트 백엔드 아키텍처 문서

<p align="center"><img src="docs/images/preview.png" width="360" alt="소울메이트 서비스 화면"></p>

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

> **2026-07 갱신**: 아래 코드는 실제 파일(`src/common/databases/postgre/entity/*.ts`)과 대조해 최신화했다. 이전 버전 문서는 `!` definite-assignment assertion, `@VersionColumn`(낙관적 락), `(userId, date)` unique 제약, nullable 컬럼의 명시적 `type` 지정 등 하드닝 세션에서 추가된 내용이 빠져 있었다.

#### User Entity
```typescript
@Entity('users')
export class User extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
    id!: string;                          // UUID 기반 사용자 ID

  @Column({ unique: true })
    email!: string;                       // 이메일 (고유)

  @Column({ type: 'varchar' })
    name!: string;                        // 사용자 이름

  @Column({ type: 'varchar', nullable: true })
    profileImage!: string | null;         // 프로필 이미지 URL (S3)

  @Column({ type: 'boolean', default: false })
    isVerified!: boolean;                 // 이메일 인증 여부

  // 동시 프로필 수정 시 lost update를 막기 위한 낙관적 락
  @VersionColumn()
    version!: number;

  @OneToOne(() => LocalAuth, (localAuth) => localAuth.user, {
    cascade: true,
    onDelete: 'CASCADE',
  })
    localAccount?: LocalAuth;             // 로컬 인증 계정

  @OneToOne(() => SocialAuth, (socialAuth) => socialAuth.user, {
    cascade: true,
    onDelete: 'CASCADE',
  })
    socialAccount?: SocialAuth;           // 소셜 인증 계정

  @OneToMany(() => Diary, (diary) => diary.user)
    diaries?: Diary[];
}
```

#### LocalAuth Entity
```typescript
@Entity('localAuth')
export class LocalAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column()
    password!: string;                    // bcrypt 해시된 비밀번호

  @Column({ name: 'userId' })
    userId!: string;                      // User ID (외래 키)

  @OneToOne(() => User, (user) => user.localAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
    user!: User;                          // 연결된 사용자 (@JoinColumn이 userId에 유니크 인덱스를 자동 생성)
}
```

#### SocialAuth Entity
```typescript
@Entity('socialAuth')
export class SocialAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column({ type: 'varchar' })
    socialId!: string;                    // 소셜 플랫폼 사용자 ID

  @Column({ type: 'varchar' })
    provider!: Provider;                  // Provider: GOOGLE | KAKAO | APPLE

  @Column({ name: 'userId' })
    userId!: string;                      // User ID (외래 키)

  @OneToOne(() => User, (user) => user.socialAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
    user!: User;                          // 연결된 사용자
}
```

#### Diary Entity
```typescript
@Entity()
@Unique(['userId', 'date'])   // 하루 1사용자 1일기 — 동시 요청 중복 생성을 DB 레벨에서 차단
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column({ type: 'date' })
    date!: Date;                          // 일기 날짜 (시간 정보 없는 순수 날짜)

  @Column('json')
    emotionData!: EmotionData[];          // 감정 데이터 (JSON)

  @Column()
    todayDiary!: string;                  // 일기 내용

  @Column()
    advice!: string;                      // AI 조언

  @Column({ default: false })
    isScrap!: boolean;                    // 스크랩 여부

  @Column({ default: true })
    isPublic!: boolean;                   // 공개 여부

  @Column({ type: 'varchar', nullable: true })
    singURL!: string | null;              // 노래 URL

  @Column({ type: 'varchar', nullable: true })
    image!: string | null;                // 일기 이미지 URL

  @Column({ type: 'int', nullable: true })
    beforeId!: number | null;             // 이전 일기 ID

  @Column({ name: 'userId' })
    userId!: string;

  @ManyToOne(() => User, (user) => user.diaries, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
    user!: User;                          // 작성자
}
```
> `nullable: true` 컬럼(`profileImage`, `singURL`, `image`, `beforeId`)에 `type`을 명시하지 않으면 TypeORM이 TS 유니언 타입(`string | null`)을 `design:type` 리플렉션에서 `Object`로 인식해 `DataTypeNotSupportedError`를 던진다 — 하드닝 세션에서 실제로 겪은 버그([21.6](#216-typeorm이-컬럼-타입을-추론하지-못해-db-연결-자체가-실패하던-버그) 참고).

#### Emotion Entity
```typescript
@Entity()
export class Emotion extends BaseEntity {
  @PrimaryGeneratedColumn()
    id!: number;

  @Column({ type: 'enum', enum: EmotionType })
    emotionType!: EmotionType;            // 감정 타입 (1-7), Diary.entity.ts의 EmotionType을 재사용(re-export)

  @Column()
    imageUrl!: string;                    // 감정 이미지 URL
}
```
> `Emotion`은 사용자가 선택 가능한 "감정 마스터 데이터"(예: 행복=😊 이미지 URL) 테이블이고, `Diary.emotionData`(JSON 컬럼)는 각 일기에 실제 기록된 감정 배열이다 — 서로 다른 목적의 테이블이므로 혼동하지 않도록 주의.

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

> **2026-07 갱신**: 아래는 각 컨트롤러(`auth.controller.ts`, `users.controller.ts`, `diaries.controller.ts`, `emotion.controller.ts`, `app.controller.ts`)의 실제 라우트 데코레이터를 하나씩 대조해 작성했다. 이전 버전 문서는 존재하지 않는 경로(`/users/:id`, `/auth/social/login`, `/users/create-local` 등)를 다수 포함하고 있었다 — RESTful 관습으로 "이랬을 것이다"라고 추측해 작성된 것으로 보이며, 실제 구현과는 달랐다.

#### 인증 관련 (`AuthController`, prefix `/auth`)
- `POST /auth/login` - 로그인 (로컬/소셜 통합. `LoginDto`의 `provider` 필드로 분기하며, 소셜 로그인 전용 별도 엔드포인트는 없음)
- `GET /auth/social-auth/:provider/callback` - 소셜 OAuth 콜백 헬퍼. 실제 토큰 발급은 하지 않고, 받은 `code`를 `/auth/login`으로 다시 보내라는 안내 JSON만 반환
- `POST /auth/refresh` - 토큰 갱신 (refresh 토큰 rotation 포함)
- `DELETE /auth/logout` - 로그아웃 (`@UseGuards(AuthGuard)`, refresh 토큰 블랙리스트 등록)

#### 사용자 관련 (`UsersController`, prefix `/users`)
- `GET /users` - **현재 로그인한 사용자** 정보 조회 (`@UseGuards(AuthGuard)`, `:id` 파라미터 없이 JWT의 사용자만 조회 — 타인 조회 불가)
- `GET /users/email?email=` - 이메일 인증 코드 발송 (레이트 리밋 적용)
- `POST /users/local` - 로컬 계정 생성 (`multipart/form-data`, `profileImage` 파일 업로드 지원, 5MB 제한)
- `POST /users/social` - 소셜 계정 생성 (동일하게 프로필 이미지 업로드 지원)
- `POST /users/email?email=&verificationCode=` - 이메일 인증 코드 검증
- `PATCH /users` - 본인 정보 수정 (`@UseGuards(AuthGuard)`, `:id` 없음 — 자기 자신만 수정 가능)
- `POST /users/change-password` - 비밀번호 변경 (`@UseGuards(AuthGuard)`)
- `POST /users/request-password-reset` - 비밀번호 재설정 요청 (레이트 리밋 적용)
- `POST /users/reset-password` - 비밀번호 재설정 실행
- `PATCH /users/restore` - 삭제된 계정 복구
- `DELETE /users` - 본인 계정 삭제/soft delete (`@UseGuards(AuthGuard)`, `:id` 없음)

#### 일기 관련 (`DiariesController`, prefix `/diaries`, **컨트롤러 전체에 `@UseGuards(AuthGuard)` 적용**)
- `GET /diaries?page=&limit=` - 로그인한 사용자 본인 일기 목록 조회 (페이지네이션, 기본 page=1/limit=20)
- `GET /diaries/user` - 본인 전체 일기 조회 (경로에 `:userId`는 없음 — JWT 사용자로 스코프)
- `GET /diaries/month?year=&month=` - 월별 일기 요약(날짜+감정데이터) 조회
- `GET /diaries/date?year=&month=&date=` - 특정 날짜 일기 상세 조회
- `POST /diaries` - 일기 생성
- `PATCH /diaries/:id` - 일기 수정 (소유자 검증, 타인 소유 시 404)
- `DELETE /diaries/:id` - 일기 삭제 (소유자 검증, 타인 소유 시 404)

#### 감정 관련 (`EmotionController`, prefix `/emotion` — **`/emotions`가 아님**, 컨트롤러 전체에 `@UseGuards(AuthGuard)` 적용)
- `GET /emotion` - 감정 마스터 데이터 목록 조회
- `POST /emotion` - 감정 마스터 데이터 생성
- `PATCH /emotion/:id` - 감정 수정 (`@Param('id', ParseIntPipe)`로 경로 파라미터를 받는다 — 예전엔 `@Query() emotionId`로 잘못 받아 경로의 `:id`가 무시되던 버그가 있었으나 [섹션 30.6](#306-그-외-발견-및-수정한-것들-요약)에서 수정. 존재하지 않는 id를 수정하면 `NotFoundException`을 던진다 — [섹션 31.2](#312-병렬-에이전트-전수-재검토에서-찾은-실사용-버그들-총-14건) 참고)
- `DELETE /emotion/:id` - 감정 삭제 (동일하게 경로 파라미터 정상 바인딩, 존재하지 않는 id면 `NotFoundException`)

#### 헬스체크 / 루트 (`AppController` prefix 없음 + `HealthController` prefix `/health`)
- `GET /` - 루트 경로, 서버 기동 확인용 (`AppController.getHello`)
- `GET /health` - `HealthController.check()`가 등록한 헬스체크(DB `SELECT 1` + Redis `PING` 모두 확인). 예전엔 `AppController`도 `@Get('health')`로 같은 경로를 중복 등록하고 있었는데([섹션 30.6](#306-그-외-발견-및-수정한-것들-요약)에서 정리), DB만 체크하던 `AppController` 쪽 핸들러를 제거하고 DB+Redis를 모두 체크하는 `HealthController` 쪽만 남겼다 — 이 부팅 시나리오는 실제로 `npm run start:dev`를 돌려 `/health`가 200을 반환하는 것까지 확인했다([섹션 31.1](#311-실행-기반-검증에서만-드러난-버그들)).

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

**설정** (`postgre.config.ts` 실제 코드, 2026-07 갱신):
```typescript
{
  type: 'postgres',
  host: process.env.DB_HOST,
  port: getIntEnv('DB_PORT', 5432),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  synchronize: process.env.NODE_ENV !== 'production',   // production이 아니면 전부 sync (test/staging 포함 주의)
  poolSize: getIntEnv('DB_POOL_SIZE', 20),
  extra: {
    max: getIntEnv('DB_POOL_MAX', 50),
    min: getIntEnv('DB_POOL_MIN', 5),
    idleTimeoutMillis: getIntEnv('DB_IDLE_TIMEOUT', 30000),
    connectionTimeoutMillis: getIntEnv('DB_CONNECTION_TIMEOUT', 10000),
  },
  logging: process.env.NODE_ENV === 'development',
}
```
> `synchronize`는 `NODE_ENV === 'development'`가 아니라 `NODE_ENV !== 'production'`이다 — 즉 `NODE_ENV`가 `test`, `staging` 등 `production`이 아닌 값이면 전부 스키마 자동 동기화가 켜진다. 프로덕션 배포 환경변수에서 `NODE_ENV=production`이 정확히 설정돼 있는지가 중요(아니면 배포 시 스키마가 예기치 않게 변경될 수 있음).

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

> **2026-07 갱신**: `security.module.ts`/`security.middleware.ts` 실제 코드로 대조. 이전 버전 문서의 제외 경로 목록이 실제와 달랐다.

**적용 범위**: 두 겹의 제외 로직이 함께 동작한다 (`security.module.ts` + `security.middleware.ts` 실제 코드로 대조).

1) NestJS `MiddlewareConsumer` 레벨 (`security.module.ts`, 이 경로들은 미들웨어 자체가 아예 실행되지 않음):
```typescript
consumer
  .apply(SecurityMiddleware)
  .exclude('health', 'api(/)?', 'auth/login', 'users/email')
  .forRoutes('*');
```
2) 미들웨어 내부의 이중 체크 (`security.middleware.ts:13`, 위 1)과 별개로 한 번 더 걸러줌):
```typescript
if (req.path === '/health' || req.path === '/' || req.path.startsWith('/api')) {
  return next();
}
```

두 체크를 합치면 실질적으로 제외되는 경로는 `GET /`(루트), `GET /health`, `auth/login`(로그인), `users/email`(이메일 인증 코드 발송/검증)이다. `/`는 NestJS 레벨 exclude 목록엔 없지만 미들웨어 내부 체크 덕분에 결과적으로 제외된다 — 그래서 Docker `HEALTHCHECK`(`curl -f http://localhost:3000/`)와 `docker-compose.yml`의 healthcheck가 서명 헤더 없이도 정상 통과한다.
- `'api(/)?'` / `req.path.startsWith('/api')` 둘 다 `/api` 프리픽스를 겨냥한 것으로 보이지만, 이 프로젝트는 `main.ts`에서 `setGlobalPrefix`를 호출하지 않아 **`/api` 프리픽스 자체가 존재하지 않는다** — 즉 이 부분은 실질적으로 아무 라우트에도 매치되지 않는 죽은 코드다(추측컨대 과거 또는 예정된 API 버저닝 대비용으로 남겨둔 것으로 보임).
- `forRoutes('*')`이므로 나머지 `/diaries`, `/emotion`, `GET/PATCH·DELETE /users`, `/auth/refresh`, `/auth/logout` 등 거의 모든 API가 HMAC 서명 미들웨어의 적용을 받는다. `test/auth-users-diaries.e2e-spec.ts`는 `SecurityModule`을 조립하지 않은 테스트 모듈로 실행되어 이 미들웨어를 전혀 거치지 않는다 — 실제 프로덕션 요청 경로를 100% 재현한 것은 아니라는 뜻이므로 별도 caveat로 남긴다. 이후 세션에서 `SecurityModule`을 포함한 실제 `AppModule` 전체를 부팅시켜 `/health` 등 기본 라우트는 검증했지만([섹션 31.1](#311-실행-기반-검증에서만-드러난-버그들)), HMAC 서명 헤더를 실제로 붙여 보내는 통합 시나리오까지는 검증하지 못했다 — [섹션 32.B](#b-이-환경에서는-실제로-실행해볼-수-없는-것-실제-배포서비스-환경이-있어야-확인-가능) 참고.

**검증 순서**:
1. 보안 헤더 존재 확인 (`x-signature`, `x-timestamp`, `x-nonce`)
2. 타임스탬프 검증 (±30초 허용)
3. Nonce 검증 (중복 방지, Redis/메모리)
4. HMAC 서명 검증 (길이가 다른 서명은 `timingSafeEqual` 호출 전에 먼저 걸러 `RangeError`를 방지하도록 하드닝됨)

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

> **2026-07 갱신**: `src/common/config/env.config.ts`의 `REQUIRED_ENV_VARS`, `.env.example`, 그리고 각 서비스 파일의 `process.env` 참조를 grep으로 대조해 다시 작성했다.

### 진짜 필수 환경변수 (`env.config.ts`의 `REQUIRED_ENV_VARS` — 없으면 `ConfigModule` 부팅 시 즉시 크래시)

```env
DB_HOST=
DB_USERNAME=
DB_PASSWORD=
DB_NAME=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_S3_BUCKET_NAME=
S3_BUCKET_NAME=
GOOGLE_CLOUD_PROJECT_ID=
GOOGLE_CLOUD_KEYFILE_PATH=
EMAIL_USER=
EMAIL_PASSWORD=
JWT_SECRET=
JWT_REFRESH_SECRET=
AI_API_GATEWAY_URL=
HMAC_SECRET_KEY=
ENCRYPTION_KEY=
```

> ⚠️ **실제 코드 이슈**: `JWT_REFRESH_SECRET`은 `REQUIRED_ENV_VARS`에 포함되어 있어 없으면 앱이 부팅조차 안 되지만, 실제로 `auth.jwt.service.ts`는 access/refresh 토큰 모두 `process.env.JWT_SECRET` 하나만 사용해서 서명한다(`process.env.JWT_REFRESH_SECRET`을 읽는 코드는 어디에도 없다 — grep으로 확인). 즉 **필수라고 강제하면서 실제로는 쓰이지 않는 죽은 환경변수**다. 마찬가지로 `AWS_S3_BUCKET_NAME`과 `S3_BUCKET_NAME`도 이름이 다른 두 변수가 둘 다 필수인데, `s3Connect.ts`는 `AWS_S3_BUCKET_NAME`을 우선 사용하고 `video-s3.service.ts`는 `S3_BUCKET_NAME`만 읽는 등 파일마다 참조하는 변수명이 다르다 — 배포 시 두 값을 반드시 동일하게 채워야 안전하다.

### 선택 환경변수 (기본값 있음, 코드 곳곳에서 `process.env`/`getIntEnv`로 직접 참조 — `env.config.ts`를 거치지 않는 것도 많음)

```env
PORT=3000
NODE_ENV=development

DB_PORT=5432
DB_POOL_SIZE=20
DB_POOL_MAX=50
DB_POOL_MIN=5
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=10000

REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_PREFIX=soulmate:
REDIS_LOCAL_PORT=6380

JWT_ACCESS_EXPIRES_IN=1h
JWT_REFRESH_EXPIRES_IN=7d
JWT_SALT=10

CORS_ORIGIN=http://localhost:3000,http://localhost:3001,https://soulmate.kro.kr

EMAIL_SERVICE=gmail

AWS_REGION=ap-northeast-2

GEMINI_API_KEY=

MAX_CONCURRENT_SESSIONS=50
MAX_QUEUE_SIZE=20
MAX_REQUESTS_PER_SECOND=500
VIDEO_FRAME_BUFFER_SIZE=300
VIDEO_SEGMENT_UPLOAD_INTERVAL_MS=5000
MAX_SESSION_MEMORY_MB=100

LLM_MIN_API_CALL_INTERVAL=10000
LLM_FLASH_MODEL=gemini-2.5-flash-lite      # 다른 LLM_*_MODEL의 최종 폴백값
LLM_DIARY_MODEL=
LLM_REALTIME_DIARY_MODEL=
LLM_FINAL_DIARY_MODEL=
LLM_EMOTION_MODEL=
LLM_CUSTOM_PROMPT_MODEL=

AUTH_RATE_LIMIT=100
AUTH_RATE_TTL=60000
```
> `MAX_QUEUE_SIZE`는 이전 문서에 `100`으로 적혀 있었지만 `video.service.ts:99`의 실제 기본값은 `20`이다. `SESSION_TIMEOUT_MS`라는 이름의 환경변수는 코드 어디에도 없다(세션 타임아웃은 다른 상수/로직으로 관리되는 것으로 보임 — 실제 세션 타임아웃 동작을 확인하려면 `video.service.ts`의 타임아웃 관련 로직을 직접 실행해봐야 한다).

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

앱 전체의 에러 응답은 `HttpErrorFilter`(`src/common/exceptions/http-exception.filter.ts`) 하나로 통일되어 있다. `main.ts`에서 `app.useGlobalFilters(new HttpErrorFilter())`로 등록되며, `@Catch()`(인자 없음)로 **모든 예외**를 잡는다:
- `HttpException`(및 서브클래스): `getStatus()`/`getResponse()`에서 상태코드·메시지·errorCode를 추출.
- `QueryFailedError`(TypeORM/Postgres 에러): unique violation(`23505`)은 409 CONFLICT로, 그 외는 500 DATABASE_ERROR로 매핑.
- 그 외 알 수 없는 예외: 500 + 범용 메시지.

모든 경우 응답 스키마는 하나로 고정된다:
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

> 이전엔 이 필터와 별개로 다른 응답 스키마(`{code, path, method, error, ...}`)를 가진 `ExceptionsFilter`가 `FiltersModule`(`APP_FILTER` provider)을 통해 동시에 전역 등록되어 있어서, 어느 쪽이 실제로 응답을 만드는지 코드만 봐서는 결론이 안 나는 상태였다. `HttpErrorFilter`를 `@Catch(HttpException)`에서 `@Catch()`로 확장해 `ExceptionsFilter`의 역할(DB 에러 처리)까지 흡수하고, `FiltersModule`/`ExceptionsFilter` 파일 자체를 삭제해서 이 모호함을 근본적으로 없앴다. 자세한 경위는 [섹션 21.10](#2110-전역-예외-필터가-두-개-동시에-등록되어-있던-문제-발견-후-하나로-통합) 참고.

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

`GET /health`는 `HealthController.healthCheck()` 하나로 통일되어 있다(`@Controller('health')` + `@Get()`) — DB `SELECT 1` + **Redis**(`redisConnection.healthCheck()`)를 모두 체크하고, 두 의존성 모두 `@Optional()`로 주입해 하나가 없어도 나머지는 계속 체크한다. 예전엔 `AppController`도 `@Get('health')`로 같은 경로를 중복 등록하고 있었는데(DB만 체크하는 더 얕은 버전) [섹션 30.6](#306-그-외-발견-및-수정한-것들-요약)에서 제거했다. 실제로 `npm run start:dev`로 부팅시켜 `/health`가 200과 함께 `{status, database, redis}`를 반환하는 것까지 확인했다([섹션 31.1](#311-실행-기반-검증에서만-드러난-버그들)).

**체크 항목**:
- 서버 상태
- 데이터베이스 연결
- Redis 연결 (`HealthController` 한정)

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
- Redis 기반 로그인 실패 횟수 추적 (`auth.service.ts`)
- 최대 5회 실패 시 15분 계정 잠금
- 환경변수로 설정 가능 (`MAX_LOGIN_ATTEMPTS`, `LOGIN_LOCKOUT_TIME_SECONDS` — 2026-07 확인: 실제 변수명은 `LOGIN_LOCKOUT_TIME`이 아니라 `LOGIN_LOCKOUT_TIME_SECONDS`이고 단위도 밀리초가 아닌 **초**다. 기본값 `15 * 60` = 900초)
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
LOGIN_LOCKOUT_TIME_SECONDS=900   # 단위: 초 (이전 문서엔 LOGIN_LOCKOUT_TIME=900000으로 잘못 기재돼 있었음)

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

**현재 상태 (업데이트됨 — 아래 21장 참고)**
- 유닛 테스트 123개(14개 파일): auth/users/diaries/emotion 서비스, guard, jwt, crypto, 소셜 로그인 3종, video/llm 핵심 로직
- e2e 테스트 15개: 실제 Postgres/Redis 컨테이너 + 실제 HTTP 요청으로 회원가입~로그인~일기 CRUD~IDOR 방지까지 검증
- CI/CD 파이프라인 구축 완료, 배포 이미지 재사용 문제까지 수정 완료

**남은 작업**
- Video 스트리밍/LLM의 외부 API 의존 부분(Gemini, Google STT, Lambda) 실통합 테스트 — 실제 자격증명 필요, 이번 세션에선 mock으로 로직만 검증
- 컨트롤러/게이트웨이 계층 e2e 커버리지 확대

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

---

## 21. 하드닝 세션 — 실전 디버깅 사례 (면접에서 바로 쓸 수 있는 소재)

아래는 전체 코드베이스에 대해 보안/동시성/DB/테스트 하드닝 작업을 진행하면서 **실제로 발견하고 고친 버그**들이다.
전부 코드 리뷰만으로는 놓치기 쉽고, 타입 체크를 강화하거나 실제로 테스트를 돌려봐야 드러나는 종류라 "어떻게 발견했는가"까지 같이 정리했다.

### 21.1 로컬 로그인이 100%의 확률로 실패하던 버그

```ts
// users.repository.ts / auth.repository.ts (수정 전)
async findUserById(id: string): Promise<User> {
  return this.userRepository.findOne({ where: { id } });   // relations 옵션 누락
}
```
```ts
// auth.service.ts — login()
if (!user.localAccount || !user.localAccount.password) {   // localAccount가 항상 undefined
  throw new InvalidPasswordException();                     // 비밀번호를 맞게 입력해도 항상 여기로 빠짐
}
```

`localAccount`는 `@OneToOne` 관계라 `relations` 옵션을 명시해야만 로드된다. 이게 빠져 있어서 **이메일/비밀번호로 가입한 사용자는 비밀번호를 정확히 입력해도 항상 로그인이 실패**했다.

**발견 경위**: `strictNullChecks`를 켜서 "`user.localAccount`가 possibly undefined"라는 컴파일 경고가 떴을 때, 이를 그냥 옵셔널 체이닝(`?.`)으로 눌러버리지 않고 "왜 undefined일 수 있는가, 실제로 undefined면 무슨 일이 생기는가"를 추적하다가 발견. 타입 경고가 로직 버그의 신호였던 케이스.

### 21.2 다이어리 IDOR (Insecure Direct Object Reference)

```ts
// diaries.controller.ts (수정 전)
@Patch(':id')
async updateDiary(@Param('id') id: number, @Body('todayDiary') todayDiary: string) {
  return this.diariesService.updateDiary(id, todayDiary);   // 요청자가 누구인지 전혀 확인 안 함
}
```

`Diary.id`가 순차 증가하는 숫자 PK라, 로그인한 사용자라면 누구나 ID를 1씩 늘려가며 **다른 사람의 일기를 수정/삭제**할 수 있었다. 소유자 검증을 추가하고, "존재하지 않음"과 "권한 없음"을 **의도적으로 같은 404**로 응답하도록 했다 — 403을 따로 주면 공격자가 "이 ID는 존재는 하는구나"를 스캔으로 알아낼 수 있기 때문(정보 노출 최소화 원칙).

```ts
if (!diary || diary.userId !== userId) {
  throw DiariesException.DiaryNotFound();   // 두 경우를 구분 없이 동일하게 응답
}
```

### 21.3 JWT access/refresh 토큰이 구분되지 않던 문제

access 토큰과 refresh 토큰이 같은 secret, 같은 payload로 서명되어 있어 **서로 바꿔 쓸 수 있었다.** `type: 'access' | 'refresh'` 클레임을 추가하고, 각 엔드포인트에서 타입을 검증하도록 분리. 더불어 이미 구현되어 있었지만 어디서도 호출되지 않던 `AuthRedisService`(refresh 토큰 저장/조회/블랙리스트)를 실제로 연결해서, 로그인 시 토큰 추적 시작 → `/auth/refresh` 성공 시 토큰 로테이션(기존 삭제 + 신규 저장) → 로그아웃 시 추적 목록에서 제거가 실제로 동작하도록 만들었다.

### 21.4 자기가 던진 예외를 자기 catch가 삼키던 버그 (2건, 같은 패턴)

`AuthGuard`의 rate limit 체크와 블랙리스트 체크가 각각 아래와 같았다:

```ts
try {
  if (isBlacklisted) throw new InvalidTokenException();  // 판정 결과로 던진 예외를
} catch (redisError) {
  console.warn('Redis 실패, 계속 진행');                    // Redis "장애" 처리용 catch가 그대로 삼켜버림
}
```

"Redis 자체가 죽었을 때 서비스 가용성을 지키기 위한 fail-open" 의도로 짠 코드인데, 정상적으로 판정된 "차단해야 함" 신호까지 같은 블록에서 삼켜져서 **rate limit도 토큰 블랙리스트도 실질적으로 한 번도 작동한 적이 없었다.** Redis 조회 자체의 실패와 판정 로직을 분리해서 고쳤다. 유닛 테스트를 작성하며 "정말 차단되는지"를 직접 assert하다가 발견 — 코드를 눈으로 읽기만 해서는 "try/catch가 있으니 안전하겠지"로 넘어가기 쉬운 유형.

### 21.5 `DB_DATABASE` vs `DB_NAME` — 앱이 부팅할 때마다 크래시

환경변수 검증 로직(`env.config.ts`)은 `DB_DATABASE`가 필수라고 검사하는데, 실제 DB 연결 설정(`postgre.config.ts`)과 `docker-compose.yml`은 `DB_NAME`을 쓰고 있었다. 즉 `DB_DATABASE`는 아무도 설정해준 적 없는 이름이라 **앱이 시작할 때마다 "필수 환경변수 누락"으로 크래시**하는 상태였다. 이름을 `DB_NAME`으로 통일.

### 21.6 TypeORM이 컬럼 타입을 추론하지 못해 DB 연결 자체가 실패하던 버그

nullable 컬럼을 `string | null`처럼 타입 안전하게 고치는 과정에서, `@Column()`에 `type`을 명시하지 않은 컬럼들이 있었다:

```ts
@Column({ nullable: true })
  deleteReason!: string | null;   // TypeORM이 design:type 메타데이터로 타입을 추론하려 시도
```

TypeScript의 리플렉션은 **유니온 타입을 `Object`로 뭉갠다.** TypeORM이 이걸 그대로 Postgres 컬럼 타입으로 쓰려다 실패해서 앱이 아예 부팅되지 않았다(`DataTypeNotSupportedError`). 실제 Docker로 Postgres를 띄우고 TypeORM이 진짜로 스키마를 만들게 하는 e2e 테스트를 처음 돌렸을 때 바로 드러났다 — **리포지토리를 mock하는 유닛 테스트로는 절대 잡을 수 없는 종류.** 모든 nullable 컬럼에 `type`을 명시(`type: 'varchar'`, `type: 'int'` 등)해서 해결.

### 21.7 회원가입 API가 프로덕션 설정 그대로 항상 400을 반환하던 버그 (가장 임팩트가 컸던 버그)

```ts
export class CreateUserReqDto {
  @IsEmail() email!: string;
  @IsString() name!: string;
  isVerified: boolean = false;   // 검증 데코레이터가 하나도 없는 필드
}
```

`main.ts`의 전역 `ValidationPipe`는 `whitelist: true, forbidNonWhitelisted: true`다. `class-transformer`가 요청 바디를 DTO 인스턴스로 바꿀 때, `isVerified`는 **클라이언트가 보내지 않아도 클래스 필드 기본값(`= false`) 때문에 인스턴스에 프로퍼티가 생겨버리고**, `class-validator`는 "검증 데코레이터가 없는 프로퍼티가 존재"를 "허용 안 된 프로퍼티"로 간주해 400을 던진다.

```
POST /users/local → 400 { "message": ["property isVerified should not exist"] }
```

서비스 코드를 확인해보니 이 필드는 실제로 어디서도 읽히지 않는 죽은 필드였다(가입 로직은 `isVerified: false`를 직접 하드코딩). **이건 실제 Postgres/Redis를 띄우고 진짜 HTTP 요청을 보내는 e2e 테스트를 작성하다가 발견했다** — 유닛 테스트는 컨트롤러의 `ValidationPipe` 자체를 거치지 않기 때문에 절대 잡을 수 없는 버그였다. `whitelist` + `forbidNonWhitelisted` + "데코레이터 없는 기본값 필드"의 조합이 만드는 전형적인 함정.

### 21.8 CI가 빌드한 이미지를 배포 시엔 안 쓰던 문제

GitHub Actions가 `production` 타겟으로 이미지를 빌드해서 Docker Hub에 푸시하는 job은 있었지만, 배포 job은 그 이미지를 pull하는 대신 **EC2 서버에서 매번 `development` 타겟으로 재빌드**하고 있었다(`docker-compose.yml`의 `app` 서비스에 `image:`가 없이 `build:`만 있었음). `docker-compose.prod.yml`을 별도로 분리해서 CI가 푸시한 이미지를 그대로 pull해서 실행하도록 배포 스크립트를 고쳤다.

### 21.9 `@Patch(':id')`인데 `:id`를 아무도 읽지 않던 컨트롤러 (발견 후 수정)

문서 1~20장을 실제 코드와 대조하는 과정에서 발견했다. `emotion.controller.ts`:

```ts
// 수정 전
@Patch(':id')
async updateEmotion(@Query() emotionId: number, @Body() updateEmotionDto: UpdateEmotionDto) {
  return this.emotionService.updateEmotion(emotionId, updateEmotionDto);
}
```

라우트는 `:id`라는 경로 파라미터를 선언해놓고, 정작 핸들러는 `@Param('id')`가 아니라 `@Query() emotionId: number`를 받고 있었다. `@Query()`(괄호 안에 키 이름 없이)는 쿼리스트링 전체를 객체로 바인딩하므로, `emotionId`라는 이름의 파라미터 자체가 사실상 쿼리 객체 전체를 받게 되어 타입도 실제로는 `number`가 아니었다. 클라이언트가 REST 관례대로 `PATCH /emotion/5`만 호출하면 `id`가 서비스 계층에 전혀 전달되지 않는 상태였다.

`diaries.controller.ts`의 `updateDiary`/`deleteDiary`는 다이어리 IDOR을 고칠 때 정확히 `@Param('id') id: number`로 고쳐졌는데, `emotion.controller.ts`는 그 시점에 손대지 않은 파일이라 같은 패턴이 그대로 남아있었다 — "한 곳을 고치면 같은 패턴이 다른 파일에도 있는지 grep으로 확인한다"는 교훈을 남겼고, 실제로 다음 세션에서 전체 재검토 중 찾아서 `@Param('id', ParseIntPipe) emotionId: number`로 수정했다.

### 21.10 전역 예외 필터가 두 개 동시에 등록되어 있던 문제 (발견 후 하나로 통합)

`main.ts`가 `app.useGlobalFilters(new HttpErrorFilter())`로 `HttpErrorFilter`를 등록해두었는데, `app.module.ts`의 `imports`에 있는 `FiltersModule`도 `{ provide: APP_FILTER, useClass: ExceptionsFilter }`로 **완전히 다른 응답 스키마를 가진 또 다른 전역 필터**를 등록하고 있었다. 하나는 `{success, message, errorCode, statusCode, data, timestamp}` 형태, 다른 하나는 `{code, timestamp, path, method, message, error, details}` 형태로 필드명부터 다르다.

두 필터 모두 실제로 프로젝트 안에 살아있는 코드이고 둘 다 전역으로 등록돼 있다 보니, 처음엔 "리팩터링하다 남은 죽은 코드겠지"라고 넘겨짚기 쉬웠다. 하지만 `FiltersModule`이 `app.module.ts`의 `imports` 배열에 실제로 포함돼 있는 것을 확인한 순간, 어느 필터가 실제 응답을 만드는지는 NestJS의 전역 필터 우선순위(임퍼러티브 `useGlobalFilters` vs DI 기반 `APP_FILTER`) 문제로 넘어가는데, 코드만 봐서는 결론이 안 나는 애매한 상태였다.

**최종 해결**: 둘 중 하나를 없애는 대신, `HttpErrorFilter`를 `@Catch(HttpException)`에서 `@Catch()`(모든 예외)로 확장해서 `ExceptionsFilter`가 담당하던 역할(TypeORM `QueryFailedError`의 unique violation을 409로 매핑하는 등)까지 흡수했다. 그리고 `FiltersModule`과 `ExceptionsFilter` 파일 자체를 삭제해서 "필터가 두 개 등록된" 모호한 상태 자체를 원천적으로 제거했다. 이제 앱 전체에서 예외 응답 스키마는 `HttpErrorFilter` 하나로만 결정된다.

---

## 22. 설계 결정과 트레이드오프 (면접 대비 — "왜 그렇게 했나")

**Q. JWT는 무상태(stateless)가 장점인데, 왜 Redis로 상태를 추가했나?**
로그아웃/토큰 폐기처럼 "발급된 토큰을 즉시 무효화"해야 하는 요구사항은 순수 JWT 검증만으로는 원천적으로 불가능하다(서명이 유효하면 만료 전까지는 무조건 유효하다고 판단되므로). Access 토큰은 만료를 짧게(1h) 가져가서 stateless 특성을 최대한 유지하고, "즉시 무효화가 필요한" refresh 토큰만 Redis로 상태를 관리하는 절충안을 택했다. 전부를 stateful하게 만들면 JWT를 쓰는 의미가 없어지고, 전부를 stateless로 두면 로그아웃이 실질적으로 아무 의미가 없어진다.

**Q. TypeORM `@VersionColumn()`을 쓰면 낙관적 락이 자동으로 되는 거 아닌가?**
아니다. `@VersionColumn`은 `save()` 시 버전을 자동 증가시켜줄 뿐, `save()` 자체가 `WHERE version = ?` 조건을 걸어 충돌을 감지해주지는 않는다(엔티티를 optimistic lock 옵션과 함께 조회했을 때만 일부 지원). 그래서 User 프로필 동시 수정 충돌을 실제로 막으려면 QueryBuilder로 직접 조건부 UPDATE를 만들어야 했다:
```ts
.update(User).set({...}).where('id = :id', {id}).andWhere('version = :version', {version: expectedVersion})
// affected === 0 이면 다른 요청이 먼저 수정한 것 → 409 반환
```

**Q. 다이어리 중복 생성 방지를 애플리케이션 로직으로 하지 않고 DB unique 제약으로 한 이유는?**
"오늘 일기가 있는지 조회 → 없으면 생성"을 애플리케이션 레벨에서만 하면, 동시에 두 요청이 둘 다 "없음"을 보고 각자 INSERT를 시도하는 race condition이 생긴다(조회와 삽입 사이에 원자성이 없음). DB unique 제약(`@Unique(['userId', 'date'])`)을 최종 방어선으로 두고, 애플리케이션은 unique violation(Postgres 23505)이 나면 "동시 생성이 일어났구나"로 해석해 update로 자동 전환하도록 했다. **동시성 문제는 애플리케이션 코드보다 DB 제약으로 막는 게 근본적으로 더 신뢰할 수 있다**는 걸 보여줄 수 있는 지점.

**Q. Fail-open과 fail-closed를 어떻게 판단했나?**
Redis 장애 시 rate limit/블랙리스트 체크를 fail-closed(막아버림)로 하면 Redis 하나가 죽었다고 로그인 자체가 전면 중단된다. 가용성을 우선해 fail-open(장애 시엔 체크를 건너뛰고 통과)을 선택했는데, 21.4에서 보듯 이 fail-open 로직을 구현하다가 "정상적인 차단 판정"까지 같이 삼켜버리는 실수를 했었다. **fail-open 자체는 합리적인 선택이었지만, 구현 디테일에서 보안 기능이 무력화될 수 있다는 걸 실제로 겪은 사례.**

---

## 23. 영상 처리 파이프라인 상세 (이번 세션 이전부터 있던 핵심 로직 — 코드 레벨)

### 23.1 프레임 수집 → 세그먼트 병합 → S3 업로드 → 감정분석의 파이프라인

클라이언트가 `video-frame` 이벤트로 프레임을 계속 보내면, `VideoService`는 메모리 버퍼(`frameBuffer: Map<sessionId, VideoFrameData[]>`)에 쌓아두다가, 일정 주기마다(적응형, 아래 23.2 참고) `videoQueue.add('merge-video', {...})`로 **Bull(Redis 기반 큐)에 작업을 던진다.** 실제 인코딩은 큐 워커(`VideoProcessingProcessor`)가 비동기로 처리한다:

```ts
// video-processing.processor.ts
@Process('merge-video')
async handleVideoMerge(job: Job<VideoMergeJobData>) {
  // 1. 프레임(JPEG)들을 임시 디렉토리에 파일로 저장
  // 2. FFmpeg로 H.264/mp4 인코딩 (10fps, CRF 23, superfast preset)
  const { stdout, stderr } = await execAsync(ffmpegCommand, { timeout: 60000, maxBuffer: 10MB });
  // 3. 결과 mp4를 S3에 업로드
  const videoUrl = await this.videoS3Service.uploadVideoSegment(...);
  // 4. Lambda 감정분석 API 호출 (AI 실패해도 영상 업로드는 성공으로 처리 — 아래 23.3)
  const aiResponse = await this.videoService.processVideoSegmentWithAI(sessionId, videoUrl, ...);
  // 5. 임시 파일 정리 (성공/실패 모두)
}
```

**왜 큐로 분리했나**: FFmpeg 인코딩은 CPU를 많이 쓰는 블로킹에 가까운 작업이다. 이걸 소켓 이벤트 핸들러(요청-응답 경로) 안에서 동기적으로 하면 다른 세션의 프레임 처리가 밀린다. Bull 큐로 분리해서 **인코딩은 별도 워커 프로세스/타이밍에서** 처리되도록 하고, 소켓 핸들러는 큐에 작업만 던지고 바로 다음 프레임을 받을 수 있게 했다.

### 23.2 적응형 세그먼트 크기 조절

세그먼트 업로드 주기를 네트워크 상태에 따라 동적으로 조절한다. 최근 10개 지연시간 샘플의 평균을 계산해서:

```ts
if (avgLatency < 500) newInterval = MIN_SEGMENT_INTERVAL_MS;        // 빠른 네트워크: 1초
else if (avgLatency < 2000) newInterval = DEFAULT_SEGMENT_INTERVAL_MS; // 보통: 5초
else if (avgLatency < 5000) newInterval = DEFAULT * 1.5;             // 느림
else newInterval = MAX_SEGMENT_INTERVAL_MS;                          // 매우 느림: 10초
// 20% 이상 변화가 있을 때만 실제로 interval을 교체 (진동 방지)
```

측정 대상은 "큐에 작업을 넣는 데 걸린 시간"(Redis push, 매우 빠름)이라, 실제 병목인 FFmpeg 인코딩+S3 업로드 시간을 직접 측정하는 건 아니다. 즉 이름은 "네트워크 적응형"이지만 실제로는 큐잉 레이턴시 기반이라는 한계가 있다 — 이런 부분은 면접에서 "설계 의도와 실제 측정 대상의 괴리"를 스스로 짚을 수 있으면 좋은 인상을 준다.

### 23.3 실패 격리 설계 (Graceful Degradation)

Lambda 감정분석이 실패해도 영상 업로드 자체는 성공으로 취급한다:
```ts
try {
  aiResponse = await this.videoService.processVideoSegmentWithAI(...);
} catch (aiError) {
  this.logger.error(`AI 처리 실패하지만 영상 업로드는 계속 진행: ${aiError}`);
  // 여기서 throw하지 않음 — 상위(handleVideoMerge)의 성공 처리를 막지 않는다
}
```
"영상을 저장하는 것"과 "그 영상에서 감정을 뽑아내는 것"은 서로 다른 신뢰도를 요구하는 작업이라는 판단 — AI 파이프라인(외부 API 의존, 실패율이 상대적으로 높음)이 죽어도 사용자의 영상 데이터 자체는 유실되지 않도록 관심사를 분리했다.

### 23.4 동시 세션 제한과 대기열(Waiting Queue) FIFO 처리

```ts
if (this.activeStreams.size >= MAX_CONCURRENT_SESSIONS) {
  if (this.waitingQueue.length >= MAX_QUEUE_SIZE) throw new Error('대기열 가득 참');
  this.waitingQueue.push({ sessionId, userId, quality, timestamp: Date.now() });
  this.processWaitingQueue();       // 즉시 한 번 시도
  throw new Error('대기열에 등록됨');  // 클라이언트에겐 실패로 응답하되, 백그라운드에서 자동 재시도됨
}
```
세션이 하나 끝날 때마다(`stopVideoStream`/`forceCleanupSession`에서) `processWaitingQueue()`를 호출해 대기열에서 순서대로 꺼내 `startVideoStream`을 재시도한다. `queueProcessing` boolean 플래그로 동시에 여러 `processWaitingQueue` 호출이 겹쳐 중복 처리되는 걸 막는다(Node.js 싱글 스레드 특성상 완벽한 락은 아니지만, await 지점이 없는 동기 체크라 실질적으로 안전).

### 23.5 S3 URL → Lambda 입력 형식 변환

Lambda는 `s3://bucket/key` 형식을 기대하는데, S3 업로드 후 얻는 건 HTTPS URL이라 정규식으로 변환한다:
```ts
const s3Uri = videoUrl.replace(/^https:\/\/([^.]+)\.s3\.[^.]+\.amazonaws\.com\/(.*)$/, 's3://$1/$2');
```
이런 "서로 다른 AWS 서비스가 같은 리소스를 다른 URI 스킴으로 참조한다"는 문제는 실무에서 자주 마주치는 유형이라 언급할 가치가 있다.

---

## 24. 테스트 전략 요약

두 계층을 의도적으로 분리해서 운용했다.

| 계층 | 방식 | 이걸로 잡히는 버그 | 이걸로 못 잡는 버그 |
|---|---|---|---|
| 유닛 테스트 (232개, 30개 스펙 파일) | 리포지토리/외부 서비스 전부 mock, 일부는 실제 NestJS `TestingModule` DI 컨테이너까지 통과 | 권한 체크 로직, 재시도/백오프, 상태 전이, 순수 함수, **DI 그래프 자체가 해석되는지**(아래 참고) | DTO 검증 파이프라인 실제 동작, ORM이 실제 SQL 스키마를 만들 수 있는지, 미들웨어 체인 전체 |
| e2e 테스트 (15개) | 실제 Postgres+Redis 컨테이너, 실제 HTTP 요청(supertest) | `ValidationPipe` 실제 검증 결과, TypeORM 컬럼 타입 매핑, unique 제약 위반, 인증 미들웨어~컨트롤러~서비스~DB 전 계층 연동 | (상대적으로) 느리고 외부 인프라 필요 |

21.6(DB 타입 추론 실패)과 21.7(회원가입 400 버그)은 **유닛 테스트만으로는 원리적으로 잡을 수 없는 버그**였다 — 리포지토리를 mock으로 갈아끼우는 순간 "진짜 DB가 이 스키마를 받아들이는가", "진짜 ValidationPipe가 이 DTO를 어떻게 처리하는가"는 테스트 범위 밖으로 나가기 때문이다. 이게 두 계층을 같이 가져가야 하는 이유를 보여주는 가장 직접적인 근거.

**"DI 컨테이너를 실제로 통과시키는 테스트" vs "new로 직접 생성하는 테스트"의 차이**(30.3 참고)도 같은 맥락의 교훈이다. `CryptoService`처럼 `new CryptoService()`로 직접 인스턴스를 만드는 테스트는 생성자 파라미터 타입이 잘못돼도 절대 못 잡는다 — TypeScript가 컴파일은 통과시키고, 직접 `new`로 만들면 그 타입 정보 자체가 아예 필요 없기 때문이다. `Test.createTestingModule({ providers: [CryptoService] }).compile()`처럼 실제 Nest DI 컨테이너를 통과시켜야만 "이 프로바이더가 실제 앱 안에서 조립 가능한가"를 검증할 수 있다.

**커버리지 수치** (2026-07, `npm run test:cov` 실측): 전체 statements 기준 32% → **51%**로 끌어올렸다. `common/databases/**`(DB/Redis/S3 커넥션 클래스)는 실제 연결이 필요해 프로젝트 설정(`package.json`의 `collectCoverageFrom`)에서 애초에 커버리지 계산 대상에서 제외되어 있다. `video.gateway.ts`(15%), `video.service.ts`(19%), `llm.service.ts`(21%)는 각각 1000줄 안팎의 대형 파일이라 핵심 로직(프레임 순서 보장, Buffer 직렬화, LLM 재시도)만 우선 테스트하고 나머지 브랜치는 남겨뒀다 — 100% 커버리지 자체를 목표로 삼지 않고, "이번에 실제로 버그가 있었던 지점"과 "다음에 또 깨지기 쉬운 지점"을 우선순위로 테스트를 추가했다.

---

## 25. 실제로 실행/배포해봐야만 확인 가능한 부분 (갱신됨 — 상당수는 이후 세션에서 실제로 검증 완료)

이 섹션은 원래 "정적 리뷰로는 확답 못 하고 실행해봐야 아는 것들" 목록이었다. 이후 세션에서 실제로 로컬 Docker Postgres/Redis에 앱을 부팅시키고, 프로덕션 이미지를 빌드해서 띄우고, 마이그레이션을 실제로 실행해보는 과정을 거치면서 아래 항목 중 다수가 **실행을 통해 검증되었고, 그 과정에서 진짜 배포 불가 수준의 버그를 여러 개 발견해 고쳤다**(자세한 내용은 [섹션 31](#31-다섯-번째-하드닝-세션-실제-실행으로만-잡히는-버그와-병렬-에이전트-전수-재검토) 참고). 지금 이 시점에도 여전히 실행 환경이 있어야만 확인 가능한 항목은 [섹션 33](#33-최종-정리-진짜로-남은-일)로 옮겨서 정리했다.

**이번에 실제로 실행해서 검증하고 고친 것들** (더 이상 "미확인"이 아님):
- `npm run start:dev`로 실제 부팅 자체를 안 해봤다는 문제 → 실제로 부팅시켜 DI 그래프 실패 2건(`VideoGateway`의 `IJwtService`, `AuthRedisService`의 생성자 시점 Redis 접근)과 dotenv 타이밍 버그 1건을 발견/수정하고, `/health` 200까지 확인했다.
- 프로덕션 DB 마이그레이션이 신규 컨테이너에서만 검증됐다는 문제 → 실제로는 더 심각했다: 기존 마이그레이션 3개를 순서대로 실행하면 두 번째 마이그레이션이 아직 존재하지 않는 `diary` 테이블을 ALTER하려다 그 자리에서 죽는, **깨끗한 DB에서도 마이그레이션 자체가 불가능한 상태**였다. `synchronize:true`로 부팅시켜 실제 TypeORM이 만드는 DDL을 캡처하고, 그걸로 새 베이스라인 마이그레이션을 작성 → 빈 DB에 실행 → 그 위에 다시 `synchronize:true`로 부팅해 스키마 diff가 0인지 확인하는 과정을 거쳤다.
- GitHub Actions 배포 파이프라인 → `docker/login-action`이 `DOCKER_USERNAME`/`DOCKER_PASSWORD` 시크릿 미설정으로 실패하는 걸 실제로 확인했고, `deploy` 잡은 아직 배포 대상 EC2가 없어 `vars.DEPLOY_ENABLED` 저장소 변수로 게이팅해뒀다(변수가 없거나 false면 skip, 코드 수정 없이 나중에 켤 수 있음).
- 프로덕션 Docker 이미지가 `dist/main.js`가 아니라 `dist/src/main.js`에 빌드되어 **프로덕션 컨테이너가 무조건 즉시 크래시**하던 버그 → `tsconfig.build.json`에 `rootDir`를 명시해 근본 원인을 고치고, 실제로 이미지를 빌드해서 띄워 헬스체크와 정적 파일 서빙까지 확인했다.
- npm 프로덕션 의존성의 critical 취약점 3개(fast-xml-parser, protobufjs, sha.js 관련) → `npm audit fix`(breaking change 없는 범위)로 0개까지 줄이고, 재설치+전체 테스트+빌드로 회귀 확인.

**아직 실행 환경이 있어야만 확인 가능한 것** → [섹션 33](#33-최종-정리-진짜로-남은-일)에 최종 정리.

---

## 26. LLM(Gemini) 연동 상세

### 26.1 두 가지 호출 방식: 단발성 vs 대화형

- `callGemini(prompt, config, systemInstruction)` — **매번 새로운 컨텍스트**로 호출. 최종 일기 생성처럼 "전체 대화 기록을 프롬프트 문자열에 다 욱여넣어서" 한 번에 처리하는 경우에 씀.
- `callGeminiWithHistory(sessionId, userMessage, ...)` — Gemini SDK의 `model.startChat({ history })`를 이용한 **멀티턴 대화**. 실시간 통화 중 사용자 발화에 반응할 때 사용.

```ts
const RECENT_HISTORY_LIMIT = 6;
const history = this.conversationHistory.get(sessionId) || [];
const recentHistory = history.slice(-RECENT_HISTORY_LIMIT);   // 최근 6개 메시지만 전송
```

**왜 전체 히스토리를 다 안 보내고 최근 6개만 보내는가**: LLM API는 입력 토큰 수에 비례해 비용과 레이턴시가 늘어난다. 통화가 길어질수록 대화 기록도 계속 쌓이는데, 매 발화마다 전체 기록을 다시 보내면 통화 후반부로 갈수록 응답이 느려지고 비용도 커진다. "최근 맥락 N개"로 제한하는 건 전형적인 트레이드오프(먼 과거 맥락은 잃지만 응답 속도/비용을 일정하게 유지)다. 통화 종료 시 최종 일기는 별도로 **전체 대화 기록을 다시 모아서** `callGemini`(단발성)로 한 번에 정리하기 때문에, 오래된 맥락이 완전히 유실되진 않는다 — 실시간 응답과 최종 요약의 역할을 분리한 설계.

### 26.2 세션 종료 시 대화 히스토리 정리

```ts
clearConversation(sessionId: string): void {
  this.conversationHistory.delete(sessionId);
}
```
`VideoService.stopVideoStream()`/`forceCleanupSession()`에서 호출된다. 세션 상태(`frameBuffer`, `sessionMemoryUsage` 등)와 마찬가지로 **프로세스 메모리에 쌓이는 Map**이라, 정리 누락이 곧 메모리 누수로 이어진다는 점에서 25장에서 언급한 "소켓 세션 상태 관리"와 같은 클래스의 문제. 실제로 이번 세션에서 `stopVideoStream`이 `sessionNetworkLatency`/`sessionSegmentIntervals` 두 개를 정리 누락했던 걸 찾아 고쳤는데(21장 참고 안 했지만 실제로는 P3 항목), `conversationHistory`는 처음부터 제대로 정리되고 있었던 부분 — "정리해야 할 Map이 몇 개나 되는지" 자체가 실수하기 쉬운 포인트라는 걸 보여주는 사례로 언급할 수 있다.

### 26.3 API 호출 속도 제한 + 재시도 전략

```ts
// 호출 전: 마지막 호출로부터 MIN_API_CALL_INTERVAL(기본 10초)이 안 지났으면 대기
const timeSinceLastCall = Date.now() - this.lastApiCallTime;
if (timeSinceLastCall < this.MIN_API_CALL_INTERVAL) {
  await new Promise(resolve => setTimeout(resolve, this.MIN_API_CALL_INTERVAL - timeSinceLastCall));
}
```
```ts
// 실패 시: 4xx 클라이언트 에러는 재시도해도 의미 없으므로 즉시 throw, 그 외엔 지수 백오프
if (errorStatus === 400 || errorStatus === 401 || errorStatus === 403) throw error;
const delay = baseDelay * Math.pow(2, attempt - 1);
```
**"왜 401/403도 재시도 안 하는가"**는 재시도 전략을 설계할 때 흔히 놓치는 부분이다 — 네트워크 타임아웃이나 5xx는 재시도하면 성공할 수 있지만, "인증 실패"나 "잘못된 요청"은 몇 번을 다시 보내도 같은 이유로 계속 실패한다. 무의미한 재시도는 API 쿼터만 낭비하고 사용자 응답 시간만 늘린다 — **에러의 "종류"에 따라 재시도 여부를 분기**하는 게 핵심.

---

## 27. 인터페이스 기반 설계 (테스트 용이성)

`AuthService`는 구체 클래스가 아니라 **문자열 토큰으로 주입되는 인터페이스**에 의존한다:

```ts
constructor(
  @Inject('IAuthRepository') private readonly authRepository: IAuthRepository,
  ...
  private readonly jwtService: AuthJwtService,   // 이건 인터페이스 아닌 구체 클래스 — 아래 비교 참고
) {}
```
```ts
// auth.module.ts
providers: [
  { provide: 'IAuthRepository', useClass: AuthRepository },
  { provide: 'IJwtService', useClass: AuthJwtService },
]
```

**왜 인터페이스로 뽑았나**: `AuthService`가 `AuthRepository`(TypeORM 리포지토리) 대신 `IAuthRepository`에만 의존하면, 유닛 테스트에서 실제 DB 없이 `{ provide: 'IAuthRepository', useValue: mockRepo }`로 완전히 갈아끼울 수 있다(이번 세션에서 작성한 `auth.service.spec.ts`가 정확히 이 방식). 이건 **의존성 역전 원칙(DIP)**의 실전 적용 사례 — 상위 모듈(`AuthService`)이 하위 모듈(구체적인 TypeORM 구현)에 직접 의존하지 않고, 둘 다 추상화(인터페이스)에 의존하게 만든 것.

한 가지 아쉬운 점(면접에서 스스로 짚을 수 있는 부분): `UsersRepository`, `DiariesRepository` 등 다른 리포지토리들은 이 패턴을 따르지 않고 구체 클래스를 직접 주입받는다. `AuthRepository`만 인터페이스화되어 있어서 **일관성이 없다** — 프로젝트 초기엔 이 패턴으로 가려다가 다른 모듈에선 적용을 안 했거나, 나중에 필요성이 떨어진다고 판단했을 가능성. 유닛 테스트를 작성할 땐 인터페이스 여부와 무관하게 `{ provide: UsersRepository, useValue: mock }`으로 동일하게 mock이 가능했기 때문에(TypeScript는 구조적 타이핑이라 클래스도 사실상 인터페이스처럼 mock 가능), 실질적인 테스트 용이성 차이는 크지 않았다는 것도 이번에 직접 확인했다.

---

## 28. Docker 멀티스테이지 빌드와 레이어 캐싱

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /usr/src/app
RUN apk add --no-cache python3 make g++ ffmpeg
COPY package*.json ./       # ← 이 줄이 바뀌지 않으면
RUN npm ci                  # ← 이 레이어는 캐시에서 재사용됨 (의존성 재설치 스킵)
COPY . .                    # 소스 코드는 매번 바뀌므로 항상 무효화
RUN npm run build
```

**핵심은 `COPY` 순서**다. `package*.json`만 먼저 복사하고 `npm ci`를 실행한 다음에 나머지 소스를 복사하면, Docker는 레이어를 해시로 캐싱하기 때문에 **소스 코드만 바뀌고 package.json이 안 바뀌었으면 `npm ci` 레이어를 통째로 재사용**한다(수백 개 패키지 재설치를 스킵). 만약 `COPY . .`를 먼저 하고 `npm ci`를 나중에 하면, 소스 코드 한 줄만 바뀌어도 그 아래 있는 `npm ci`까지 매번 무효화되어 매 빌드마다 전체 의존성을 재설치하게 된다 — **레이어 캐싱을 극대화하려면 "자주 안 바뀌는 것"을 먼저, "자주 바뀌는 것"을 나중에 COPY**하는 게 원칙.

CI에서는 여기에 더해 GitHub Actions의 `cache-from: type=gha, cache-to: type=gha,mode=max`로 이 Docker 레이어 캐시 자체를 **GitHub Actions 캐시 스토리지에 영속화**해서, 러너가 매번 새로 뜨는 환경에서도 이전 빌드의 레이어를 재사용할 수 있게 했다.

`production` 스테이지는 `builder`에서 `dist/`와 `public/`만 `COPY --from=builder`로 가져오고, devDependencies 없이 `npm ci --omit=dev`로 프로덕션 의존성만 재설치한다 — **빌드 도구(TypeScript, ts-jest 등)와 소스 원본이 최종 이미지에 남지 않도록** 해서 이미지 크기와 공격 표면을 줄이는 전형적인 멀티스테이지 빌드 패턴.

---

## 29. NestJS 의존성 주입에서 실제로 겪은 이슈들

**모듈이 같은 Provider를 중복으로 등록하는 문제 (발견 후 수정)**: `DatabaseModule`(전역, `@Global()`)이 `RedisConnection`을 export하고 있는데, `AppModule`과 `AuthModule`도 각자 자기 `providers` 배열에 `RedisConnection`을 별도로 등록하고 있었다. NestJS는 "이미 전역으로 제공되고 있어도, 로컬 모듈이 같은 클래스를 `providers`에 다시 넣으면 그 모듈 스코프에서는 새로운 인스턴스를 만든다." 결과적으로 **Redis 연결 인스턴스가 최소 3개 생겨서 각자 `onModuleInit`에서 별도로 connect를 시도**하고 있었다 — 치명적인 버그는 아니지만(ioredis가 같은 서버에 여러 커넥션을 맺는 건 허용됨) 불필요한 리소스 낭비이자, "왜 이 프로젝트에 Redis 연결 로그가 여러 번 찍히지?"를 디버깅할 때 헷갈리게 만드는 요인이었다. e2e 테스트를 위해 모듈 그래프를 직접 구성하면서(`DatabaseModule + AuthModule + UsersModule + DiariesModule`) 발견했고, 이후 `AppModule`/`AuthModule`의 중복 `providers` 등록을 제거해서 `DatabaseModule`(전역) 하나만 남겼다.

**`ConfigModule.forRoot()`가 여러 모듈에서 중복 호출되는 문제**: `AppModule`, `AuthModule`이 각각 독립적으로 `ConfigModule.forRoot()`를 호출한다. NestJS의 `ConfigModule`은 이런 다중 호출을 견디도록 설계되어 있어서 크래시하지는 않지만, `isGlobal: true`를 준 곳과 안 준 곳이 섞여 있으면 "어느 인스턴스의 설정이 실제로 쓰이는가"가 모듈 임포트 순서에 좌우될 수 있다. e2e 테스트에서 `AppModule` 전체 대신 필요한 모듈만 골라 조합할 때 이 구조를 직접 마주하고 이해해야 했다.

**Optional 의존성은 `?:` 타입만으로는 부족하다 — 실제로 앱 부팅을 막는 버그로 이어진 사례**: `AuthGuard`의 생성자가 `configService?: ConfigService`, `redisConnection?: RedisConnection`으로 TypeScript 옵셔널 파라미터 문법을 쓰고 있는데, 이건 **컴파일 타임 타입 힌트일 뿐 NestJS DI 컨테이너에게 "없어도 된다"고 알려주는 게 아니다.** 진짜로 선택적 의존성을 만들려면 `@Optional()` 데코레이터가 필요하다. `AuthGuard`는 실제로 `ConfigModule`/`RedisConnection`을 항상 같이 등록해서 이 문제가 드러나지 않았지만, **`CryptoService`는 같은 패턴에서 실제로 터졌다** — 자세한 경위는 [섹션 30.3](#303-cryptoservice의-di-타입-버그-전체-세션-중-가장-치명적이었던-발견)에서 다룬다. e2e 테스트용 모듈을 조립하면서 이 차이를 체감했던 지식이, 나중에 진짜 부팅 실패 버그를 알아보고 정확히 진단하는 데 그대로 쓰였다.

---

## 30. 전수 재검토 세션 — 코드베이스 전체를 다시 훑어서 찾은 버그들

앞선 세션들이 "핵심 흐름 위주"의 하드닝이었다면, 이 세션은 **src 전체 100여 개 파일과 Lambda(Python) 코드를 예외 없이 전부 다시 읽는** 전수 점검이었다. 방식은 이랬다:

1. 4개의 독립적인 서브 에이전트를 병렬로 띄워서 각각 `auth+users`, `diaries+emotion`, `socket/video+socket/llm`, `common 인프라+Lambda`를 전담시켜 아직 안 읽은 파일을 전부 읽고 버그/설계 이슈를 보고하게 했다.
2. 보고된 항목을 심각도순으로 직접 고쳤고, 매 수정 후 `tsc --noEmit` + 관련 유닛 테스트로 회귀를 확인했다.
3. **모든 수정이 끝난 뒤, 똑같은 4개 영역을 다시 한번 별도의 에이전트로 재검토시켰다** — "내가 설명한 변경사항이 실제로 코드에 반영됐는가"와 "새로 발견되는 문제는 없는가"를 동시에 검증하는 이중 확인 절차. 이 2차 재검토에서 실제로 심각한 버그(30.3)를 하나 더 찾아냈다.

이 절차 자체가 "왜 코드 리뷰를 한 번으로 끝내지 않고 이중으로 했는가"에 대한 답이 될 수 있다 — 사람이든 AI든 자기가 방금 짠 코드를 스스로 검증하면 확증 편향이 생기기 쉬운데, 독립된 관점으로 한 번 더 보는 절차를 넣어서 그걸 줄이려 한 시도다.

### 30.1 카카오 로그인 계정 충돌 버그 (심각도 높음, 계정 탈취 가능)

`auth.kakao.service.ts`가 카카오 이메일 동의를 거부한 사용자를 위해 만든 폴백 로직:
```ts
} else if (kakaoAccount?.profile?.nickname) {
  email = `${nickname}@kakao.com`;   // 닉네임을 이메일 자리에 그대로 사용
}
```
카카오 닉네임은 유니크하지 않다. 서로 다른 두 사용자가 같은 닉네임("김철수" 등)을 쓰면 똑같은 `email` 값이 생성되고, 이 서비스는 이메일 하나로 provider 간 계정을 매칭하는 구조라(`auth.service.ts`의 `findUserbyEmail`) **나중에 로그인한 사람이 먼저 만들어진 계정에 그대로 로그인**하게 된다. 닉네임 폴백을 완전히 제거하고, 이메일 미동의 시 `kakao_user_{고유ID}@kakao.com`(카카오가 발급하는 유저 ID는 유니크함)로만 폴백하도록 고쳤다. 같은 김에 카카오/구글 양쪽에 이메일 검증 플래그(`is_email_verified`, `verified_email`)도 체크하도록 추가했다 — 검증 안 된 이메일을 그대로 신뢰하면 마찬가지로 계정 충돌 경로가 열리기 때문이다. Apple 쪽은 애초에 id_token을 서명 검증 없이 디코드만 하고 있어서, 최소한 `iss`(발급자)/`aud`(내 클라이언트 ID인지)/`exp`(만료)/`email_verified` 클레임 검증을 추가했다(완전한 JWKS 기반 서명 검증은 `jwks-rsa` 같은 새 의존성이 필요해 이번 범위에서는 보류 — 다만 이 id_token은 클라이언트가 아니라 Apple의 `/auth/token` 엔드포인트에서 서버-서버 TLS로 직접 받은 응답이라, 위조 경로 자체는 원천적으로 제한적이라는 점도 같이 확인했다).

### 30.2 Bull 큐 Buffer 직렬화 버그 — 영상 세그먼트 병합이 사실상 항상 실패하고 있었다

`video.service.ts`의 세그먼트 업로드 코드에는 이런 주석이 있었다: `// Remove base64 serialization for efficiency`. Buffer를 그대로 Bull job data에 넣어 큐에 밀어넣고 있었는데, Bull은 Redis를 백엔드로 쓰고 job data는 저장 시 `JSON.stringify`를 거친다. Node의 `Buffer`를 JSON으로 직렬화하면 `{ type: 'Buffer', data: [...] }` 형태의 평범한 객체가 되고, 워커(`video-processing.processor.ts`)가 이걸 다시 `Buffer` 인스턴스로 복원하는 코드가 없었다 — 그 결과 `fs.writeFileSync(framePath, frameBuffer)`가 Buffer도 문자열도 아닌 이상한 shape을 받아 `TypeError`를 던지고, **세그먼트마다 FFmpeg 병합이 실패**했을 것으로 보인다(감정분석 결과가 전혀 안 쌓이거나 영상이 저장 안 되는 형태로 증상이 나타났을 가능성이 높다). "효율화"를 위해 base64 직렬화를 없앤 과거 결정이 정확히 이 버그를 만든 원인이었다 — 직렬화 경계(메모리 안의 Buffer ↔ Redis에 저장되는 JSON)를 넘나들 때는 항상 실제 왕복을 의심해봐야 한다는 교훈.

수정: `frame.frameBuffer.toString('base64')`로 큐에 넣고, 워커에서 `Buffer.from(frames[i].frameBuffer, 'base64')`로 복원. 여기에 더해 두 가지를 같이 고쳤다:
- **프레임 순서 보장**: 소켓 프레임은 TCP상으로는 순서대로 도착하지만, NestJS `ValidationPipe`가 비동기이기 때문에 검증이 끝나 핸들러 본문이 실행되는 순서가 도착 순서와 달라질 수 있다. `sequenceNumber` 필드가 원래 DTO에 있었는데 실제로는 아무 데도 안 쓰이고 있었다 — 세그먼트 업로드 직전에 `frames.sort((a,b) => a.metadata.sequenceNumber - b.metadata.sequenceNumber)`로 정렬하고, 시퀀스 갭(프레임 유실)이 감지되면 경고 로그를 남기도록 추가했다.
- **Bull job 재시도 정책**: `videoQueue.add()`에 `attempts: 3, backoff: exponential 2000ms, removeOnComplete/removeOnFail`이 전혀 설정돼 있지 않아서, 실패한 세그먼트는 재시도 없이 영구 실패 상태로 Redis에 계속 쌓이고 있었다. `@OnQueueFailed`/`@OnQueueStalled` 리스너도 추가해서 실패/멈춤이 최소한 로그에는 남게 했다.

### 30.3 `CryptoService`의 DI 타입 버그 — 전체 세션 중 가장 치명적이었던 발견

2차 재검토 에이전트가 찾아낸 버그다. `crypto.service.ts`의 생성자:
```ts
interface RedisConnection {           // 진짜 클래스가 아니라 이 파일 안에서만 쓰는 동명의 로컬 interface
  getConnection(): { get(...): ...; set(...): ... };
}
...
constructor(private readonly redisConnection?: RedisConnection) { ... }
```
`redisConnect.ts`의 진짜 `RedisConnection` 클래스를 import하는 대신, 같은 이름의 **로컬 interface를 새로 선언**해서 타입으로 썼다. TypeScript interface는 런타임에 완전히 소거되기 때문에, NestJS가 `emitDecoratorMetadata`로 이 생성자 파라미터의 타입을 리플렉션할 때 `Object`(아무 정보 없음)로 찍힌다 — 즉 Nest DI 컨테이너 입장에서는 "무엇을 주입해야 하는지 알 수 없는 파라미터"가 되고, `@Optional()` 데코레이터도 없어서(TS의 `?:`는 DI에 아무 의미가 없다 — [섹션 29](#29-nestjs-의존성-주입에서-실제로-겪은-이슈들) 참고) 필수 의존성으로 취급된다.

**왜 지금까지 안 터졌는가**: `CryptoService`를 실제로 주입해서 쓰는 `SecurityMiddleware`/`SecurityModule`이 최근 세션 전까지는 `app.module.ts`의 `imports` 배열에 없었다. NestJS는 모듈이 실제로 임포트되어야 그 안의 프로바이더를 인스턴스화하므로, `SecurityModule`을 연결하기 전까지는 이 생성자가 한 번도 실행될 일이 없어 버그가 잠들어 있었다. 이번 하드닝 과정에서 `SecurityModule`을 `AppModule`에 실제로 연결하는 순간, **이 생성자가 부팅 시 즉시 실행되며 `UnknownDependenciesException`을 던져 앱 전체가 뜨지 못하는 상태**가 됐다.

**어떻게 검증했는가**: 기존 `crypto.service.spec.ts`는 `new CryptoService()`로 직접 인스턴스를 만드는 테스트였다 — 이건 Nest DI를 완전히 우회하기 때문에 생성자 타입이 잘못돼도 절대 못 잡는다. 진짜 `Test.createTestingModule({ providers: [CryptoService] }).compile()`로 Nest DI 컨테이너를 실제로 통과시켜야만 이 클래스의 "조립 가능성" 자체를 검증할 수 있다(2차 재검토 에이전트는 이걸 스크래치패드의 임시 스크립트로 먼저 실증했고, 나는 이후 이 검증을 정식 회귀 테스트로 `crypto.service.spec.ts`에 추가했다). "유닛 테스트가 초록불이어도 앱이 안 뜰 수 있다"를 보여주는 가장 직접적인 사례 — `new`로 직접 생성하는 테스트와 실제 DI 컨테이너를 통과하는 테스트는 검증 범위가 다르다는 걸 이번 세션에서 제대로 체감했다.

수정은 실제 `RedisConnection` 클래스를 import하고 `@Optional()` 데코레이터를 명시하는 것으로 끝났다 — 원인 진단이 어려웠지 수정 자체는 두 줄이었다.

### 30.4 Lambda(Python) SSRF 취약점

`public/lambda_soulmate/s3_processor.py`의 `download_file_from_url(url, local_path)`는 `requests.get(url, stream=True)`로 **클라이언트가 보낸 임의의 URL을 그대로 fetch**하고 있었다 — 스킴 제한도, 내부망 IP 차단도 없었다. 이 Lambda는 API Gateway로 노출되는데(`AI_API_GATEWAY_URL`), 정상적인 백엔드 호출 경로에서는 `videoUrl`이 항상 백엔드가 만든 `s3://` URI라 이 함수가 안 타지만, API Gateway 엔드포인트 자체가 다른 인증 없이 발견 가능하다면 **누군가 `videoUrl`에 `http://169.254.169.254/latest/meta-data/iam/security-credentials/...`(AWS 메타데이터 엔드포인트) 같은 내부 주소를 넣어 Lambda의 IAM 자격증명을 탈취**하거나 내부망을 스캔하는 고전적인 SSRF 공격이 가능한 구조였다.

`_assert_safe_url()` 함수를 추가해서 (1) `http`/`https` 스킴만 허용, (2) 호스트명을 `socket.getaddrinfo`로 실제 resolve한 뒤 `ipaddress` 모듈로 사설/루프백/링크로컬/예약/멀티캐스트 대역인지 검사해서 차단, (3) 리다이렉트를 아예 허용하지 않도록(`allow_redirects=False`) 막았다(리다이렉트를 허용하면 최초 URL은 안전해도 302로 내부 주소로 튈 수 있어서 검증을 우회당할 수 있다). 이 검사는 `download_file_from_url()` 진입 시점에 무조건 실행된다.

같은 Lambda 코드를 훑다가 완전히 죽은 중복 구현체(`main.py` — PyTorch 구버전 모델을 참조하는 별개의 `lambda_handler`, `Dockerfile`의 `CMD`는 `lambda_function.lambda_handler`를 가리키므로 절대 실행 안 됨)와 안 쓰이는 유틸 모듈(`utils.py`)도 발견해서 삭제했다. Dockerfile의 `COPY` 목록에서 삭제된 파일들을 정리하는 과정에서 `COPY utils.py .` 한 줄을 처음에 빠뜨렸는데(존재하지 않는 파일을 COPY하면 빌드 자체가 실패한다), 2차 재검토에서 이것도 잡아냈다.

### 30.5 소켓 프레임 주입 — 다른 사용자 세션에 프레임을 밀어넣을 수 있던 문제

같은 하드닝 흐름에서 `start-video-stream`/`stop-video-stream`/`get-stream-status`/`get-active-streams` 핸들러에는 "요청자가 그 세션의 실제 소유자인가"를 확인하는 로직을 넣었는데, **`video-frame`/`audio-frame` 핸들러 두 개만 이 검증이 빠져 있었다**. `VideoFrameDto`/`AudioFrameDto`는 `sessionId`만 받고 이게 호출자 소유인지 확인하지 않았기 때문에, 다른 사람의 `sessionId`를 알아내면(추측하거나 어떤 경로로든 노출되면) 그 세션에 프레임을 주입해서 `video-frame-display`로 그 세션의 room에 방송되게 하거나, 가짜 음성 프레임을 STT/대화 히스토리에 밀어넣을 수 있는 구조였다. 이것도 2차 재검토에서 "다른 핸들러들과의 일관성"을 확인하다가 발견됐다 — `client.data.user.id`만으로는 부족하고, `start-video-stream` 때 서버가 기록해둔 `clientSessions`(소켓ID → 세션ID 맵)와 대조해서 "이 소켓이 실제로 이 세션을 시작했는가"까지 확인해야 완전한 검증이 된다는 걸 다른 핸들러들이 이미 보여주고 있었는데, 두 핸들러만 그 패턴을 안 따르고 있었던 것.

### 30.6 그 외 발견 및 수정한 것들 (요약)

- **일기 `advice` 필드 XSS sanitize 누락**: `todayDiary`에는 이미 있던 HTML 이스케이프가 `advice`(같은 자유 텍스트 필드)에는 빠져 있었다. 반대로 `image`/`singURL`은 원래 `@IsString()`이라 임의 문자열이 그대로 저장될 수 있었는데, 여기에 이스케이프를 걸면 정상 URL이 깨지므로 `@IsUrl()`로 형식 자체를 검증하는 쪽으로 고쳤다 — 필드의 의미(자유 텍스트 vs URL)에 따라 다른 방어 전략을 적용해야 한다는 사례.
- **일기 날짜/페이지네이션 파라미터의 NaN 우회**: `@Query('year') year: string`을 `parseInt`만 거쳐 쓰던 컨트롤러들에서, `year=abc` 같은 값이 `NaN`이 되어도 `NaN < 2000` 같은 비교가 전부 `false`라 범위 검증을 그냥 통과해버렸다. `class-validator` 기반 쿼리 DTO(`GetDiariesQueryDto`, `GetDiaryByMonthQueryDto`, `GetDiaryByDateQueryDto`)로 교체해서 원천 차단했고, 월별 조회(`getDiaryByMonth`)에는 애초에 날짜 범위 검증 자체가 없던 것도 함께 추가했다.
- **대기열에 들어간 세션이 `aiProcessingEnabled`/`maxDuration` 설정을 잃어버리는 문제**: `MAX_CONCURRENT_SESSIONS`를 넘겨 대기열(`WaitingQueueItem`)에 들어갔던 세션이 나중에 실제로 시작될 때 원래 요청했던 AI 처리 여부/최대 시간 설정이 사라지고 기본값으로 돌아가고 있었다 — 대기열 아이템 타입에 두 필드를 추가하고 전달 경로를 이어줬다.
- **비밀번호 정책 이중 검증 불일치**: DTO의 `@Matches` 정규식과 `users.service.ts`의 수동 검증이 서로 다른 기준(하나는 특수문자 필수, 하나는 대소문자 필수)이라 같은 비밀번호가 한쪽은 통과·한쪽은 거부되는 모순이 있었다. `password.policy.ts`를 새로 만들어 정규식/길이 상수를 한 곳에서만 정의하고, DTO 6곳 + 서비스 레이어 + 테스트 시딩 스크립트(`user.seeding.ts`)까지 전부 이걸 참조하도록 통일했다.
- **전역 예외 필터 중복 등록**: `HttpErrorFilter`(`@Catch(HttpException)`)와 `ExceptionsFilter`(`@Catch()`, 다른 응답 스키마)가 동시에 전역 등록되어 있어 실제로 어느 쪽이 응답을 만드는지 코드만 봐서는 알 수 없었다. `HttpErrorFilter`를 `@Catch()`로 확장해서 `QueryFailedError` 처리까지 흡수하고, 나머지 필터/모듈 파일을 삭제해서 모호함 자체를 없앴다.
- **`GET /health` 라우트 중복 등록**: `AppController`와 `HealthController`가 같은 경로를 각자 선언하고 있었다. DB만 체크하는 `AppController` 쪽 핸들러를 제거하고, DB+Redis를 모두 체크하는 `HealthController` 쪽만 남겼다.
- **`emotion.controller.ts`의 `@Query() emotionId` 버그**: `PATCH/DELETE /emotion/:id`가 경로 파라미터를 선언해놓고 실제로는 `@Param('id')`가 아니라 `@Query() emotionId`를 받고 있어서 경로의 id가 서비스에 전혀 전달되지 않고 있었다. `@Param('id', ParseIntPipe)`로 수정.
- **`RedisConnection` 중복 provider 등록**: `DatabaseModule`(전역)이 이미 제공하는데 `AppModule`/`AuthModule`이 각자 또 등록해서 Redis 커넥션이 최소 3개 열리고 있었다. 중복 등록을 제거해서 전역 인스턴스 하나로 통일.
- **`main.ts`의 미처리 Promise**: `bootstrap()` 호출에 `.catch()`가 없어서 부팅 실패 시 스택트레이스가 불명확하게 죽을 수 있었다. `.catch(err => { console.error(err); process.exit(1); })` 추가.
- **`redisConnect.ts`의 `getConnection()`이 초기화 전 호출되면 조용히 `undefined`를 반환**하던 것을, 원인을 바로 알 수 있는 명시적 에러를 던지도록 수정.
- **S3 프로필 이미지 업로드의 MIME/파일명 검증**: `saveUserImage()`가 클라이언트가 보낸 `originalname`을 S3 키에 그대로 쓰고 있어서 URL이 깨질 수 있는 문자가 섞일 위험이 있었다. 허용 MIME 목록 검증(컨트롤러의 `FileInterceptor` fileFilter와는 별개로 서비스 레이어에서도 심층 방어) + 랜덤 UUID 기반 키로 교체.
- **S3 세션 정리 시 페이지네이션 누락**: `ListObjectsV2`는 한 번에 최대 1000개까지만 반환하는데 `ContinuationToken` 처리가 없어서, 화상통화 세션이 1000개 넘는 프레임을 업로드했다면 나머지가 영구히 S3에 orphan으로 남고 있었다. 페이지네이션 + 1000개 단위 배치 삭제로 수정.
- **이메일 서비스 초기화 실패가 서버 전체 부팅을 막던 문제**: `EmailService.onModuleInit()`에서 `transporter.verify()`(Gmail 실제 네트워크 핸드셰이크)가 실패하면 예외를 던져 서버 전체가 못 떴다. 부가 기능(이메일 발송) 하나 때문에 화상통화 서비스 전체가 죽는 건 과하다고 판단해서, 검증 실패는 경고 로그만 남기고 부팅은 계속하도록 완화했다(실제 발송 시점에 여전히 실패는 감지된다).
- **`python.pipeline.ts`의 방치된 버그 2건**: Bull 프로세서 close 콜백 안에서 `JSON.parse`가 실패하면 try/catch 밖이라 unhandled exception이 될 수 있었고, 서브프로세스가 멈춰도(hang) 타임아웃이 없어 Promise가 영원히 대기했다. 둘 다 고쳤다(이 클래스는 현재 어디서도 실제로 호출되지 않는 미연결 상태지만, 죽은 스텁이 아니라 완성도 있는 유틸리티라 판단해 삭제 대신 수정하는 쪽을 택했다).
- **`Express.Request.user`/`Socket.data.user`의 암묵적 `any`**: `getRequest()`를 타입 인자 없이 호출하던 곳들(`AuthGuard`, `GetUser` 데코레이터)에 `getRequest<Request>()`로 명시하고, `src/common/types/express.d.ts`로 `Express.Request.user: VerifyTokenPayload` 전역 타입 보강을 추가했다. 소켓 쪽도 `Socket<..., VideoSocketData>` 제네릭을 명시해서 `client.data.user` 접근이 타입 체크를 받도록 했다. LLM 응답 JSON(`JSON.parse()` 4곳)도 `Partial<DiaryGenerationResponse>` 등으로 캐스팅해서 최소한 필드명 오타는 컴파일 타임에 잡히게 했다(다만 이건 `as` 캐스팅이라 실제 런타임 검증은 아니다 — 진짜 안전하게 하려면 zod 같은 런타임 스키마 검증이 필요하고, 이번 세션에서는 "런타임 검증까지" 대신 "일단 any 제거 + 오타 방지" 수준에서 범위를 정했다).
- **죽은 코드 대량 정리**: `video.handler.ts`/`video.exception.ts`(아무도 안 쓰는 스텁/예외 클래스), `diaries.validation.ts`(버그 있는 죽은 검증 로직), `users.swagger.ts`/`auth.dto.ts`/`signup.dto.ts`/`user-update.dto.ts`(죽은 파일), `UserAlreadyExistsException`/`IAuthRepository.saveRefreshToken`(죽은 스텁), `getDiaryByDate.dto.ts`의 `GetDiaryByDateRequestDto`(죽은 클래스, 나중엔 파일 전체가 죽어서 삭제), Lambda의 `main.py`/`utils.py`.

### 30.7 이 세션에서도 여전히 남겨둔 것들

- `auth.controller.ts`의 소셜 콜백 핸들러(`@Query('code') code: string`)는 검증 없는 원시 파라미터를 받지만, 이 값은 그대로 JSON으로 echo만 되고 실제 로그인/신뢰 판단에는 쓰이지 않아 우선순위를 낮게 뒀다.
- `users.service.ts`의 `changePassword()`와 `updateUser()`가 "현재 비밀번호 검증 + 재해시" 로직을 거의 동일하게 중복 구현하고 있다 — 버그는 아니지만 리팩터링 여지로 남겨뒀다.
- `emotion` 도메인은 소유권(userId) 개념 자체가 없는 전역 마스터 데이터라 IDOR 검증 대상이 아니지만, `@UseGuards(AuthGuard)`만 있고 role 기반 접근 제어가 없어서 인증된 사용자라면 누구나 감정 카탈로그를 생성/수정/삭제할 수 있다 — 관리자 전용 리소스라면 별도 권한 체계가 필요하다는 점을 남겨둔다.
- `python.pipeline.ts`(`PythonPipeline`)는 여전히 `app.module.ts`의 어느 모듈에서도 실제로 연결되어 있지 않다 — 버그는 다 고쳤지만 "죽은 코드인가 미래를 위해 남겨둔 유틸인가"는 실제 서비스 오너만 답할 수 있는 질문이라 판단을 보류했다.

---

## 31. 다섯 번째 하드닝 세션 — 실제 실행으로만 잡히는 버그와 병렬 에이전트 전수 재검토

30장까지의 작업은 대부분 "코드를 읽고 로직을 검증"하는 방식이었다. 이번 세션은 접근 자체를 바꿨다: **실제로 로컬 Docker Postgres/Redis에 앱을 부팅시키고, 진짜 마이그레이션을 실행하고, 프로덕션 이미지를 빌드해서 띄워보는** 실행 기반 검증을 먼저 한 바퀴 돌았고, 그다음 "그래도 코드에 더 남은 게 없는지" 확인하기 위해 **소스 파일 전체(약 95개 TypeScript 파일 + Python Lambda 5개)를 6개 영역으로 나눠 병렬 에이전트가 한 줄씩 다시 읽게** 하는 전수 재검토를 한 번 더 거쳤다. 두 방식은 잡아내는 버그의 종류가 서로 겹치지 않았다 — 이게 이 섹션의 핵심 교훈이다.

### 31.1 실행 기반 검증에서만 드러난 버그들

정적 코드 리뷰를 아무리 반복해도 안 보이고, 실제로 그 경로를 실행해야만 드러나는 버그들이었다.

- **프로덕션 Docker 이미지가 부팅 자체를 못 함**: `nest build`의 산출물이 `dist/main.js`가 아니라 `dist/src/main.js`였다. 원인은 프로젝트 루트에 있는 `clear-queue.ts`(빌드 대상이 아니라 `ts-node`로 직접 실행하는 스크립트) 때문에 TypeScript가 `rootDir`를 `src/`가 아니라 프로젝트 루트로 추론해버린 것 — `tsconfig.build.json`에 `rootDir: "./src"`를 명시하고 `clear-queue.ts`를 빌드 대상에서 제외해서 근본 원인을 고쳤다(Dockerfile의 `CMD`나 `main.ts`의 정적 파일 경로 계산을 개별적으로 땜질하는 대신). 이 버그가 있는 상태로는 **어떤 방식으로 배포하든 컨테이너가 시작하자마자 죽는다** — 유닛 테스트, `tsc --noEmit`, 심지어 `docker build` 성공까지도 이걸 못 잡는다. 오직 "빌드된 이미지를 실제로 `docker run`해서 로그를 보는 것"만이 잡을 수 있는 종류의 버그였다.
- **로컬 `npm run start:dev` 부팅 시 DI 그래프 실패 2건**: `VideoGateway`가 소켓 인증에 쓰는 `'IJwtService'` 토큰을 제공하는 `AuthModule`을 `VideoSocketModule`이 import하지 않고 있었고, `AuthRedisService`는 생성자에서 `RedisConnection.getConnection()`을 즉시 호출하다가 `RedisConnection`의 `onModuleInit()`이 아직 끝나지 않은 부팅 시점에 실패할 수 있었다(다른 곳들은 전부 메서드 호출 시점에 지연 조회하는 패턴을 쓰고 있었는데 이 파일만 예외였다).
- **로컬 dotenv 타이밍 버그**: `postgre.config.ts`가 DB 접속 설정을 모듈 최상단 `const`로 선언해서, `require()`되는 즉시(=`ConfigModule.forRoot()`가 `.env`를 로드하기 한참 전에) `process.env`를 읽어버렸다. docker-compose 배포에서는 OS 프로세스 환경에 값이 이미 박혀 있어 우연히 문제가 없었지만, `.env` 파일에만 의존하는 로컬 개발 부팅은 DB 접속 정보가 전부 비어서 기본 포트(5432)로 연결을 시도하다 실패했다. 함수로 감싸 지연 평가하도록 수정.
- **DB 마이그레이션이 깨끗한 DB에서도 실행 불가능**: 기존 마이그레이션 3개(`User`, `DiaryUserDateUnique`, `UserVersionColumn`) 중 첫 번째만 `users` 테이블을 만들고, `localAuth`/`socialAuth`/`diary`/`emotion` 테이블은 **어떤 마이그레이션도 만들지 않았다**. 순서대로 실행하면 두 번째 마이그레이션이 존재하지 않는 `diary` 테이블을 ALTER하려다 그 자리에서 실패한다 — `synchronize:true`인 로컬 개발에서는 늘 다 만들어졌기 때문에 지금까지 드러나지 않았을 뿐이다. 실제 운영 DB가 아직 없다는 걸 확인했으므로(하위호환을 신경 쓸 필요 없음), `synchronize:true`로 부팅시켜 TypeORM이 실제로 만드는 DDL을 캡처하고, 그걸로 단일 베이스라인 마이그레이션(`InitialSchema`)을 새로 작성해서 교체했다. 검증은 빈 DB에 마이그레이션 실행 → 그 위에 `synchronize:true`로 재부팅 → 추가 스키마 변경 쿼리가 0건인지 확인하는 방식으로 했다(처음엔 `version` 컬럼에 불필요한 `DEFAULT 1`이 섞여 들어가 있어서 diff가 하나 나왔고, 그것도 잡아서 고쳤다).

### 31.2 병렬 에이전트 전수 재검토에서 찾은 실사용 버그들 (총 14건)

소스 파일을 auth / users / diaries+emotion / socket-video / socket-llm+security / databases+email+lambda 6개 영역으로 나눠 각각 독립된 에이전트가 담당 파일을 전부 읽고 보고하게 했다. 아래는 실제로 확인해서 고친 것들이다.

**심각도 최상 — 인증/보안 우회**

- **이메일 로그인 비밀번호 검증 우회**: `auth.service.ts`의 로그인 로직이 `if (loginDto.provider === 'email' && loginDto.password)`로 비밀번호 검증 블록을 감싸고 있었다. `password`는 DTO에서 `@IsOptional()`이라, `provider: 'email'`에 `password` 필드를 아예 안 보내면 이 조건이 `false`가 되어 **비밀번호 검증 블록 전체를 건너뛰고** 바로 토큰이 발급됐다 — 이메일 주소만 알면 그 계정으로 로그인이 가능한 완전한 인증 우회였다. `provider === 'email'`이면 `password` 존재 여부와 무관하게 항상 검증 블록에 들어오도록 서비스 레이어를 고치고, DTO에도 `@ValidateIf`로 방어선을 하나 더 뒀다.
- **`GET /users`가 비밀번호 해시를 응답에 그대로 노출**: 이 엔드포인트가 `User` 엔티티를 그대로 반환했는데, 엔티티 조회 시 항상 `localAccount`/`socialAccount` 관계를 같이 로드한다. `ClassSerializerInterceptor`나 `@Exclude()` 같은 응답 직렬화 방어가 어디에도 없어서, 응답 JSON에 bcrypt 해시(`localAccount.password`)와 소셜 로그인 식별자(`socialAccount.socialId`)가 그대로 담겨 나가고 있었다. 안전한 필드만 명시적으로 골라 담는 `UserProfileResDto`로 교체.
- **영상 세션 하이재킹**: `handleStopVideoStream`이 "요청 userId가 인증된 사용자와 일치하는가"만 확인하고 "그 세션을 실제로 시작한 클라이언트인가"는 확인하지 않았다. 로그인한 사용자 A가 자기 진짜 userId로 다른 사용자 B의 활성 `sessionId`를 넣어 `stop-video-stream`을 보내면 B의 세션을 강제 종료시킬 수 있는 구조였다(같은 종류의 소켓 이벤트인 `audio-frame`/`video-frame`은 이미 `clientSessions` 맵으로 소유권을 확인하고 있었는데, 이 핸들러만 그 패턴을 빠뜨렸다). 동일한 소유권 검증을 추가.

**심각도 높음**

- **`POST /emotion`이 항상 400을 반환**: `CreateEmotionDto.emotionType`에 `@IsString()`과 `@IsEnum(숫자 enum)`이 동시에 걸려 있어서, 문자열을 보내면 `IsEnum` 실패, enum 값을 보내면 `IsString` 실패 — 어떤 입력도 두 검증을 동시에 통과할 수 없었다. `@IsString()` 제거.
- **일기 생성 실패 시 클라이언트가 무한 대기**: `LLMService.generateFinalDiary`의 실패 경로 4곳(감정 데이터 없음, LLM 호출 실패, JSON 추출 실패, JSON 파싱 실패)이 전부 예외 없이 빈 결과만 조용히 반환하고, 소켓 emit이 성공 경로에만 있어서 실패해도 클라이언트에 아무 신호가 안 갔다. 게다가 호출부(`video.service.ts`)는 빈 결과를 구분 없이 그대로 DB에 저장해서 내용 없는 빈 일기가 남았다. 실패 경로마다 `final-diary-error` emit을 추가하고, 호출부는 `todayDiary`가 비어있으면 저장을 건너뛰도록 수정.
- **Nonce 재전송 방지의 레이스 컨디션**: `CryptoService.validateNonce`의 Redis 경로가 `GET`으로 사용 여부를 먼저 확인하고 나중에 `SET`하는 두 단계 방식이라, 그 사이(await)에 동시에 들어온 같은 nonce 요청 두 개가 둘 다 "미사용"으로 보고 통과할 수 있었다 — 재전송 방지가 무력화되는 TOCTOU. `SET ... NX EX`로 "없을 때만 원자적으로 설정"하도록 교체.

**중간 심각도**

- **일기 "오늘" 행이 다른 날짜로 밀려날 수 있음**: `createDiary`가 서버가 계산한 "오늘" 범위로 찾은 행을 업데이트할 때, 클라이언트가 보낸 `date` 필드를 그대로 같이 저장했다. 클라이언트 시계 오차 등으로 실제 오늘이 아닌 `date`가 오면 방금 찾은 행의 날짜가 옮겨지고, 같은 날 재요청이 왔을 때 더는 그 행을 못 찾아 중복 행이 생기는 구조였다. 업데이트 시 `date`는 서버가 찾은 값으로 고정.
- **세션 타임아웃 경고 타이머 누수**: 프레임을 받을 때마다 호출되는 `resetSessionTimeout`이 `-warning` 접미사가 붙은 경고용 타이머는 안 지우고 새로 만들기만 해서, 통화가 길어질수록 정리 안 된 타이머가 계속 쌓였다. 정리 지점(`forceCleanupSession`, `stopVideoStream`)도 이 키를 놓치고 있었다. 두 타이머를 항상 같이 지우는 `clearSessionTimeouts` 헬퍼로 통합.
- **동적 버퍼 축소 시 메모리 카운터 어긋남**: 프레임 버퍼가 상한을 넘어 오래된 프레임을 `shift()`로 버릴 때, 그 프레임의 바이트 수를 세션 메모리 카운터에서 차감하지 않아서 실제 버퍼 내용과 카운터가 계속 어긋났다. 메모리 압박으로 버퍼가 줄어드는 상황(=이 분기가 더 자주 실행되는 상황)에서 더 잘 터지는 구조라, 결국 정상적인 스트림도 메모리 제한에 걸려 모든 프레임이 거부되는 오탐 DoS로 이어질 수 있었다. 버려지는 프레임만큼 카운터에서 차감하도록 수정.
- **세그먼트 업로드 중 세션이 정리되면 Map이 되살아남**: `createAndUploadVideoSegment`가 `videoQueue.add()`를 `await`하는 동안 세션 타임아웃이 발동해 `forceCleanupSession`이 그 세션의 상태를 전부 지울 수 있는데, `await`가 끝난 뒤 무조건 `frameBuffer`/메모리 카운터에 다시 값을 써서 이미 정리된 세션의 Map 항목이 되살아났다. 이후로는 그 세션을 청소할 타이머가 더 없어 영구 잔존. `await` 이후 세션이 여전히 활성 상태인지 확인하는 가드 추가.
- **파일 업로드 타입 오류가 500으로 응답됨**: 프로필 이미지 업로드의 Multer `fileFilter`가 잘못된 타입을 일반 `Error`로 거부하고 있어서, 전역 예외 필터가 `HttpException`으로 인식하지 못하고 명백한 클라이언트 입력 오류를 500으로 응답하고 있었다. `BadRequestException`으로 교체.
- **정상적인 자기 프로필 이미지 재제출이 거부됨**: `profileImage`의 `@MaxLength(50)`이 실제 S3가 발급하는 URL 길이(짧은 버킷 이름이어도 100자 이상)보다 훨씬 짧아서, 서버가 만든 URL을 그대로 재전송하는 정상 요청까지 막고 있었다. 500자로 상향.
- **존재하지 않는 감정 카탈로그 id를 수정/삭제해도 200 응답**: `EmotionService`가 `affected === 0`이어도 그냥 성공으로 처리하고 있었다(다이어리 쪽은 이미 이 케이스를 구분하고 있었는데 emotion만 빠져 있었다). `NotFoundException`을 던지도록 통일.

**낮은 심각도 / 정리성**

- S3 업로드 URL을 문자열로 직접 조립하는 곳들이 `AWS_REGION` 미설정 시 폴백 없이 그대로 `undefined`를 끼워 넣어 깨진 링크를 만들 수 있었다(S3 클라이언트 자체는 폴백이 있는데 URL 조립부만 없었다) — 폴백 상수를 공유하도록 통일.
- `LlmModule`이 이미 전역으로 등록된 `EventEmitter2`를 자기 `providers`에도 등록해서, 나중에 이 모듈 안에서 `EventEmitter2`를 주입받는 코드가 추가되면 전역 이벤트 버스가 아닌 고립된 인스턴스를 받게 되는 함정이 있었다 — 제거.
- `DB_POOL_SIZE` 환경변수가 죽은 설정이었다(TypeORM의 Postgres 드라이버가 `extra.max`를 `poolSize` 위에 덮어써서 항상 무시됨) — 혼란을 줄이기 위해 제거하고 `DB_POOL_MAX`/`DB_POOL_MIN`만 남겼다.
- `python.pipeline.ts`가 자식 프로세스 stdin에 `'error'` 리스너 없이 `write()`를 호출해서, 자식이 stdin을 읽기 전에 죽어있으면 EPIPE가 리스너 없는 이벤트로 그대로 throw되어(전역 `uncaughtException` 핸들러가 없으므로) 서버 프로세스 전체가 죽을 수 있었다 — 리스너 추가.
- Lambda `video_processor.py`의 `frame_interval = int(fps * FRAME_INTERVAL_SEC)`가 낮은 fps 값에서 0이 될 수 있어 `frame_count % frame_interval`이 `ZeroDivisionError`로 전체 영상 분석을 죽일 수 있었다 — `max(1, ...)`로 하한 설정.

### 31.3 실행 기반 검증 vs 코드 리뷰, 둘 다 필요했던 이유

이번 세션에서 실행 기반 검증(부팅, 마이그레이션, 이미지 빌드)이 잡은 버그들은 전부 "여러 파일/설정에 걸쳐 있어서 코드 하나만 보면 문제가 안 보이는" 종류였다(`tsconfig.build.json` + `Dockerfile` + `main.ts`의 조합, 3개 마이그레이션 파일 사이의 순서 의존성, 모듈 import 그래프). 반대로 병렬 코드 리뷰가 잡은 버그들(로그인 우회, 비밀번호 해시 노출, 세션 하이재킹)은 전부 **파일 하나 안의 로직 결함**이라 실행 없이 코드만 읽어도 발견 가능했지만, 동시에 "정상적으로 컴파일되고 대부분의 경로에서 정상 동작"하기 때문에 실행 기반 테스트(유닛 테스트 포함)만으로는 잡히지 않았다 — 실제로 이 버그들이 있는 상태에서도 기존 테스트 스위트는 전부 통과하고 있었다. 두 방법론이 겹치지 않는 종류의 결함을 잡아낸다는 게 이번 세션에서 가장 뚜렷하게 확인된 지점이다.

---

## 32. 여섯 번째 하드닝 세션 — 미뤄뒀던 구조적 개선 항목 실제 해결

31장에서 "판단이 필요해서 미뤘다"고 기록했던 항목들을 이 세션에서 실제로 해결했다(감정 카탈로그 role 기반 접근 제어는 제외 — User 엔티티에 role 개념 자체를 새로 설계해야 하는 더 큰 범위라 별도로 남김). 전부 회귀 테스트로 고정하고, 스키마가 바뀌는 항목은 실제 Postgres에 마이그레이션을 실행해 검증했다.

### 32.1 `npm audit` — 강제 업그레이드 대신 선택적 오버라이드

`npm audit fix --force`를 그대로 실행하면 `bull`을 4.16.5에서 1.1.3으로(3개 메이저 버전 하위 호환 없이 다운그레이드) 설치하려 했다 — Bull이 내부적으로 `uuid.v4()` 하나만 쓰는데, npm 리졸버가 취약한 uuid 의존성을 벗어나는 가장 쉬운 경로로 무작정 오래된 bull 버전을 골라버린 것이다. 그대로 뒀으면 영상 처리 큐 전체가 깨졌을 것이다.

그래서 무엇이 실제로 프로덕션에 도달하는지부터 확인했다(`npm ls --omit=dev`): `picomatch`/`tmp`/`webpack`은 전부 `@nestjs/cli`(devDependency)에만 걸려있어 프로덕션 이미지에는 아예 포함되지 않는다는 걸 확인하고 우선순위에서 제외했다. 실제로 프로덕션에 남는 취약점만 하나씩 조사해서:
- `uuid`(bull이 사용, `.v4()` API만 씀 — 버전 간 안정적)와 `qs`(body-parser가 사용)는 `package.json`의 `overrides` 필드로 안전한 버전을 강제 지정.
- `multer`/`file-type`도 같은 방식으로 오버라이드(단, `file-type@22`는 Node 22+를 요구해서 우리 Node 20 환경과 안 맞아 Node 20 호환 버전인 `21.3.4`로 조정 — 버전을 무조건 최신으로 올리는 게 아니라 실행 환경 제약도 같이 확인해야 한다는 걸 보여주는 사례).
- `nodemailer`는 직접 의존성이라 `package.json`에서 바로 6.x → 9.x로 업그레이드.
- `@nestjs/core`/`@nestjs/swagger`가 끌어오는 `lodash`/`js-yaml` 취약점은 NestJS v10→v11 메이저 업그레이드가 있어야만 고쳐진다 — `package.json`이 `^10.0.0`으로 못박혀 있고 프레임워크 전체에 영향을 주는 변경이라 별도 계획 없이 지금 밀어붙이지 않기로 했다(아래 33.A에 남김).

결과: 프로덕션 취약점 19개(critical 3, high/moderate 16) → 10개(전부 NestJS v11 필요분). critical은 0개. `npm ci` 재설치 + 전체 테스트 + 프로덕션 빌드 + 실제 컨테이너 부팅까지 다시 확인했다.

### 32.2 Refresh token 회전 레이스 컨디션 — Lua 스크립트로 원자화

`AuthRedisService.getUserIdByRefreshToken`(GET)과 `removeRefreshToken`(DEL)이 별개의 두 Redis 왕복이라, 같은 refresh token으로 거의 동시에 두 번 `/auth/refresh`를 호출하면 둘 다 GET에서 "아직 유효함"을 보고 통과해 각각 새 토큰 쌍을 발급받을 수 있었다 — 토큰 회전이 도난 탐지 수단으로 기능하지 못하는 상태였다. `GETDEL`(Redis 6.2+ 전용 커맨드) 대신 어느 Redis 버전에서도 동작하는 `EVAL` 기반 Lua 스크립트로 "조회 후 있으면 즉시 삭제"를 원자적으로 묶었다:

```lua
local value = redis.call('GET', KEYS[1])
if value then redis.call('DEL', KEYS[1]) end
return value
```

두 요청 중 실제로 값을 가져가는(=원자적으로 먼저 실행되는) 쪽만 `userId`를 받고, 나머지는 `null`을 받아 거부된다.

### 32.3 이메일 대소문자 정규화 — 엔티티 훅 + 모든 조회 경로

`User.email`에 `@BeforeInsert()`/`@BeforeUpdate()` 훅을 추가해 저장 시점에 항상 `trim().toLowerCase()`로 정규화했다. 그런데 이것만으로는 부족했다 — TypeORM의 `@BeforeUpdate()`는 `repository.save()`(엔티티 인스턴스 저장)에서만 발동하고, `repository.update(criteria, partial)`(raw 쿼리) 경로는 훅을 거치지 않는다. `updateUserIsVerified`가 정확히 이 raw-쿼리 경로였어서 별도로 정규화가 필요했다. 조회 쪽(`findUserByEmail`, `findUserbyEmail`, `findUserByEmailWithDeleted`)과 Redis 키로 이메일을 직접 쓰는 서비스 메서드들(인증 코드 발급/검증, 비밀번호 재설정, 계정 복구, 로그인 rate-limit 키)까지 전부 입력값을 소문자화하도록 맞췄다 — 한 곳만 고치면 나머지 경로에서 대소문자 불일치로 "가입할 때랑 다른 케이스로 로그인하면 실패"하거나 "인증 코드 rate limit이 케이스만 바꾸면 우회됨" 같은 새로운 버그가 생기기 때문에, 이메일이 들어오는 진입점을 전부 찾아서 일관되게 처리해야 했다.

### 32.4 `localAuth`/`socialAuth`/`emotion` 감사 컬럼 추가 — 마이그레이션 재검증까지

세 엔티티가 TypeORM 기본 `BaseEntity`(빈 ActiveRecord용 클래스)를 상속하고 있던 걸 프로젝트 공통 `BaseEntity`(`createdAt`/`updatedAt`/`deletedAt`/`deleteReason`)로 교체했다. 스키마가 바뀌는 변경이라 31장에서 썼던 것과 동일한 절차를 다시 밟았다: 빈 Postgres에 `synchronize:true`로 부팅시켜 새 DDL 캡처 → 기존 `InitialSchema` 마이그레이션 파일에 반영(별도 마이그레이션을 추가하는 대신 아직 실 운영 DB가 없다는 전제하에 베이스라인 자체를 갱신) → 빈 DB에 마이그레이션 재실행 → 그 위에 다시 `synchronize:true`로 부팅해 스키마 diff가 0인지 확인. 세 번째 스키마 변경인데도 매번 이 사이클을 새로 도는 게 번거로워 보일 수 있지만, "마이그레이션 파일과 엔티티 정의가 실제로 일치하는지"를 코드 리뷰만으로는 확신할 수 없어서(31장에서 이미 한 번 불일치를 놓칠 뻔한 경험이 있다) 매번 실제로 검증하는 쪽을 택했다.

### 32.5 Lambda SSRF 방어 강화 — DNS 리바인딩 대응 (IP 고정)

`_assert_safe_url()`이 호스트명을 resolve해서 사설/내부 IP를 차단한 뒤, 실제 다운로드는 `requests.get(url, ...)`으로 같은 호스트명을 다시 요청했다 — 그 사이에 DNS 응답이 바뀌면(공격자가 짧은 TTL로 자기 도메인의 DNS를 조작) 검증 시점과 실제 연결 시점의 IP가 달라지는 TOCTOU였다. `urllib3.util.connection.create_connection`을 요청 범위 안에서만 임시로 치환하는 컨텍스트 매니저(`_pin_dns`)를 추가해서, 검증에 쓴 IP로 실제 TCP 연결도 고정되도록 했다. TLS SNI/`Host` 헤더/인증서 검증은 `create_connection`보다 상위 계층(호스트명 기준)에서 이뤄지므로 이 패치는 그 부분에 영향을 주지 않는다 — 순수하게 "어느 IP로 TCP 연결을 맺을지"만 가로챈다. (참고: 모듈 레벨 함수를 일시 치환하는 방식이라 완전히 스레드 세이프하진 않지만, 이 Lambda 핸들러는 요청당 단일 스레드로 실행되는 전제라 실사용에는 영향이 없다 — 실제 네트워크 공격 시나리오를 재현할 수 없는 로컬 환경이라 문법 검증 이상의 실행 검증은 못 했다는 점은 정직하게 남긴다.)

### 32.6 LLM rate limiter 레이스 컨디션 — Promise 기반 뮤텍스로 직렬화

`LLMService`의 세 호출 경로(`_callGeminiStream`/`callGemini`/`callGeminiWithHistory`)가 전부 "마지막 호출 시각 읽기 → 필요하면 대기 → 갱신"을 독립적으로 수행하고 있어서, 서로 다른 세션이 동시에 호출하면 둘 다 같은(오래된) `lastApiCallTime`을 보고 같은 대기시간을 계산한 뒤 대기가 끝나면 거의 동시에 API를 호출할 수 있었다 — `MIN_API_CALL_INTERVAL` 스로틀링이 사실상 무력화되는 구조. 세 곳에 중복돼 있던 로직을 `throttleApiCall()` 하나로 합치고, Promise 체인 기반의 간단한 비동기 뮤텍스로 감쌌다:

```ts
private rateLimitQueue: Promise<void> = Promise.resolve();

private async throttleApiCall(): Promise<void> {
  const previous = this.rateLimitQueue;
  let release!: () => void;
  this.rateLimitQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;              // 앞선 호출이 끝날 때까지 대기
  try { /* 대기/갱신 로직 */ }
  finally { release(); }       // 다음 대기자에게 순서를 넘김
}
```

각 호출은 "현재 락"을 캡처하고 즉시 "다음 락"으로 교체한 뒤, 캡처해둔 이전 락이 끝나길 기다린다 — JS가 단일 스레드라 이 캡처+교체 구간에는 `await`가 없어 두 동시 호출이 서로 끼어들 수 없다. 결과적으로 두 번째 호출은 첫 번째가 `lastApiCallTime`을 갱신하고 락을 놓은 뒤에야 자기 차례의 대기를 시작하게 되어, 레이스가 사라진다. 유닛 테스트로는 "동시에 두 번 호출했을 때 두 완료 시각 사이에 최소 `MIN_API_CALL_INTERVAL`만큼의 간격이 있는가"를 가짜 타이머로 직접 검증했다(레이스가 남아있었다면 이 테스트는 실패했을 것이다).

### 32.7 전부 다시 검증

`tsc --noEmit`, `eslint`, 전체 유닛 테스트(455개), `npm run build`, 그리고 실제 Postgres/Redis에 붙여 마이그레이션 실행 → 프로덕션 이미지 빌드 → 컨테이너 부팅 → `/health` 200 확인까지 전부 다시 돌렸다.

---

## 33. 최종 정리 — 진짜로 남은 일

여러 라운드의 코드 리뷰(병렬 에이전트 2회 이상), 실제 로컬 부팅/마이그레이션/이미지 빌드 검증을 여러 차례, 455개 유닛 테스트(커버리지 80%대), `tsc`/`eslint`/`npm audit` 통과까지 거친 뒤에도, 정직하게 남겨야 하는 항목들을 아래에 정리한다. **A는 코드로 고칠 수 있지만 제품/아키텍처 판단이 필요해 의도적으로 미룬 것들이고, B는 이 개발 환경 안에서는 원천적으로 검증이 불가능한 것들이다.**

### A. 구조적으로 미뤄둔 개선 항목 (판단이 필요해서 지금 안 고친 것)

- **감정 카탈로그(`/emotion`)에 role 기반 접근 제어 없음**: 로그인만 하면 누구나 전역 감정 아이콘 카탈로그를 생성/수정/삭제할 수 있다. 이 앱 전체에 admin/user 구분 자체가 없어서, 제대로 고치려면 `User` 엔티티에 role 컬럼을 추가하고 가드를 새로 설계해야 하는 범위 확장이 필요해 미뤘다(30.7에서도 이미 언급됐던 항목).
- **`npm audit` 잔여 취약점 (10개, 전부 NestJS v11 필요)**: `@nestjs/core`/`@nestjs/swagger`가 끌어오는 `lodash`/`js-yaml` 등은 `@nestjs/core@11.1.28`/`@nestjs/swagger@11.4.5`로 올려야만 고쳐지는데, `package.json`이 `^10.0.0`으로 못박혀 있고 NestJS 메이저 업그레이드는 프레임워크 전체(DI, 데코레이터, 모듈 시스템)에 영향을 줄 수 있는 큰 변경이라 회귀 위험 대비 지금 밀어붙이지 않았다. (32.1에서 안전하게 오버라이드 가능했던 `uuid`/`qs`/`multer`/`file-type`/`nodemailer`는 이미 해결됨.)

### B. 이 환경에서는 실제로 실행해볼 수 없는 것 (실제 배포/서비스 환경이 있어야 확인 가능)

1. **실제 키로 외부 API 호출** — Gemini, 카카오/구글/애플 OAuth, AWS S3/Lambda, Google Cloud Speech-to-Text. 지금까지의 검증은 전부 mock 기반이고, 실제 자격증명으로 호출했을 때의 응답 스키마·레이턴시·요금·rate limit은 실제 배포 후에만 확인된다.
2. **실제 서버 스펙에서의 부하** — 로컬 맥북 기준으로는 REST API(k6)와 영상 소켓 세션(자체 제작 socket.io-client 스크립트) 둘 다 1000 동시 수준까지 구조적 결함(누수/크래시/실패) 없이 확인했다(34.9 참고). 하지만 이건 "코드 구조상 문제가 없다"는 것이지 "실제 EC2 스펙에서 몇 명까지 버틴다"는 답은 아니다 — 로컬호스트 네트워크(레이턴시 0에 가까움)와 실제 인터넷 환경은 다르고, EC2 인스턴스 스펙(특히 vCPU 수, `VIDEO_MERGE_CONCURRENCY`와 직결)에 따라 실제 한계는 훨씬 낮아질 수 있다.
3. **진짜 EC2에 배포해서 도는 걸 보는 것** — CI/CD 파이프라인 자체는 구성해뒀지만(Docker Hub 로그인, `DEPLOY_ENABLED` 게이팅), 실제 배포 대상 서버가 아직 없어 end-to-end로 한 번도 돌려본 적이 없다.
4. **실제 모바일 클라이언트와의 연동** — 소켓 프로토콜, HMAC 서명 헤더, 재연결 시나리오 전부 서버 쪽 로직/테스트로만 검증했고, 실제 클라이언트가 이 계약을 정확히 지키며 통신하는지는 클라이언트-서버 통합 테스트가 있어야 확인된다.

---

## 34. 일곱 번째 세션 — 테스트 커버리지 90%대 진입, 부하 테스트로 잡은 실전 버그들, 영상 파이프라인 병렬화

이 세션은 "배포 전 마지막 점검"으로 시작해서 세 갈래로 커졌다: (1) 유닛 테스트 커버리지를 80%대에서 90%대로 끌어올리는 작업, (2) 로컬에 실제 서버를 띄우고 k6/자체 제작 소켓 스크립트로 부하를 걸어 코드 리뷰만으로는 못 잡는 버그를 찾는 작업, (3) 그 과정에서 발견한 영상 처리 파이프라인의 구조적 병목(순차 처리) 해결. 이번 세션의 특징은 **"유닛 테스트로는 안 잡히고 실제로 트래픽을 흘려봐야만 드러나는 버그"를 다수 발견했다는 점**이다 — 아래 34.4~34.6이 전부 그런 사례다.

### 34.1 테스트 커버리지 80.67% → 94%대

`video.service.ts`(Lambda/STT 재시도 경로 포함), `video.gateway.ts`, `auth.guard.ts`/`auth.exception.ts`의 남은 분기를 채우고, `*.module.ts` 6개(Email/Security/Auth/Emotion/Diaries/Users)에 DI 그래프 검증 테스트를 추가했다. `VideoSocketModule`/`LlmModule`/`AppModule`/`DatabaseModule`은 실제 Postgres/Redis/Bull 연결이 필요해 유닛 테스트로 의미 있게 검증하기 어려워 제외했다(기존 `common/databases/**` 제외 관행과 동일 선상). `main.ts`/`*.d.ts`도 구조적으로 테스트 불가능한 부트스트랩/타입 선언 코드라 `collectCoverageFrom`에서 제외했다. 최종 592개 테스트, 94%대 커버리지.

### 34.2 `video.service.ts` 리팩터링 — 재시도 로직 통합 + 세그먼트 인터벌 정책 분리

`callSTTWithRetry`(STT)와 `callLambdaWithRetry`(Lambda)가 거의 동일한 지수/선형 백오프 재시도 로직을 각자 구현하고 있던 걸 `src/common/utils/retry.util.ts`의 `retryWithBackoff()` 하나로 통합했다(로그 메시지·백오프 공식은 원래 동작 그대로 보존, 기존 테스트 전부 무수정으로 통과). 또한 "최근 지연시간 이력을 보고 다음 세그먼트 업로드 인터벌을 결정하는" 로직을 `SegmentIntervalPolicy`라는 별도 클래스로 뽑아냈다 — 타이머/세션 Map 소유권(과거 동시성 버그가 있었던 부분, 30장 참고)은 `VideoService`에 그대로 남기고, 순수 결정 로직만 분리해 독립적으로 테스트 가능하게 만들었다(100% 커버리지).

### 34.3 빌드 캐시 버그 — `deleteOutDir` + incremental tsbuildinfo 위치 불일치

디버깅 과정에서 `dist`를 수동으로 지우고 다시 빌드했더니 **에러 없이 "성공"하면서 실제로는 아무 파일도 emit 안 되는** 현상을 발견했다. 원인: `tsconfig.json`의 `incremental: true` 캐시(`.tsbuildinfo`)가 기본적으로 프로젝트 루트에 생기는데, `nest-cli.json`의 `deleteOutDir: true`는 `dist`만 지우고 이 캐시 파일은 그대로 둔다. `dist`가 사라진 뒤에도 tsc는 캐시만 보고 "소스 안 바뀌었으니 이미 최신"이라 판단해 emit을 건너뛴다. `tsconfig.build.json`에 `tsBuildInfoFile: "./dist/.tsbuildinfo"`를 추가해 캐시를 `dist` 안으로 옮기니, `deleteOutDir`가 캐시까지 항상 같이 지워서 더 이상 어긋나지 않는다. "dist 수동 삭제 후 재빌드" 시나리오로 재현·검증까지 마쳤다. CI에는 이 캐시 파일이 커밋된 적 없어 영향 없었지만, 로컬/도커 빌드 환경에서는 언제든 터질 수 있던 잠재 버그였다.

### 34.4 unhandled rejection이 서버 전체를 죽이던 크래시 — 부하 테스트로 발견

STT 키가 없는 로컬 환경에서 오디오 프레임을 계속 보내며 부하를 걸던 중, Google Cloud Speech 클라이언트 라이브러리 내부(우리 코드의 try/catch 밖)에서 발생한 비동기 에러가 **처리되지 않은 Promise rejection**이 되어 Node 프로세스 전체를 즉시 종료시키는 걸 발견했다. `main.ts`에 `unhandledRejection`(로그만 남기고 프로세스는 살림 — 한 세션의 백그라운드 작업 실패 하나가 다른 모든 사용자의 활성 연결까지 끊는 걸 막기 위해)과 `uncaughtException`(로그 남기고 기존 graceful shutdown 절차를 태워서 최소한 깨끗하게 종료) 전역 핸들러를 추가했다. 부하 테스트를 다시 돌려 실제로 서버가 살아남는 것까지 확인했다.

### 34.5 큐 대기 알림 누락 + S3 정리 실패가 대기열 처리를 막던 버그

`VideoService.startVideoStream`이 `MAX_CONCURRENT_SESSIONS`를 넘으면 요청을 `waitingQueue`에 넣고 클라이언트에게 "대기열에 등록됨" 메시지를 **한 번만** 보낸 뒤, 나중에 자리가 나서 그 세션이 실제로 시작/실패해도 원래 요청했던 소켓에게 다시 알려주는 코드가 없었다(클라이언트는 영원히 결과를 모름). `VideoStreamQueuedException` 타입을 도입해 게이트웨이가 "대기 중"과 "진짜 에러"를 문자열 매칭이 아니라 타입으로 구분하게 하고, `EventEmitter2`로 큐 해결 시 원래 클라이언트에게 `video-stream-started`/`video-stream-error`를 재발송하도록 만들었다.

이 기능을 실제 서버로 검증하는 과정에서 **더 근본적인 버그**를 하나 더 찾았다: `stopVideoStream`/`forceCleanupSession`이 `activeStreams`에서 세션을 이미 지운 뒤 마지막에 `videoS3Service.cleanupSessionFrames()`를 호출하는데, 이게 try/catch 없이 그대로 await되고 있어서 S3 정리가 실패하면(로컬처럼 자격증명 문제든, 실제 운영에서 일시적 네트워크 장애든) **그 뒤에 있던 `processWaitingQueue()` 호출 자체가 스킵**됐다 — 슬롯은 실제로 비었는데 대기열 처리가 안 되는 상태. 게다가 이 예외가 게이트웨이까지 전파되면 정상적으로 스트림을 끈 사용자에게도 `video-stream-stopped` 대신 `video-stream-error`가 나가는 이중 문제였다. S3 정리를 try/catch로 감싸 실패해도 로그만 남기고 계속 진행하도록 고쳤다. 대기열 알림 기능은 실제 서버로 "50개 세션 채우기 → 51번째 큐잉 → 하나 종료 → 큐에 있던 클라이언트가 진짜로 `video-stream-started` 받는지" 시나리오까지 라이브 검증했다.

### 34.6 회원가입 시 이메일 발송 실패가 계정 생성 자체를 실패로 만들던 버그

`UsersService.createUser`가 트랜잭션으로 User/LocalAuth를 커밋한 **뒤에** `sendEmailVerificationCode()`를 try/catch 없이 호출하고 있어서, 인증 메일 발송이 실패하면(로컬 부하 테스트 중 실제로 재현됨) 계정은 이미 DB에 만들어졌는데 API는 500을 반환했다 — 클라이언트는 "가입 실패"로 보지만 실제론 계정이 존재해서, 같은 이메일로 재시도하면 "이미 존재하는 사용자"로 막히는 복구 불가능한 상태가 됐다. 메일 발송을 try/catch로 감싸 실패해도 가입 자체는 성공시키도록 고쳤다(다른 곳의 degraded-mode 패턴과 동일한 원칙).

### 34.7 영상/음성 프레임 재전송(replay) 공격 방어 — nonce/timestamp 실제 검증 추가

`VideoFrameDto`가 `fileHash`/`signature`/`nonce` 필드를 받고 있었는데, `processVideoFrame`은 해시 무결성과 서명만 검증하고 **`nonce`(재전송 방지)와 `timestamp`(신선도)는 한 번도 검증하지 않고 있었다** — 캡처해둔 정상 서명 프레임을 그대로 재전송해도 서명 자체는 유효하니 계속 통과되는 상태였다. `CryptoService.validateTimestamp`/`validateNonce`(이미 구현돼 있었지만 이 경로에서는 미사용) 호출을 추가했다. 이어서 `AudioFrameDto`에는 애초에 이 보안 필드들 자체가 없었다는 걸 확인하고(오디오도 검증 대상이 맞다는 논의 끝에), `VideoFrameDto`와 완전히 동일한 필드/로직을 `processAudioFrame`에도 추가해 두 경로를 동등하게 맞췄다.

검증 방법이 흥미로운데, 보안 체크에 걸린 프레임은 서버가 클라이언트에게 별도 에러 이벤트를 보내지 않고(현재 설계상) 조용히 버리기만 하므로, 실제 서버로 라이브 검증할 때 클라이언트 이벤트가 아니라 **서버 로그 파일**에 찍히는 검증 실패 메시지로 판정해야 했다(`test/load-test/verify-frame-security.mjs`). 이 과정에서 로그를 문자열로 디코딩한 뒤 바이트 오프셋으로 slice하면 한글 등 멀티바이트 문자 때문에 위치가 어긋나는 버그를 만나서, Buffer 상태에서 먼저 자르고 나중에 디코딩하도록 고쳤다. 최종적으로 변조된 해시/위조된 서명/오래된 timestamp/nonce 재사용 4가지 케이스 전부 video-frame과 audio-frame 양쪽에서 실제 서버로 확인했다.

### 34.8 죽은 코드 및 작동하지 않던 보안 미들웨어 제거

- `src/common/decorators/log.decorator.ts`(`LogMethod`): 자기 자신의 테스트 파일 말고는 실제 코드 어디에도 적용된 곳이 없는 완전한 죽은 코드라 삭제.
- `src/common/security/security.middleware.ts`(`SecurityMiddleware`): REST API 전 라우트에 HMAC 서명 헤더(`x-signature`/`x-timestamp`/`x-nonce`)를 강제하도록 설계돼 있었는데, 실제로 테스트해보니 **어떤 라우트에도 전혀 적용되지 않고** 그냥 통과되고 있었다. 원인은 NestJS가 `forRoutes('*')`로 라우트별 미들웨어를 마운트하는 방식 때문에 Express가 매칭된 라우트 자체를 "마운트 지점"으로 소비해버려서, 미들웨어 안에서 보이는 `req.path`가 실제 요청 경로가 무엇이든 항상 `"/"`로 찍히는 것이었다(직접 로그를 찍어서 확인) — 제외 조건(`req.path === '/'`)에 모든 요청이 걸려 보안 체크 자체가 통째로 스킵되고 있었다. 게다가 이 검증이 원래 필요했던 대상은 REST API가 아니라 영상/음성 소켓 프레임 전송이었는데, Socket.IO는 Express 미들웨어 파이프라인을 아예 거치지 않으므로 이 미들웨어는 고쳐도 원래 목적을 달성할 수 없는 구조였다. 실제로 필요한 검증(해시/서명/nonce/timestamp)은 34.7에서 `VideoService`에 직접 구현했으므로, 이 미들웨어는 버그를 고치는 대신 완전히 제거했다(`main.ts`의 관련 CORS 허용 헤더도 같이 정리).

### 34.9 부하 테스트 — REST API, 영상 소켓 세션, 1000 동시 수준까지

`test/load-test/`에 재사용 가능한 스크립트들을 만들었다: `seed-users.mjs`(실제 `/users/local` + `/auth/login` API로 부하 테스트용 사용자 생성, 이메일 인증만 DB 직접 처리로 우회), `rest-api.k6.js`(k6 기반 REST API 부하), `video-socket.mjs`/`staged-ramp-test.mjs`(자체 제작 socket.io-client 기반 영상 세션 부하 — Artillery의 socket.io 플러그인이 deprecated + 구버전 의존이라 직접 제어 가능한 스크립트를 선택).

REST API는 50 동시 사용자 기준 에러율 0%, p95 23ms. 영상 소켓 세션은 `MAX_CONCURRENT_SESSIONS`를 테스트용으로 크게 풀어둔 뒤(운영에서 설계된 제한이 아니라 진짜 구조적 한계를 보기 위해) 100 단위로 100→1000까지 단계적으로 올렸는데, **전 구간 연결/세션 시작 성공률 100%, 메모리도 요청 수에 비례해 완만히 증가(190MB→436MB)할 뿐 누수 패턴 없음**을 확인했다. 단, 이 테스트는 `aiProcessingEnabled: false`로 돌려 Lambda/S3/STT 등 외부 API 호출 경로는 의도적으로 제외했다 — 로컬에 그 키들이 없기도 하고, "소켓 연결·세션 관리·프레임 버퍼링" 구간과 "외부 API 호출" 구간은 성격이 완전히 달라서다. 그리고 이 결과는 로컬 맥북 + 로컬호스트 네트워크 기준이라, 실제 EC2 스펙에서의 한계를 보장하지 않는다(33.B.2 참고).

### 34.10 영상 처리 파이프라인 병렬화 — FFmpeg 병합과 Lambda 분석 job 분리

34.9의 부하 테스트는 AI 분석을 꺼둔 채로 진행했는데, 대화 중 "AI 분석 결과를 사용자에게 빠르게 줘야 하는데 동시 사용자가 늘면 지연이 심해지지 않겠냐"는 질문에서 실제 병목을 찾았다. `video-processing.processor.ts`의 `@Process('merge-video')`가 concurrency 옵션 없이(Bull 기본값 1) FFmpeg 병합 → S3 업로드 → Lambda 호출까지 전부 **하나의 job**으로 순차 처리하고 있었다 — 세션 수와 무관하게 전체 애플리케이션에서 세그먼트 처리가 한 번에 하나씩만 진행되는 구조였다. 세그먼트는 세션당 기본 5초마다 하나씩 생성되는데(`SegmentIntervalPolicy`), 동시 사용자가 조금만 늘어도 "생산 속도 > 처리 속도"가 되어 대기열이 계속 쌓이고, 뒤에 통화한 사용자일수록 AI 결과를 점점 늦게 받는 구조였다.

근본 원인은 성격이 다른 두 작업이 한 job에 묶여있었다는 것: FFmpeg 병합은 CPU 바운드라 서버 코어 수 이상으로 병렬화해봤자 서로 자원만 뺏어먹지만, Lambda 호출은 네트워크 응답을 기다리는 I/O 바운드라 서버 CPU를 거의 안 쓰고 AWS Lambda 계정 동시실행 한도(기본 1000)까지 훨씬 자유롭게 병렬화할 수 있다. 하나로 묶여있으면 concurrency를 아무리 올려도 CPU가 무거운 FFmpeg 쪽 한계에 전체가 끌려간다.

`merge-video`(FFmpeg 병합 + S3 업로드만, `concurrency: VIDEO_MERGE_CONCURRENCY` 기본 2)와 `analyze-segment`(Lambda 호출 + 실시간 일기 생성, `concurrency: VIDEO_ANALYZE_CONCURRENCY` 기본 20)로 job을 분리했다 — 같은 Bull 큐(`video-processing`) 안에서 NestJS `@Process({name, concurrency})` 데코레이터로 job 이름별 concurrency를 따로 지정할 수 있어 별도 큐/모듈 변경 없이 가능했다. `merge-video`가 끝나면 (AI 처리가 켜져 있을 때만) `analyze-segment` job을 큐에 새로 등록하는 방식. 실 운영 시 `VIDEO_MERGE_CONCURRENCY`는 EC2 vCPU 수에 맞추고, `VIDEO_ANALYZE_CONCURRENCY`는 Lambda 동시실행 한도를 보며 조절하면 된다.

### 34.11 전부 다시 검증

`tsc --noEmit`, `eslint`, 전체 유닛 테스트(603개, 커버리지 94%대), `npm run build`, 그리고 실제 Postgres/Redis 컨테이너에 붙여서: 마이그레이션 자동 적용 → 프로덕션 빌드 → 컨테이너 부팅 → `/health` 200 확인 → REST API 부하 테스트 → 영상 소켓 부하 테스트(100~1000단계) → 대기열 알림/프레임 보안 라이브 검증까지 전부 실제로 돌려서 확인했다. e2e 스펙(`test/e2e/`)도 별도로 재확인 — 그 과정에서 `app.e2e-spec.ts`가 `AppModule` 전체를 import하다가 `VideoSocketModule`↔`LlmModule`의 순환 `forwardRef`를 `@nestjs/testing`의 `TestingModule.compile()`이 무한 재귀로 못 풀어내는(실제 `NestFactory.create()` 부팅에서는 문제없음 — 테스트 모듈 컴파일 경로에서만 발생) 사전부터 있던 버그를 발견해, 이 테스트에 필요한 `AppController`/`AppService`만 최소로 구성하도록 고쳤다.

### 34.12 5000~15000 규모 부하 테스트 — 클라이언트 병목을 넘어서다가 실제 프로덕션 버그를 하나 더 찾다

34.9의 1000단계 테스트 이후 "얼마나 더 올려야 진짜로 무너지는지" 보기 위해 규모를 더 키웠다. 단일 Node 프로세스 스크립트(`staged-ramp-test.mjs`)로 2000→10000까지 올려보니 2000까지는 100% 성공했지만 3000부터 성공률이 떨어지기 시작했다(3000: 81%, 7000: 58%). 그런데 서버 프로세스는 이 구간 내내 한 번도 죽지 않았고 크래시/EMFILE 흔적도 없었다 — 그래서 이게 "서버의 한계"가 아니라 "테스트 스크립트(클라이언트) 자체의 한계"라고 의심하고, `child_process.fork()`로 CPU 코어 수만큼(8개) 워커 프로세스를 띄워 부하 생성 자체를 분산하는 `staged-ramp-test-clustered.mjs`/`ramp-worker.mjs`를 새로 만들었다. 5000단계에서 성공률이 68%(단일 프로세스 추정치) → 85.1%로 뛰어올라 가설이 맞았음을 확인했다.

하지만 10000단계에서 성공률이 85%→8.2%로 급락했다. 원인을 조사하며 `netstat -an`으로 확인해보니: 이 macOS의 임시 포트(ephemeral port) 범위가 `49152~65535`(총 16,384개)뿐인데, 직전 5000단계에서 끊은 소켓 1,388개가 아직 `TIME_WAIT` 상태로 남아 포트를 붙잡고 있었다. 로컬호스트에서 로컬호스트로 셀프 테스트를 하면 클라이언트(8개 워커 전부 포함)가 전부 같은 OS의 임시 포트 풀을 나눠 쓰게 되는데, 그 풀 자체가 수만 개 규모의 동시 연결을 감당하기엔 너무 작았던 것이다. 15000단계도 마찬가지(9.1%)로, 이건 **"소울메이트 서버가 1만 명 근처에서 무너진다"가 아니라 "로컬 자체 테스트 방법론의 한계"**라는 결론을 내렸다 — 실제 서비스에서는 사용자들이 전부 다른 IP에서 접속하므로 이 특정 포트 고갈 현상 자체가 발생하지 않는다(서버는 리스닝 포트 하나만 쓰고, 클라이언트별 IP+포트 조합이 겹치지 않기 때문).

그런데 이 조사 과정에서 **로컬 테스트 아티팩트가 아니라 실제 프로덕션에도 해당하는 버그**를 하나 발견했다: `video.service.ts`의 `callLambdaWithRetry`가 기본 `axios.post()`를 그대로 쓰고 있었는데, Node의 `http`/`https` 글로벌 에이전트는 `keepAlive`가 기본으로 꺼져있다 — 즉 세그먼트마다(세션당 몇 초 간격으로 반복) Lambda를 호출할 때마다 매번 새 TCP+TLS 연결을 맺고, 응답을 받자마자 닫아서 `TIME_WAIT`으로 흘려보내고 있었다. 동시 세션이 많아지면 **서버 자신이 Lambda로 나가는 outbound 연결 때문에** 방금 로컬 테스트에서 재현한 것과 똑같은 방식으로 서버의 임시 포트가 소진될 수 있는 구조였다. `axios.create({ httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 50 }) })`로 만든 재사용 가능한 인스턴스로 교체해서 연결을 재사용하도록 고쳤다(S3 쪽은 AWS SDK v3의 `S3Client`를 싱글턴으로 재사용하고 있고 v3의 기본 HTTP 핸들러가 keep-alive를 쓰므로 이미 안전했음을 확인).

`tsc`/`eslint`/전체 테스트(603개)/`npm run build`까지 재검증 완료.

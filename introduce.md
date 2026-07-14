# 소울메이트(Soulmate) 백엔드 — 프로젝트 경험 정리

> NestJS/TypeScript 기반으로 실시간 화상통화 중 사용자의 음성·영상을 분석해 감정을 추출하고, AI가 자동으로 하루를 회고하는 일기를 생성해주는 백엔드. 아래 내용은 실제 소스 코드(`src/**`, `test/**`, `Dockerfile`, `.github/workflows/**` 등)를 직접 읽고 검증한 내용을 바탕으로 정리했다.

---

## 1. 서비스 개요 & 기술 스택

- **프레임워크**: NestJS(TypeScript), 모듈/컨트롤러/서비스/가드 계층 구조
- **DB**: PostgreSQL + TypeORM (트랜잭션, 낙관적 락, unique 제약 등 정합성 로직을 DB 레벨과 애플리케이션 레벨에 이중으로 설계)
- **캐시/상태**: Redis(ioredis) — JWT 블랙리스트, refresh 토큰 저장/회전, 로그인 실패 카운터, rate limit, nonce, 이메일 인증코드
- **파일 스토리지**: AWS S3 (프로필 이미지, 영상 세그먼트)
- **AI/ML**: Google Cloud Speech-to-Text(STT), Google Gemini API(LLM 대화·일기 생성), AWS Lambda(감정 분석)
- **실시간 통신**: Socket.io(WebSocket, `/video` 네임스페이스)
- **작업 큐**: Bull(Redis 기반) — FFmpeg 영상 병합/Lambda 분석을 비동기 job으로 분리
- **인증**: JWT(Access 1h / Refresh 7d), 2단계 해싱(SHA-256 → bcrypt)
- **인프라**: Docker 멀티스테이지 빌드, docker-compose(로컬/프로덕션 분리), GitHub Actions CI/CD

---

## 2. REST API 설계

| 모듈 | 주요 엔드포인트 | 특징 |
|---|---|---|
| Auth (`/auth`) | `POST /login`(로컬+소셜 통합), `POST /refresh`, `DELETE /logout` | `provider` 필드로 로컬/카카오/구글/애플 로그인을 한 엔드포인트에서 분기 |
| Users (`/users`) | `GET /`(본인만), `POST /local`·`/social`(프로필 이미지 업로드), `PATCH /`, `DELETE /`, `PATCH /restore` | `:id` 파라미터 없이 JWT 사용자로만 스코프 — 타인 조회/수정 원천 차단 |
| Diaries (`/diaries`) | `GET /`, `/user`, `/month`, `/date`, `POST /`, `PATCH /:id`, `DELETE /:id` | 컨트롤러 전체에 `AuthGuard`, 소유권 검증 |
| Emotion (`/emotion`) | CRUD | `ParseIntPipe`로 경로 파라미터 안전 바인딩 |

전역 `ValidationPipe({transform:true, whitelist:true, forbidNonWhitelisted:true})`로 DTO에 정의되지 않은 필드는 요청 자체를 거부하도록 강제했다.

### 인증 흐름 상세
- 비밀번호는 **SHA-256 후 bcrypt**로 2단계 해싱해 저장/비교
- 로그인 실패 시 `login-attempts:{email}` Redis 카운터로 5회 초과하면 15분 잠금, IP 기준 전역 rate limit도 별도 적용
- JWT payload에 `type: 'access'|'refresh'`를 넣어 두 토큰이 서로 바꿔 쓰이지 못하도록 설계, `AuthGuard`가 요청 시점에 타입까지 검증
- refresh 토큰 회전은 Redis에서 **조회+삭제를 원자적으로 수행**해 같은 refresh 토큰의 동시 재사용(레이스 컨디션)을 차단
- 로그아웃 시 access 토큰을 만료 시각까지 블랙리스트에 등록, refresh 토큰은 추적 셋에서 제거

---

## 3. 실시간 통신 & 영상 처리 파이프라인 (핵심 구현)

### 3.1 Socket.io 게이트웨이
`/video` 네임스페이스에서 JWT 검증(handshake 토큰)을 거쳐 연결하고, `start-video-stream`/`video-frame`/`audio-frame`/`stop-video-stream` 등 이벤트를 세션 소유권 검증과 함께 처리한다. 30초 heartbeat, 세션당 room 격리로 다른 사용자의 스트림에 영향이 가지 않도록 설계했다.

### 3.2 프레임 수집 → 세그먼트 병합 → 업로드 → 분석 파이프라인
1. 클라이언트가 보내는 프레임을 세션별 메모리 버퍼(Map)에 누적(힙 사용량 기반 동적 버퍼 크기 조절)
2. 일정 주기마다 프레임을 정렬해 Bull 큐에 `merge-video` job으로 등록
3. 큐 워커가 FFmpeg(`libx264, CRF23, superfast`)로 mp4 병합 → S3 업로드
4. 병합 완료 후 별도로 `analyze-segment` job을 등록해 Lambda 감정분석 API 호출

**설계 포인트 — CPU바운드/IO바운드 분리**: FFmpeg 병합(CPU바운드)과 Lambda 호출(IO바운드)을 하나의 job으로 묶어두면 동시 사용자가 늘 때 CPU 한계에 전체 파이프라인이 끌려가는 구조적 병목이 있었다. 이를 `merge-video`(concurrency 2, 서버 코어 수 기준)와 `analyze-segment`(concurrency 20, Lambda 동시실행 한도 기준)로 분리해 독립적으로 병렬화되도록 개선했다.

### 3.3 적응형 세그먼트 인터벌
최근 10개 세그먼트의 큐잉 지연시간 평균을 기준으로 업로드 주기를 1초~10초 사이에서 동적으로 조절(20% 이상 변화가 있을 때만 실제 반영해 진동 방지).

### 3.4 동시 세션 제한 & 대기열
동시 세션 상한(기본 50), 초과 시 대기열(FIFO)에 등록하고 세션 종료 시마다 대기열을 순서대로 승격시킨다. 대기열에서 승격된 세션의 성공/실패를 원래 클라이언트에게 이벤트로 재통지하는 로직을 추가했고(과거엔 통지가 한 번뿐이라 클라이언트가 결과를 영원히 모르는 문제가 있었음), S3 정리 실패가 대기열 처리 자체를 막던 버그도 예외 격리로 해결했다.

### 3.5 프레임 위변조·재전송 공격 방어
video/audio 프레임 모두 동일하게 SHA-256 해시로 무결성, HMAC-SHA256 서명(`timingSafeEqual`로 타이밍 공격 방지), timestamp(30초 허용오차)와 nonce(Redis `SET NX EX` 원자적 처리)로 재전송(replay) 공격을 차단한다.

### 3.6 실패 격리(Graceful Degradation)
Lambda 감정분석이 실패해도 영상 업로드 자체는 성공으로 처리해, 외부 API 장애가 사용자 데이터 유실로 이어지지 않도록 관심사를 분리했다.

---

## 4. LLM(Gemini) 연동

- **단발성 호출**(`callGemini`)과 **멀티턴 대화 호출**(`callGeminiWithHistory`)을 구분: 실시간 통화 중에는 최근 6개 메시지만 담아 호출해 토큰 비용/응답 지연을 일정하게 유지하고, 통화 종료 시 전체 히스토리를 모아 최종 일기를 한 번에 생성
- 세션 종료 시 대화 히스토리 Map을 정리해 메모리 누수를 방지
- 호출 전 Promise 체이닝 락으로 최소 호출 간격(10초)을 직렬화 적용, 실패 시 4xx(400/401/403)는 즉시 실패 처리하고 그 외엔 지수 백오프 재시도 — "재시도해도 같은 이유로 실패하는 에러"와 "일시적 에러"를 구분한 설계
- STT(Google Cloud Speech-to-Text)도 동일한 지수 백오프 재시도 유틸(`retryWithBackoff`)을 공유하도록 통합

---

## 5. 데이터베이스 설계 & 동시성 제어

- **낙관적 락**: User 프로필 동시 수정 충돌 방지를 위해 `version` 컬럼을 조건부 UPDATE(`WHERE version = ?`)로 직접 검증, `affected === 0`이면 409 반환
- **DB unique 제약으로 레이스 컨디션 방지**: "오늘 일기 존재 확인 → 없으면 생성"을 애플리케이션 로직만으로 하면 동시 요청 시 중복 생성이 가능해, `@Unique(['userId','date'])` DB 제약을 최종 방어선으로 두고 unique violation(Postgres 23505) 발생 시 자동으로 update 경로로 전환
- **트랜잭션 매니저**: QueryRunner 기반 `runInTransaction` 패턴으로 커밋/롤백/release를 각각 독립적인 try/catch로 감싸, 릴리즈 실패가 원본 에러를 가리지 않도록 처리
- **소프트 삭제/복구**: `deletedAt` + `deleteReason` 컬럼, 복구 시 이메일 인증코드 + 비밀번호 재검증

---

## 6. 인프라 & 배포

- **Dockerfile**: development/builder/production 3-스테이지 빌드. production은 `npm ci --omit=dev`로 재설치 후 builder의 산출물만 복사, non-root 유저 실행, 컨테이너 자체 HEALTHCHECK 내장
- **docker-compose**: 로컬 개발용(소스 볼륨 마운트, 핫리로드)과 `docker-compose.prod.yml`(사전 빌드된 이미지를 pull만 해서 실행, 재빌드 없음)로 분리
- **CI/CD(GitHub Actions)**: lint → 유닛 테스트+coverage(codecov) → (push 시) 프로덕션 이미지 빌드/푸시 → 배포. 아직 배포 대상 EC2가 준비되지 않은 단계라 deploy job은 저장소 Variable로 게이팅해 코드 수정 없이 나중에 켤 수 있도록 설계
- **환경변수 검증**: 필수 환경변수(DB, AWS, GCP, JWT, 암호화 키 등)를 앱 부팅 시점에 명시적으로 검사해 누락 시 즉시 크래시시키는 fail-fast 방식 채택

---

## 7. 보안 설계 요약

- JWT access/refresh 토큰 타입 분리 및 Redis 기반 회전/블랙리스트
- 로그인 실패 잠금(계정 단위) + rate limit(IP 단위) 이중 방어
- Diary IDOR 방지 — 소유권 검증 실패와 리소스 미존재를 **의도적으로 동일한 404**로 응답해 공격자의 ID 스캔을 통한 정보 노출 최소화
- 영상/음성 프레임 위변조·재전송 방지(해시·서명·nonce·timestamp)
- HMAC 서명 + AES-256-GCM 암호화 유틸(`crypto.service.ts`)
- 전역 예외 필터로 응답 스키마 일원화, TypeORM unique violation을 409로 정규화해 내부 에러 정보 노출 방지

---

## 8. 테스트 전략

두 계층을 의도적으로 분리해서 운용했다.

- **유닛 테스트(51개 spec 파일)**: 실제 NestJS `TestingModule` DI 컨테이너는 그대로 사용하되 Repository/외부 서비스(S3, Redis, Email 등)는 `useValue`로 mock 주입. "DI 그래프가 실제로 조립 가능한가"까지 검증하면서도 외부 인프라 없이 빠르게 실행
- **e2e 테스트**: 실제 Postgres/Redis 컨테이너에 붙여 `ValidationPipe` 실제 동작, unique 제약 위반 시 동작, IDOR 방지, JWT 타입 검증 등 유닛 테스트로는 원리적으로 잡을 수 없는 계층을 검증
- **부하 테스트(load-test/)**: k6로 REST API 부하(50 VU, p95 응답시간/에러율 기준), 자체 제작 Socket.io 부하 스크립트로 영상 세션을 100~15,000 규모까지 단계적으로 증가시키며 검증. 단일 프로세스의 클라이언트 자체 병목을 `child_process.fork`로 워커 프로세스(8개)에 분산시켜 해결
- CI에는 유닛 테스트만 연결(실제 DB/Redis 인프라가 필요한 e2e는 로컬/수동 실행)

---

## 9. 실제로 발견하고 해결한 문제들 (트러블슈팅 경험)

코드 리뷰, 타입 체크 강화, 실제 실행/배포, 부하 테스트 등 서로 다른 검증 방법을 통해 각각 다른 종류의 버그를 발견했다.

**코드 리뷰/타입 체크로 발견**
- 로컬 로그인이 100% 실패하던 버그 — `@OneToOne` 관계의 `relations` 옵션 누락으로 항상 undefined 판정
- Diary IDOR — 소유자 검증 없이 순차 증가 ID로 타인 일기 수정/삭제 가능했던 취약점
- JWT access/refresh 토큰이 같은 payload로 서로 바꿔 쓰일 수 있던 문제
- fail-open으로 설계한 catch 블록이 "정상적으로 판정된 차단 신호"까지 함께 삼켜, rate limit/토큰 블랙리스트가 사실상 한 번도 작동하지 않던 버그
- `@Query()`로 잘못 받고 있어 `:id` 경로 파라미터가 무시되던 컨트롤러(같은 패턴이 다른 파일에 남아있던 것도 grep으로 추가 발견)
- 전역 예외 필터가 두 개 동시 등록되어 응답 스키마가 요청마다 달라지던 문제 → 하나로 통합

**실제 실행/배포로만 드러난 버그**
- TypeORM이 `string | null` 유니언 타입을 리플렉션에서 `Object`로 인식해 DB 연결 자체가 실패 — 실제 Postgres에 스키마를 생성해보는 e2e에서만 발견
- 회원가입 API가 검증 데코레이터 없는 필드 하나 때문에 `whitelist+forbidNonWhitelisted` 조합으로 항상 400을 반환 — 실제 HTTP 요청을 보내는 e2e에서만 발견
- 프로덕션 Docker 이미지의 엔트리 경로 불일치(`dist/main.js` vs `dist/src/main.js`)로 컨테이너가 무조건 즉시 크래시하던 버그 — 실제 이미지를 빌드/기동해서 발견
- CI가 빌드한 이미지를 배포 시엔 쓰지 않고 매번 EC2에서 재빌드하던 파이프라인 불일치
- 기존 마이그레이션들이 순서대로 실행되면 존재하지 않는 테이블을 ALTER하려다 실패하는, 깨끗한 DB에서도 마이그레이션이 불가능한 상태 → `synchronize:true`로 실제 DDL을 캡처해 단일 베이스라인 마이그레이션으로 재작성

**부하 테스트로만 드러난 버그**
- Google Speech 클라이언트 내부에서 발생한 unhandled rejection이 Node 프로세스 전체를 즉시 종료시키던 크래시 → 전역 핸들러 추가로 로그만 남기고 서비스 지속되도록 수정
- 대기열 알림이 한 번만 전송되어 승격된 세션의 성공/실패를 클라이언트가 영원히 알 수 없던 문제, 그리고 S3 정리 실패가 이후 대기열 처리 자체를 막던 연쇄 버그
- 회원가입 트랜잭션 커밋 후 이메일 발송 실패가 API 500으로 이어져, DB엔 계정이 있는데 클라이언트는 실패로 인식해 재시도가 막히는 복구 불가능 상태
- Lambda 호출에 keep-alive가 꺼진 기본 axios를 쓰고 있어, 동시 세션이 많아지면 서버 자신의 outbound 연결이 임시 포트를 소진할 수 있던 구조적 리스크 — 로컬 대규모 부하 테스트(1만+ 동시 연결) 중 클라이언트 측 포트 고갈 현상을 조사하다가 서버 코드에도 동일한 패턴이 있음을 발견해 `keepAlive` 옵션이 있는 HTTP 에이전트로 교체

---

## 10. 설계 트레이드오프 판단 (왜 그렇게 했는가)

- **JWT는 무상태가 장점인데 왜 Redis로 상태를 추가했나**: 로그아웃 즉시 무효화는 순수 JWT 검증만으로는 불가능하다. Access 토큰은 짧게(1h) 유지해 stateless 이점을 살리고, 즉시 무효화가 필요한 refresh 토큰만 Redis로 관리하는 절충안을 택했다.
- **동시성 문제를 애플리케이션 로직이 아니라 DB 제약으로 막은 이유**: "조회 후 없으면 생성" 로직은 조회-삽입 사이 원자성이 없어 동시 요청에서 레이스 컨디션이 발생한다. DB unique 제약을 최종 방어선으로 두는 편이 근본적으로 더 신뢰할 수 있다고 판단했다.
- **Fail-open vs fail-closed**: Redis 장애 시 인증 관련 체크를 fail-closed로 하면 Redis 하나 때문에 로그인 자체가 전면 중단된다. 가용성을 우선해 fail-open을 택했지만, 구현 디테일(예외 삼킴)에서 보안 기능이 무력화될 수 있다는 것을 실제로 겪었고 이후 검증 로직을 분리했다.

---

## 11. 정량적 비교 — 하드닝 전/후 실측

하드닝 작업(README 21~34장에 기록된 세션들)은 2026-07-09~11 사이 커밋(`11e776f`~`017c46b`)에 몰려 있고, 바로 직전 커밋(`82d7f77`)이 작업 시작 직전 상태다. `git worktree`로 `82d7f77` 시점을 격리된 디렉토리에 체크아웃해 **지금 이 순간 직접 재실행**해서 얻은 실측치와, 현재(HEAD) 상태를 같은 방식으로 재실행한 실측치를 비교했다. 203개 파일, +20,780/-7,198줄이 이 구간에서 바뀌었다.

| 항목 | 하드닝 전 (`82d7f77`, 실측) | 하드닝 후 (HEAD, 실측) | 비고 |
|---|---|---|---|
| 유닛 테스트 | **1개 스위트, 0개 통과** — TypeScript 컴파일 자체가 실패해 테스트가 실행되지 않는 상태 (`createUser.test.ts`가 서비스 시그니처 변경을 못 따라가 `TS2554` 에러) | **52개 스위트, 603개 전부 통과** | 방금 두 시점 모두 직접 `npx jest --coverage` 실행해서 확인 |
| 커버리지(statements/branch/functions/lines) | 0% / 0% / 0% / 0% (테스트가 아예 안 돌아감) | **94.58% / 83.13% / 94.41% / 95.18%** | 동일 |
| 프로덕션 빌드 산출물 | `tsconfig.build.json`에 `rootDir` 미지정 → `nest build` 결과가 `dist/src/main.js`에 생성됨 | `rootDir: "./src"` 지정 → `dist/main.js`에 정상 생성 | 방금 두 시점 모두 직접 `npm run build` 실행해서 확인 |
| `npm run start:prod` 실행 결과 | `node dist/main` 실행 시 `Cannot find module '.../dist/main.js'`로 **즉시 크래시 재현** | 정상 기동 | 방금 두 시점 모두 직접 `node dist/main.js` 실행해서 확인 |
| 프로덕션 의존성 취약점(`npm audit --production`) | **64건**(critical 3 / high 16 / moderate 40 / low 5) | **10건**(high 1 / moderate 9) | 하드닝 세션 중엔 0건까지 낮췄으나, 이후(2026-07-11~07-14 사이) `@nestjs/core`·`lodash`·`js-yaml` 계열의 **새 CVE가 그 사이 공개**되어 다시 늘어난 상태 — "한 번 고치면 끝"이 아니라 지속적으로 재확인해야 하는 항목이라는 것을 보여주는 사례로 같이 기록 |

**직접 재실행하지 않고 과거 세션·커밋 로그에 기록된 값을 그대로 인용한 항목** (재현하려면 실제 인프라/외부 API 키가 필요해 이번엔 재실행하지 않음):

| 항목 | 전 | 후 | 출처 |
|---|---|---|---|
| 영상 소켓 부하테스트 성공률(5,000 동시 세션) | 68%(단일 프로세스 클라이언트 기준 추정) | **85.1%**(부하 생성 자체를 워커 8개로 분산 후) | README 34.12 — 실제 로컬 부하테스트로 측정된 값 |
| LLM 응답 스트리밍 지연 | 약 10초(전체 응답을 기다린 후 반환) | **약 2.5초**(청크 단위 스트리밍 적용) | 커밋 `bb4ee4d`(2025-11-05) 커밋 메시지에 기록된 실측치 |

### 영상 파이프라인 분리 효과 — 실측 + 근거 기반 추정 시뮬레이션

실제 AWS 인프라(EC2/S3/Lambda)가 프로젝트 종료 후 이미 삭제되어, "분리 전 vs 분리 후" 파이프라인을 실제 Lambda/S3로 재현할 수는 없었다. 대신 두 단계로 나눠 신뢰도를 최대한 확보했다.

1. **FFmpeg 병합 구간은 실측했다.** production과 동일한 이미지(`node:20-alpine` + `apk add ffmpeg`)에서 실제 코드의 병합 커맨드(`video-processing.processor.ts:100-113`, 640x480/10fps/5초=50프레임)를 Docker로 5회 반복 실행한 결과 **평균 0.1초**밖에 걸리지 않았다 — 처음에 "CPU바운드라 오래 걸릴 것"이라고 가정했던 2.5~3초는 완전히 틀린 추정이었고, superfast 프리셋+저해상도 조합에서는 인코딩 자체가 병목이 아니라는 걸 실측으로 확인했다.
2. **S3 업로드/다운로드와 Lambda 추론 비용은 실제 코드 기반 추정치다.** `public/lambda_soulmate/video_processor.py`(실제 코드: `FRAME_INTERVAL_SEC=1`이라 5초 세그먼트당 5프레임만 샘플링)와 `emotion_inference.py`(SCRFD 640x640 얼굴탐지 → ResEmoteNet 64x64 CNN 분류, 둘 다 CPU 추론)를 근거로, 공개적으로 알려진 SCRFD류 경량 얼굴탐지 CPU 추론 벤치마크(~100~200ms/frame)와 64x64급 CNN 분류기 추론(~한 자릿수 ms)을 대입해 역산했다. 이 값은 실측이 아니라 "실제 코드 구조 + 공개 벤치마크" 기반 추정임을 명시한다.

이 값들을 넣어 `test/load-test/pipeline-concurrency-benchmark.mjs`(이산 이벤트 시뮬레이션, concurrency 2/20·세그먼트 주기 5000ms은 실제 코드 기본값 그대로)를 돌린 결과:

| 부하 수준 | 시나리오 | 평균 처리 지연 | 평균 "저장 후 나가기까지" 대기 | 전체 드레인 시간 |
|---|---|---|---|---|
| 동시 2세션 | 분리 전 (concurrency=1) | 10.2초 | 5.8초 | 40.2초 |
| 동시 2세션 | 분리 후 (merge=2, analyze=20) | 6.0초 | **1.5초** | 31.5초 |
| 동시 20세션 | 분리 전 (concurrency=1) | 92.5초 (사실상 무한 누적) | 84.1초 | 196.8초 |
| 동시 20세션 | 분리 후 (merge=2, analyze=20) | 20.8초 | **9.4초** | 48.2초 |

핵심 통찰: 분리 전 구조는 병합(FFmpeg는 실제로 빠르지만) 뒤에 Lambda 호출까지 **한 job 안에서 순차 처리**하고 Bull 기본 concurrency(1)라 세션 수가 조금만 늘어도 대기열이 무한정 쌓인다(20세션에서 평균지연 92초, 사실상 서비스 불가 수준). 분리 후에는 CPU 비용이 실제로는 낮은 merge 단계에 concurrency 2만 줘도 20세션 부하에서 병목이 해소되고("저장 후 나가기까지" 대기가 84초 → 9.4초로 약 9배 개선), analyze 단계는 concurrency 20 덕분에 사실상 병목에서 완전히 빠진다.

---

## 12. 프론트엔드 연동 검증 및 통신 최적화 (2026-07-14)

백엔드 하드닝이 끝난 뒤, 실제 프론트엔드(`soulmate_frontend`)가 바뀐 API/소켓 계약을 제대로 따라오고 있는지 별도 세션에서 점검했다. 코드 대조뿐 아니라 `docker-compose`로 Postgres/Redis/API 서버를 실제로 띄워 회원가입→이메일 인증→로그인→일기 생성→캘린더 조회까지 실제 요청/응답으로 재현했다(AWS S3·Lambda·Google STT·Gemini는 실 자격증명이 없어 재현 대상에서 제외, 대신 소스코드 대조 + 소켓 프로토콜 직접 호출로 검증).

### 12.1 실제 연동 테스트로만 드러난 프론트-백엔드 계약 불일치

- **영상 소켓 handshake 인증 누락**: `video.gateway.ts`의 `handleConnection`이 `client.handshake.auth.token`을 요구하는데, 프론트가 토큰 없이 `io()`를 호출하고 있어 모든 영상 세션이 연결 즉시 거부되고 있었다(`connection-error`).
- **`VideoFrameDto.frameData`가 문자열만 허용**하는데 프론트는 `ArrayBuffer`를 보내고 있어 영상 프레임이 매번 검증 실패로 버려지고 있었다 — 실제로 소켓 프로토콜을 직접 호출해보기 전까지는 "프레임을 보내고는 있으니 동작하는 줄" 알 수 있는 방법이 없었다.
- **회원가입 순서 문제**: `UsersService.createUser`는 계정을 `isVerified: false`로 먼저 만들고, `POST /users/email`의 `UPDATE users SET isVerified = true WHERE email = ?`는 그 User 행이 이미 존재해야만 효과가 있다. 프론트가 "이메일 인증 → 그 다음 가입" 순서로 되어 있으면 인증 시점에 UPDATE 대상 행이 없어 조용히 no-op으로 지나가고, 가입은 되지만 로그인은 영원히 `이메일 인증이 필요합니다`(401)로 막힌다. 실제로 Redis에서 인증 코드를 직접 꺼내 이 시나리오를 끝까지 재현해서 확인했다.
- 이상 세 가지는 모두 백엔드 로직 자체는 의도대로 동작했고, 프론트가 그 계약을 따라오지 못해 생긴 문제라 프론트 쪽에서 수정했다.

### 12.2 영상/음성 프레임 바이너리 전송 (base64 → Buffer)

`VideoFrameDto.frameData`/`AudioFrameDto.audioData`를 점검하는 과정에서, `VideoService.processVideoFrame`은 이미 `typeof frameData === 'string'`(base64)과 `Buffer.isBuffer(frameData)`(바이너리) 두 입력을 모두 처리하도록 짜여 있었는데, `processAudioFrame`은 `Buffer.from(audioData, 'base64')`로 문자열만 가정하고 있었고, 무엇보다 두 DTO 모두 `@IsString()`으로 막혀 있어 서비스가 준비해둔 바이너리 경로 자체가 도달 불가능한 죽은 코드였다.

- `video.dto.ts`: `frameData`/`audioData`를 문자열 또는 `Buffer`를 모두 허용하는 커스텀 class-validator 데코레이터(`IsStringOrBuffer`)로 변경
- `video.service.ts`: `processAudioFrame`에 `processVideoFrame`과 동일한 문자열/Buffer 분기 추가
- 프론트(`RecordingPage.jsx`): `canvas.toDataURL()`/`FileReader.readAsDataURL()`로 base64 문자열을 만들던 것을 `Blob.arrayBuffer()`로 바로 바이너리를 전송하도록 변경, Socket.IO가 바이너리 첨부를 그대로 전달

base64는 원본 대비 4/3배(약 33%) 커지는 것이 인코딩 방식 자체의 수학적 특성이다(실측한 것은 아니고 인코딩 정의상 항상 성립). 이 채널은 세션당 150ms(영상)·5초(음성) 주기로 세션이 살아있는 내내 계속 나가는, 이 서비스에서 가장 트래픽이 큰 통신 경로라 절감 효과가 크다.

검증은 세 단계로 했다: ① 변경 후 유닛테스트 603개/타입체크 재실행(전부 통과), ② `socket.io-client`로 실제 로그인 토큰을 받아 바이너리 프레임을 직접 백엔드로 전송해 `video-frame-error`/`audio-frame-error`가 발생하지 않고 세션 시작→상태조회→종료가 정상 처리되는지 확인, ③ 실제 브라우저(가짜 카메라 장치)로 로그인부터 영상 세션 시작까지 전체 플로우를 재현해 화면으로 확인.

### 12.3 소켓 연결 방식

프론트가 `transports: ['websocket', 'polling']`로 연결해 매번 폴링으로 먼저 붙었다가 웹소켓으로 승격하는 핸드셰이크를 거치고 있었다. 대상 브라우저가 전부 웹소켓을 지원하므로 `['websocket']`만 남겨 초기 연결 왕복을 줄였다(백엔드 `VideoGateway`는 전송 방식을 강제하지 않으므로 서버 쪽 변경은 없음).

---

## 13. 요약

실시간 소켓 통신, 비동기 큐 기반 미디어 처리, 외부 AI API 연동, JWT/Redis 기반 인증, PostgreSQL 동시성 제어까지 백엔드 전 영역을 설계·구현했고, 코드 리뷰·타입 체크·e2e 테스트·실제 배포·부하 테스트라는 서로 다른 검증 수단을 통해 각 수단이 아니면 발견할 수 없는 종류의 버그(로직 오류, 인프라 설정 불일치, 동시성/레이스 컨디션, 트래픽 규모에서만 드러나는 리소스 고갈)를 각각 찾아 해결했다. 테스트 실행 자체가 불가능하던 상태에서 603개 테스트·95% 커버리지로, 배포 시 즉시 크래시하던 상태에서 정상 기동으로, 취약점 64건에서 10건으로 — 위 수치들은 모두 이번에 직접 재실행해 확인한 결과다.

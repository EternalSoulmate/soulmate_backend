# 백엔드 코드 스타일 가이드라인

## 디자인 패턴 적용

### 1. Template Method Pattern
- **BaseService**: 모든 서비스의 기본 클래스로 공통 로직 제공
- 공통 메서드: `findById`, `findAll`, `create`, `update`, `delete`
- 로깅 헬퍼 메서드: `logInfo`, `logError`, `logWarn`, `logDebug`

### 2. Strategy Pattern
- **인증 서비스**: 각 소셜 로그인 제공자별 전략 구현
- `AuthKakaoService`, `AuthGoogleService`, `AuthAppleService`

### 3. Repository Pattern
- 데이터 접근 로직 분리
- 각 엔티티별 Repository 클래스

## 코드 스타일 규칙

### 1. 서비스 클래스 구조
```typescript
@Injectable()
export class ExampleService extends BaseService<Entity> {
  constructor(private readonly repository: ExampleRepository) {
    super(ExampleService.name);
  }

  // 기본 CRUD 메서드 구현
  async findById(id: string): Promise<Entity | null> {
    return await this.repository.findById(id);
  }

  // 비즈니스 로직 메서드
  async customMethod(): Promise<Result> {
    this.logDebug('Starting custom operation');
    // 로직 구현
    this.logDebug('Operation completed');
  }
}
```

### 2. 에러 핸들링
- **BaseException** 사용: 모든 커스텀 예외의 기본 클래스
- **표준 예외 클래스**:
  - `ResourceNotFoundException`: 리소스 미발견
  - `ResourceConflictException`: 리소스 충돌
  - `ValidationException`: 검증 실패
  - `UnauthorizedAccessException`: 인증 실패

### 3. 로깅 패턴
- 모든 메서드 시작/종료 시 로깅
- 에러 발생 시 상세 로깅
- 로그 레벨 적절히 사용:
  - `logDebug`: 디버깅 정보
  - `logInfo`: 일반 정보
  - `logWarn`: 경고
  - `logError`: 에러

### 4. 데코레이터 사용
- **@LogMethod()**: 메서드 자동 로깅 (선택적 사용)
- 메서드 호출 시간, 인자, 결과 자동 로깅

## 파일 구조

```
src/
├── common/
│   ├── base/              # 기본 클래스
│   │   └── base.service.ts
│   ├── interfaces/        # 인터페이스
│   │   └── base-service.interface.ts
│   ├── exceptions/        # 예외 클래스
│   │   └── base.exception.ts
│   └── decorators/        # 데코레이터
│       └── log.decorator.ts
├── auth/                  # 인증 모듈
├── users/                 # 사용자 모듈
├── diaries/               # 일기 모듈
└── socket/                # 소켓 모듈
```

## 명명 규칙

### 클래스
- 서비스: `XxxService`
- 컨트롤러: `XxxController`
- 리포지토리: `XxxRepository`
- DTO: `XxxDto` 또는 `XxxReqDto`, `XxxResDto`

### 메서드
- 조회: `findXxx`, `getXxx`
- 생성: `createXxx`
- 업데이트: `updateXxx`
- 삭제: `deleteXxx`, `softDeleteXxx`

### 변수
- 카멜케이스 사용
- 의미 있는 이름 사용
- 불린: `isXxx`, `hasXxx`, `shouldXxx`

## 주석 규칙

### JSDoc 사용
```typescript
/**
 * 사용자 생성
 * @param userDto 사용자 정보
 * @param userImage 프로필 이미지 (선택)
 * @returns 생성된 사용자 정보
 */
async createUser(userDto: CreateUserReqDto, userImage?: Express.Multer.File): Promise<CreateUserResDto>
```

### 복잡한 로직 설명
- 비즈니스 로직이 복잡한 경우 주석 추가
- TODO, FIXME, HACK 등 표준 태그 사용

## 타입 안전성

### 1. DTO 사용
- 모든 API 입력/출력은 DTO 사용
- class-validator로 검증

### 2. 엔티티 분리
- 데이터베이스 엔티티와 DTO 분리
- 필요한 필드만 노출

### 3. 제네릭 타입 활용
- BaseService<T>로 타입 안전성 확보
- 인터페이스로 계약 정의

## 비동기 처리

### 1. async/await 사용
- 모든 비동기 작업은 async/await 사용
- 에러 처리는 try-catch로

### 2. 트랜잭션 관리
- 여러 DB 작업은 트랜잭션으로 묶기
- TransactionManager 사용

## 보안

### 1. 인증/인가
- AuthGuard 사용
- 민감 정보는 노출 금지

### 2. 데이터 검증
- class-validator 사용
- 입력 데이터 검증

### 3. 에러 메시지
- 사용자에게 친절한 메시지
- 개발자에게 상세한 로그

## 테스트

### 1. 단위 테스트
- 서비스 로직 테스트
- 모킹 사용

### 2. 통합 테스트
- API 엔드포인트 테스트
- 데이터베이스 연동 테스트

## 성능 최적화

### 1. 쿼리 최적화
- 필요한 필드만 선택
- 인덱스 활용

### 2. 캐싱
- 자주 조회하는 데이터 캐싱
- Redis 활용

### 3. 배치 처리
- 대량 데이터는 배치 처리
- Bull Queue 사용

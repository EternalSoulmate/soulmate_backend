# test/ 디렉터리 구성

이 디렉터리는 성격이 다른 두 종류의 테스트를 담고 있다. 서로 실행 방법과 목적이 다르므로 분리해뒀다.

## `e2e/` — E2E 테스트

- 파일명 규칙: `*.e2e-spec.ts` (`jest-e2e.json`의 `testRegex`가 이 패턴만 찾는다)
- 실행: `npm run test:e2e`
- 실제 Postgres/Redis에 붙어서 회원가입 → 로그인 → 일기 CRUD 등 실제 API 흐름을 검증한다.
- 진짜 외부 제3자 서비스(이메일 발송 등)만 mock으로 대체하고, 나머지(DB, Redis, HTTP 요청, 비즈니스 로직)는
  전부 실제로 돌린다. 사전 조건은 각 스펙 파일 상단 주석 참고.

## `load-test/` — 과부하(부하) 테스트

- k6/Node 스크립트로 구성되어 있으며 Jest 테스트가 아니다 (jest testRegex에 안 걸림).
- 목적: 동시 요청/동시 세션 상황에서 응답시간, 실패율, 메모리 사용량 등 "얼마나 버티는가"를 측정한다.
  버그 유무를 boolean으로 판정하는 e2e와 달리, 성능 특성을 관찰하는 용도.
- `seed-users.mjs`: 실제 `/users/local` 회원가입 + `/auth/login` API를 통해 부하 테스트용 사용자를 만들고
  (이메일 인증만 DB에서 직접 완료 처리), 발급받은 accessToken을 `users.json`에 저장한다. `users.json`은
  재생성 가능한 산출물이라 git에는 안 올라간다(`.gitignore` 참고).
- `rest-api.k6.js`: `k6 run rest-api.k6.js`로 실행. `users.json`에 저장된 토큰으로 인증된 요청을 반복한다.
- 외부 API(Gemini/S3/Lambda/Google STT)를 실제로 호출하는 구간(영상 세그먼트 업로드, 음성 인식, 감정 분석,
  최종 일기 생성)은 로컬 부하 테스트 범위에서 제외한다 — 실제 키가 준비되면 별도로 검증해야 한다.

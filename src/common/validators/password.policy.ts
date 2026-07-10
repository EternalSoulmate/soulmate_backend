/**
 * 비밀번호 정책의 단일 출처(single source of truth).
 * DTO의 @Matches 데코레이터와 서비스 레이어의 수동 검증(예: 소셜/시딩 등
 * class-validator 파이프를 거치지 않는 호출 경로)이 서로 다른 기준을 쓰면서
 * 같은 비밀번호가 한쪽은 통과, 다른 쪽은 거부되는 모순이 있었다 — 이 상수/함수를
 * 양쪽에서 공유해서 정책을 하나로 통일한다.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 15;

// 영문 최소 1자 + 숫자 최소 1자 + 특수문자 최소 1자를 요구한다.
export const PASSWORD_REGEX =
  /^(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*()_+[\]{};':"\\|,.<>/?]).*$/;

export const PASSWORD_POLICY_MESSAGE = '비밀번호는 영문, 숫자, 특수문자를 포함해야 합니다.';

export function isValidPassword(password: string): boolean {
  return (
    password.length >= PASSWORD_MIN_LENGTH &&
    password.length <= PASSWORD_MAX_LENGTH &&
    PASSWORD_REGEX.test(password)
  );
}

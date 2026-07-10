// USER/PASS 필수 검증은 아래 default export 팩토리에서 직접 process.env를
// 체크한다(class-validator의 validate()를 거치는 경로가 아니므로, 예전에
// 이 클래스에 붙어있던 @IsString/@IsNotEmpty 데코레이터는 실제로는 아무것도
// 검증하지 않는 장식이었다 — 혼동을 피하기 위해 순수 타입으로 정리).
export interface EmailConfig {
  USER: string;
  PASS: string;
  FROM?: string;
  SERVICE?: string;
}

export default (): { EMAIL: EmailConfig } => {
  const USER = process.env.EMAIL_USER;
  const PASS = process.env.EMAIL_PASSWORD;

  if (!USER || !PASS) {
    throw new Error(
      'Missing required environment variables: EMAIL_USER, EMAIL_PASSWORD',
    );
  }

  const env: EmailConfig = {
    USER,
    PASS,
    FROM: USER,
    SERVICE: process.env.EMAIL_SERVICE || 'gmail',
  };

  return {
    EMAIL: env,
  };
};

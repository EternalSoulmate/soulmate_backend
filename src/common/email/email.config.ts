import { IsString, IsNotEmpty } from "class-validator";
// import ValidateConfig from './validator.config'; // 유효성 검사기는 지금은 생략

export class EmailConfig {
  @IsString()
  @IsNotEmpty()
  USER: string;

  @IsString()
  @IsNotEmpty()
  PASS: string;

  @IsString()
  @IsNotEmpty()
  FROM?: string; // 보내는 사람 이메일 (선택적)
}

export default (): { EMAIL: EmailConfig } => {
  const env = {
    USER: process.env.EMAIL_USER,
    PASS: process.env.EMAIL_PASSWORD,
    FROM: process.env.EMAIL_USER, // FROM 없으면 USER 사용
  };

  // TODO: ValidateConfig(env, EmailConfig); // 나중에 유효성 검사 추가

  // 타입 단언을 사용하여 반환 (유효성 검사 생략 시)
  return {
    EMAIL: env,
  };
};

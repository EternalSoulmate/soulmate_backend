import { IsString, IsNotEmpty } from "class-validator";

export class EmailConfig {
  @IsString()
  @IsNotEmpty()
  USER: string;

  @IsString()
  @IsNotEmpty()
  PASS: string;

  @IsString()
  FROM?: string;
}

export default (): { EMAIL: EmailConfig } => {
  const env = {
    USER: process.env.EMAIL_USER,
    PASS: process.env.EMAIL_PASSWORD,
    FROM: process.env.EMAIL_USER,
  };

  return {
    EMAIL: env,
  };
};

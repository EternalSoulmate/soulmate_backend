import { IsString, IsNotEmpty } from 'class-validator';

export class EmailConfig {
  @IsString()
  @IsNotEmpty()
    USER!: string;

  @IsString()
  @IsNotEmpty()
    PASS!: string;

  @IsString()
    FROM?: string;

  @IsString()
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

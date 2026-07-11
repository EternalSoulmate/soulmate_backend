import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, ValidateIf } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { TokenProvider } from './common.dto';

export class LoginDto {
  @ApiProperty({
    description: '소셜 로그인 제공자',
    example: 'kakao',
    enum: ['kakao', 'google', 'apple', 'email'],
  })
  @IsNotEmpty()
  @IsString()
  @IsIn(['kakao', 'google', 'apple', 'email'])
    provider!: TokenProvider;

  @ApiProperty({
    description: '소셜 로그인 인증 코드 (소셜 로그인인 경우)',
    example: 'authorization_code_here',
    required: false,
  })
  @IsOptional()
  @IsString()
    code?: string;

  @ApiProperty({
    description: '이메일 (이메일 로그인인 경우)',
    example: 'test@test.com',
    required: false,
  })
  @IsOptional()
  @IsEmail()
    email?: string;

  @ApiProperty({
    description: '비밀번호 (이메일 로그인인 경우 필수)',
    example: 'password123',
    required: false,
  })
  // provider가 email일 때 password를 생략하면 서비스 레이어의 검증 블록을
  // 통째로 건너뛰어 인증 없이 로그인되는 우회가 있었다 — DTO 단계에서도
  // email 로그인이면 password를 필수로 강제해 방어선을 하나 더 둔다.
  @ValidateIf((o: LoginDto) => o.provider === 'email')
  @IsNotEmpty()
  @IsString()
    password?: string;
}

export class TokenInfo {
  @ApiProperty({
    description: 'JWT 액세스 토큰',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsNotEmpty()
  @IsString()
    accessToken!: string;
  
  @ApiProperty({
    description: 'JWT 리프레시 토큰',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsNotEmpty()
  @IsString()
    refreshToken!: string;

  @ApiProperty({
    description: '프로바이더 타입',
    example: 'kakao',
  })
  @IsNotEmpty()
  @IsString()
    tokenProvider!: TokenProvider;
} 
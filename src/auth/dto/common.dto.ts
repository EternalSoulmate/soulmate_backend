import { IsEmail, IsIn, IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export type SocialType = 'kakao' | 'google' | 'apple';

export const AUTH_ROUTES = {
  BASE: 'auth',
  LOGIN: 'login',
  REFRESH: 'refresh'
};

export class TokenPayloadDto {
  @ApiProperty({
    description: '사용자 ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsNotEmpty()
  @IsString()
  sub: string;

  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
  })
  @IsNotEmpty()
  @IsString()
  username: string;
}

export class AuthUserDto {
  @ApiProperty({
    description: '사용자 ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsNotEmpty()
  @IsString()
  id: string;

  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
  })
  @IsNotEmpty()
  @IsString()
  username: string;

  @ApiProperty({
    description: '이메일 주소',
    example: 'user@example.com',
  })
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @ApiProperty({
    description: '소셜 로그인 제공자',
    example: 'kakao',
    enum: ['kakao', 'google', 'apple'],
  })
  @IsNotEmpty()
  @IsIn(['kakao', 'google', 'apple'])
  provider: SocialType;

  @ApiProperty({
    description: '소셜 로그인 제공자의 사용자 ID',
    example: '12345678',
  })
  @IsNotEmpty()
  @IsString()
  providerId: string;
}

// Swagger 문서화용 사용자 정보 응답 DTO
export class UserInfoResponseDto {
  @ApiProperty({
    description: '사용자 ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  id: string;

  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
  })
  username: string;

  @ApiProperty({
    description: '이메일 주소',
    example: 'user@example.com',
  })
  email: string;
}

// 에러 응답 DTO
export class ErrorResponseDto {
  @ApiProperty({
    description: 'HTTP 상태 코드',
    example: 401
  })
  code: number;

  @ApiProperty({
    description: '에러 발생 시간',
    example: '2023-09-01T12:00:00.000Z'
  })
  timestamp: string;

  @ApiProperty({
    description: '요청 경로',
    example: '/auth/login'
  })
  path: string;

  @ApiProperty({
    description: '요청 메서드',
    example: 'POST'
  })
  method: string;

  @ApiProperty({
    description: '에러 메시지',
    example: '유효하지 않은 토큰입니다.'
  })
  message: string;

  @ApiProperty({
    description: '에러 유형',
    example: 'InvalidTokenException'
  })
  error: string;
}

export class SocialProfileDto {
  @ApiProperty({
    description: '소셜 로그인 제공자의 사용자 ID',
    example: '12345678',
  })
  @IsNotEmpty()
  @IsString()
  id: string;

  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
  })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({
    description: '이메일 주소',
    example: 'user@example.com',
  })
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @ApiProperty({
    description: '프로필 사진 URL',
    example: 'https://example.com/profile.jpg',
  })
  @IsNotEmpty()
  @IsString()
  picture: string;
} 
import { IsIn, IsNotEmpty, IsString } from 'class-validator';
import { SocialType } from '../dto/common.dto';
import { ApiProperty } from '@nestjs/swagger';

export class SocialLoginDto {
  @ApiProperty({
    description: '소셜 서비스의 액세스 토큰',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsNotEmpty()
  @IsString()
  accessToken: string;

  @ApiProperty({
    description: '소셜 로그인 제공자',
    example: 'kakao',
    enum: ['kakao', 'google', 'apple'],
  })
  @IsNotEmpty()
  @IsString()
  @IsIn(['kakao', 'google', 'apple'])
  provider: SocialType;
}

export class TokenResponseDto {
  @ApiProperty({
    description: 'JWT 액세스 토큰',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsNotEmpty()
  @IsString()
  accessToken: string;
  
  @ApiProperty({
    description: 'JWT 리프레시 토큰',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  @IsNotEmpty()
  @IsString()
  refreshToken: string;
} 
import { applyDecorators, Type } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags, ApiUnauthorizedResponse, ApiBearerAuth, ApiParam, ApiQuery } from '@nestjs/swagger';
import { LoginDto, TokenInfo } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh.dto';
import { ErrorResponseDto } from '../dto/common.dto';

const apiResponses = {
  success: (type: Type<unknown>, description = '성공') => 
    ApiResponse({ status: 200, description, type }),
  unauthorized: (description = '인증 실패') => 
    ApiUnauthorizedResponse({ description, type: ErrorResponseDto }),
};

export const authSwagger = {
  controller: () => ApiTags('Auth'),

  protected: () => applyDecorators(
    ApiBearerAuth('access-token'),
    apiResponses.unauthorized(),
  ),

  login: () => applyDecorators(
    ApiOperation({ 
      summary: '소셜 로그인 API', 
      description: '소셜 로그인을 통해 인증합니다.', 
    }),
    ApiBody({ type: LoginDto }),
    apiResponses.success(TokenInfo, '로그인 성공'),
    apiResponses.unauthorized(),
  ),

  socialCallback: () => applyDecorators(
    ApiOperation({ 
      summary: '소셜 로그인 콜백 API', 
      description: '소셜 로그인 인증 후 콜백 처리를 위한 API입니다. 소셜 로그인 인증 코드를 반환합니다.', 
    }),
    ApiParam({
      name: 'provider',
      description: '소셜 로그인 제공자',
      type: String,
      enum: ['kakao', 'google', 'apple'],
      example: 'kakao',
    }),
    ApiQuery({
      name: 'code',
      description: '소셜 로그인 인증 코드',
      type: String,
      required: true,
    }),
    apiResponses.success(Object, '소셜 로그인 인증 코드 반환 성공'),
  ),

  refresh: () => applyDecorators(
    ApiOperation({ 
      summary: '토큰 갱신 API', 
      description: '리프레시 토큰을 사용하여 액세스 토큰을 갱신합니다.', 
    }),
    ApiBody({ type: RefreshTokenDto }),
    apiResponses.success(TokenInfo, '토큰 갱신 성공'),
    apiResponses.unauthorized('유효하지 않은 토큰'),
  ),

  logout: () => applyDecorators(
    ApiOperation({
      summary: '로그아웃 API',
      description: '현재 디바이스에서 로그아웃합니다.',
    }),
    ApiBody({ type: RefreshTokenDto }),
    authSwagger.protected(),
    apiResponses.success(Object, '로그아웃 성공'),
  ),

  checkEmail: () => applyDecorators(
    ApiOperation({
      summary: '이메일 사용 가능 여부 확인 API',
      description: '회원가입 시 이메일 중복 확인을 수행합니다.',
    }),
    ApiParam({
      name: 'email',
      description: '확인할 이메일 주소',
      type: String,
      example: 'user@example.com',
    }),
    apiResponses.success(Object, '이메일 사용 가능 여부 확인 성공'),
  ),
};

import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags, ApiUnauthorizedResponse, ApiBearerAuth, ApiParam, ApiQuery } from '@nestjs/swagger';
import { LoginDto, TokenInfo } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh.dto';
import { ErrorResponseDto } from '../dto/common.dto';

// 공통 응답 타입 정의
const apiResponses = {
  success: (type: any, description = '성공') => 
    ApiResponse({ status: 200, description, type }),
  unauthorized: (description = '인증 실패') => 
    ApiUnauthorizedResponse({ description, type: ErrorResponseDto })
};

// 인증 API Swagger 데코레이터 객체
export const authSwagger = {
  /**
   * API 컨트롤러에 인증 관련 태그를 적용합니다.
   */
  controller: () => ApiTags('Auth'),

  /**
   * API 엔드포인트에 Bearer 토큰 인증을 적용합니다.
   */
  protected: () => applyDecorators(
    ApiBearerAuth('access-token'),
    apiResponses.unauthorized()
  ),

  /**
   * 소셜 로그인 API에 대한 Swagger 문서를 설정합니다.
   */
  login: () => applyDecorators(
    ApiOperation({ 
      summary: '소셜 로그인 API', 
      description: '소셜 로그인을 통해 인증합니다.' 
    }),
    ApiBody({ type: LoginDto }),
    apiResponses.success(TokenInfo, '로그인 성공'),
    apiResponses.unauthorized()
  ),

  /**
   * 소셜 로그인 콜백 API에 대한 Swagger 문서를 설정합니다.
   */
  socialCallback: () => applyDecorators(
    ApiOperation({ 
      summary: '소셜 로그인 콜백 API', 
      description: '소셜 로그인 인증 후 콜백 처리를 위한 API입니다. 소셜 로그인 인증 코드를 반환합니다.' 
    }),
    ApiParam({
      name: 'provider',
      description: '소셜 로그인 제공자',
      type: String,
      enum: ['kakao', 'google', 'apple'],
      example: 'kakao'
    }),
    ApiQuery({
      name: 'code',
      description: '소셜 로그인 인증 코드',
      type: String,
      required: true
    }),
    apiResponses.success(Object, '소셜 로그인 인증 코드 반환 성공')
  ),

  /**
   * 토큰 갱신 API에 대한 Swagger 문서를 설정합니다.
   */
  refresh: () => applyDecorators(
    ApiOperation({ 
      summary: '토큰 갱신 API', 
      description: '리프레시 토큰을 사용하여 액세스 토큰을 갱신합니다.' 
    }),
    ApiBody({ type: RefreshTokenDto }),
    apiResponses.success(TokenInfo, '토큰 갱신 성공'),
    apiResponses.unauthorized('유효하지 않은 토큰')
  ),

  /**
   * 로그아웃 API에 대한 Swagger 문서를 설정합니다.
   */
  logout: () => applyDecorators(
    ApiOperation({
      summary: '로그아웃 API',
      description: '현재 디바이스에서 로그아웃합니다.'
    }),
    ApiBody({ type: RefreshTokenDto }),
    authSwagger.protected(),
    apiResponses.success(Object, '로그아웃 성공')
  ),

  /**
   * 이메일 사용 가능 여부 확인 API에 대한 Swagger 문서를 설정합니다.
   */
  checkEmail: () => applyDecorators(
    ApiOperation({
      summary: '이메일 사용 가능 여부 확인 API',
      description: '회원가입 시 이메일 중복 확인을 수행합니다.'
    }),
    ApiParam({
      name: 'email',
      description: '확인할 이메일 주소',
      type: String,
      example: 'user@example.com'
    }),
    apiResponses.success(Object, '이메일 사용 가능 여부 확인 성공')
  ),
};

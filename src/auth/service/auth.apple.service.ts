import { Injectable } from '@nestjs/common';
import { SocialProfileDto } from '../dto/common.dto';
import { IAuthSocialProvider } from './auth.service.interface';

@Injectable()
export class AuthAppleService implements IAuthSocialProvider {
  async getProfile(accessToken: string): Promise<SocialProfileDto> {
    try {
      // 애플 프로필 조회 로직
      // 실제 구현에서는 애플 API를 호출해 프로필 정보를 가져옵니다
      // 예시 구현: 실제로는 Apple API 호출
      // const tokenParts = accessToken.split('.');
      // if (tokenParts.length !== 3) {
      //   throw new Error('잘못된 Apple ID 토큰 형식');
      // }
      // 
      // // 애플은 JWT 토큰을 사용하므로 디코딩 필요
      // const payload = JSON.parse(
      //   Buffer.from(tokenParts[1], 'base64').toString('utf-8')
      // );
      // 
      // return {
      //   id: payload.sub,
      //   name: payload.name?.firstName ? `${payload.name.firstName} ${payload.name.lastName || ''}` : '애플 사용자',
      //   email: payload.email,
      //   picture: null, // 애플은 기본적으로 프로필 이미지 제공 안함
      // };

      // 임시 테스트용 리턴값
      return {
        id: 'apple_user_id',
        name: '애플 사용자',
        email: 'apple@example.com',
        picture: 'https://example.com/apple-profile.jpg',
      };
    } catch (error) {
      console.error('[Apple 인증 오류]', error);
      // 실패시 null 반환, 상위 레이어에서 SocialProfileException으로 처리
      return null;
    }
  }
} 
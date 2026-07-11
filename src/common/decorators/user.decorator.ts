import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

// createParamDecorator가 반환하는 데코레이터 자체는 직접 호출해 내부 로직을
// 단위 테스트하기 어렵다(NestJS 라우트 인자 메타데이터 리졸버를 거쳐야 함) —
// 실제 추출 로직을 별도 함수로 분리해서 팩토리 함수 자체를 직접 테스트할 수
// 있게 한다. 이건 NestJS 공식 문서에서도 권장하는 커스텀 데코레이터 테스트 패턴이다.
export function extractUser(data: string | undefined, context: ExecutionContext) {
  const request = context.switchToHttp().getRequest<Request>();

  if (!data) {
    return request.user;
  }

  return request.user?.[data as keyof NonNullable<typeof request.user>];
}

export const GetUser = createParamDecorator(extractUser);

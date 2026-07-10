import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

export const GetUser = createParamDecorator(
  (data: string | undefined, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<Request>();

    if (!data) {
      return request.user;
    }

    return request.user?.[data as keyof NonNullable<typeof request.user>];
  },
);

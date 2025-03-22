import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TokenPayloadDto } from '../dto/common.dto';
import { IJwtService } from './auth.service.interface';

@Injectable()
export class AuthJwtService implements IJwtService {
  constructor(private readonly jwtService: JwtService) {}

  generateToken(payload: TokenPayloadDto, expiresIn = '1h'): string {
    return this.jwtService.sign(payload, { expiresIn });
  }

  verifyToken(token: string): TokenPayloadDto {
    return this.jwtService.verify<TokenPayloadDto>(token);
  }
  
  validateToken(token: string): boolean {
    if (!token) return false;
    
    // JWT 검증 시 예외가 발생하면 유효하지 않은 토큰으로 간주
    try {
      this.jwtService.verify(token);
      return true;
    } catch {
      return false;
    }
  }
} 
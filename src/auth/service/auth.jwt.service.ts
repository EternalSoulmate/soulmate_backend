import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { IJwtService } from "./auth.service.interface";
import { TokenInfo } from "../dto/login.dto";
import { TokenProvider } from "../dto/common.dto";
import { VerifyTokenPayload } from "../dto/verifyTocken.dto";
@Injectable()
export class AuthJwtService implements IJwtService {
  constructor(private readonly jwtService: JwtService) {}

  async getJwtToken(
    email: string,
    id: string,
    provider: TokenProvider
  ): Promise<TokenInfo> {
    const payload = { email, id };
    const secretKey = process.env.JWT_SECRET;
    const accessToken = this.jwtService.sign(payload, {
      secret: secretKey,
      expiresIn: "1h",
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: secretKey,
      expiresIn: "7d",
    });
    return {
      accessToken,
      refreshToken,
      tokenProvider: provider,
    };
  }

  async verifyToken(token: string): Promise<VerifyTokenPayload> {
    const payload = await this.jwtService.verify(token, {
      secret: process.env.JWT_SECRET,
    });
    return payload;
  }

  async validateToken(token: string): Promise<boolean> {
    try {
      this.jwtService.verify(token, { secret: process.env.JWT_SECRET });
      return true;
    } catch (error) {
      return false;
    }
  }
}

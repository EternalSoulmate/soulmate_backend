import { Injectable, NestMiddleware, Logger, ForbiddenException } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { CryptoService } from './crypto.service';

@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  private readonly logger = new Logger(SecurityMiddleware.name);

  constructor(private readonly cryptoService: CryptoService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    // Skip security check for health check and public endpoints
    if (req.path === '/health' || req.path === '/' || req.path.startsWith('/api')) {
      return next();
    }

    const signature = req.headers['x-signature'] as string;
    const timestamp = req.headers['x-timestamp'] as string;
    const nonce = req.headers['x-nonce'] as string;

    if (!signature || !timestamp || !nonce) {
      this.logger.warn('Missing security headers');
      throw new ForbiddenException('Missing required security headers');
    }

    const timestampNum = parseInt(timestamp, 10);

    // Validate timestamp
    if (!this.cryptoService.validateTimestamp(timestampNum)) {
      this.logger.warn(`Invalid timestamp: ${timestampNum}`);
      throw new ForbiddenException('Invalid timestamp - possible replay attack');
    }

    // Validate nonce (now async)
    const isValidNonce = await this.cryptoService.validateNonce(nonce);
    if (!isValidNonce) {
      this.logger.warn(`Invalid or duplicate nonce: ${nonce}`);
      throw new ForbiddenException('Invalid nonce - possible replay attack');
    }

    // Verify signature
    const payload = {
      method: req.method,
      path: req.path,
      body: req.body,
    };

    if (!this.cryptoService.verifySignature(payload, timestampNum, nonce, signature)) {
      this.logger.warn('Invalid signature');
      throw new ForbiddenException('Invalid signature - request tampering detected');
    }

    this.logger.debug('Security validation passed');
    next();
  }
}

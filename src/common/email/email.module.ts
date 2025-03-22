import { Module } from '@nestjs/common';
import { EmailService } from './email.service';

@Module({
  providers: [
    {
      provide: EmailService,
      useFactory: () => {
        const emailService = new EmailService();
        // 자동 연결은 하지 않음 - 필요시 수동으로 connect() 호출
        return emailService;
      },
    },
  ],
  exports: [EmailService],
})
export class EmailModule {} 
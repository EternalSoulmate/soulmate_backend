import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { SentMessageInfo } from 'nodemailer';
import { Attachment } from 'nodemailer/lib/mailer';
import { EmailConfig } from './email.config';

@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);

  private emailConfig: EmailConfig;

  private transporter!: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    const emailConfig = this.configService.get<EmailConfig>('EMAIL');
    if (!emailConfig) {
      throw new Error('Missing EMAIL configuration');
    }
    this.emailConfig = emailConfig;
  }

  async onModuleInit(): Promise<void> {
    await this.initializeTransporter();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.transporter) {
      this.transporter.close();
      this.logger.log('Email transporter closed');
    }
  }

  private async initializeTransporter(): Promise<void> {
    try {
      this.transporter = nodemailer.createTransport({
        service: this.emailConfig.SERVICE || 'gmail',
        auth: {
          user: this.emailConfig.USER,
          pass: this.emailConfig.PASS,
        },
        pool: true,
        maxConnections: 5,
        maxMessages: 100,
      });

      // 연결 테스트
      await this.transporter.verify();
      this.logger.log('Email transporter initialized and verified');
    } catch (error) {
      this.logger.error(`Failed to initialize email transporter: ${error}`);
      throw error;
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    content: string,
    type: 'text' | 'html',
    attachments?: Attachment[],
  ): Promise<string> {
    if (!this.transporter) {
      await this.initializeTransporter();
    }

    try {
      const mailOptions: nodemailer.SendMailOptions = {
        from: this.emailConfig.FROM || this.emailConfig.USER,
        to,
        subject,
        attachments,
      };

      if (type === 'text') {
        mailOptions.text = content;
      } else {
        mailOptions.html = content;
      }

      const info: SentMessageInfo = await this.transporter.sendMail(mailOptions);
      this.logger.log(`Email sent successfully to ${to}. Message ID: ${info.messageId}`);
      return info.messageId;
    } catch (error) {
      this.logger.error(`Failed to send email to ${to}. Error: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}

import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { EmailConnection } from './email.interface';

@Injectable()
export class EmailService implements EmailConnection {
  private readonly logger = new Logger('EmailService');
  private connection: nodemailer.Transporter;

  constructor() {
    // NestJS 라이프사이클에 맞추어 자동 연결은 하지 않음
  }

  async connect(): Promise<void> {
    try {
      this.connection = nodemailer.createTransport({
        host: process.env.EMAIL_HOST,
        port: Number(process.env.EMAIL_PORT),
        secure: process.env.EMAIL_SECURE === 'true',
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASSWORD,
        },
      });
      
      // 연결 테스트
      await this.connection.verify();
      this.logger.log('Email service connected');
    } catch (error: any) {
      this.logger.error(`Failed to connect email service: ${error.message}`);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      if (this.connection) {
        await this.connection.close();
        this.logger.log('Email service disconnected');
      }
    } catch (error: any) {
      this.logger.error(`Failed to disconnect email service: ${error.message}`);
    }
  }

  getConnection(): nodemailer.Transporter {
    return this.connection;
  }

  /**
   * 이메일을 발송합니다.
   * @param to 수신자 이메일 주소
   * @param subject 이메일 제목
   * @param text 일반 텍스트 내용
   * @param html HTML 형식 내용 (선택사항)
   * @returns 이메일 발송 결과
   */
  async sendEmail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
    try {
      const mailOptions = {
        from: process.env.EMAIL_FROM || 'noreply@soulmate.com',
        to,
        subject,
        text,
        html: html || text,
      };

      const info = await this.connection.sendMail(mailOptions);
      this.logger.log(`Email sent: ${info.messageId}`);
      
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to send email: ${error.message}`);
      return false;
    }
  }

  /**
   * 템플릿을 사용하여 이메일을 발송합니다.
   * @param to 수신자 이메일 주소
   * @param subject 이메일 제목
   * @param template 사용할 템플릿 이름
   * @param context 템플릿에 적용될 데이터
   * @returns 이메일 발송 결과
   */
  async sendTemplateEmail(to: string, subject: string, template: string, context: any): Promise<boolean> {
    try {
      // 여기서는 간단한 템플릿 처리를 예시로 보여줍니다.
      // 실제로는 Handlebars, EJS 등의 템플릿 엔진을 사용할 수 있습니다.
      let htmlContent = template;
      
      // 기본적인 변수 치환 처리
      Object.keys(context).forEach((key) => {
        const placeholder = new RegExp(`{{${key}}}`, 'g');
        htmlContent = htmlContent.replace(placeholder, context[key]);
      });
      
      return await this.sendEmail(to, subject, '', htmlContent);
    } catch (error: any) {
      this.logger.error(`Failed to send template email: ${error.message}`);
      return false;
    }
  }
} 
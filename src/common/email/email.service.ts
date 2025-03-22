import { Injectable } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { EmailConnection } from './email.interface';
import { EmailConfigException, EmailConnectionException, InvalidEmailParamsException } from '../../auth/common/auth.exception';

@Injectable()
export class EmailService implements EmailConnection {
  private connection: nodemailer.Transporter;

  constructor() {
    // NestJS 라이프사이클에 맞추어 자동 연결은 하지 않음
  }

  async connect(): Promise<void> {
    // 환경 변수 유효성 검사
    this.validateEmailConfig();
    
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
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      await this.connection.close();
    }
  }

  getConnection(): nodemailer.Transporter {
    // 연결이 없는 경우 예외 처리
    if (!this.connection) {
      throw new EmailConnectionException();
    }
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
    // 연결 확인
    if (!this.connection) {
      throw new EmailConnectionException();
    }
    
    // 필수 파라미터 검증
    if (!to || !subject) {
      throw new InvalidEmailParamsException('수신자와 제목은 필수입니다.');
    }
    
    const fromEmail = process.env.EMAIL_FROM;
    const htmlContent = html ? html : text;
    
    const mailOptions = {
      from: fromEmail ? fromEmail : 'noreply@soulmate.com',
      to,
      subject,
      text,
      html: htmlContent,
    };

    await this.connection.sendMail(mailOptions);
    return true;
  }

  /**
   * 템플릿을 사용하여 이메일을 발송합니다.
   * @param to 수신자 이메일 주소
   * @param subject 이메일 제목
   * @param template 사용할 템플릿 이름
   * @param context 템플릿에 적용될 데이터
   * @returns 이메일 발송 결과
   */
  async sendTemplateEmail(to: string, subject: string, template: string, context: Record<string, string>): Promise<boolean> {
    // 템플릿과 컨텍스트 검증
    if (!template) {
      throw new InvalidEmailParamsException('템플릿은 필수입니다.');
    }
    
    if (!context || typeof context !== 'object') {
      throw new InvalidEmailParamsException('컨텍스트는 객체여야 합니다.');
    }
    
    // 여기서는 간단한 템플릿 처리를 예시로 보여줍니다.
    // 실제로는 Handlebars, EJS 등의 템플릿 엔진을 사용할 수 있습니다.
    let htmlContent = template;
    
    // 기본적인 변수 치환 처리
    Object.keys(context).forEach((key) => {
      const placeholder = new RegExp(`{{${key}}}`, 'g');
      htmlContent = htmlContent.replace(placeholder, context[key]);
    });
    
    return await this.sendEmail(to, subject, '', htmlContent);
  }
  
  /**
   * 이메일 구성에 필요한 환경 변수 검증
   */
  private validateEmailConfig(): void {
    const requiredEnvVars = ['EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_USER', 'EMAIL_PASSWORD'];
    const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
    
    if (missingVars.length > 0) {
      throw new EmailConfigException(missingVars);
    }
  }
} 
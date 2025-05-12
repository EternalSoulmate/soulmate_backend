import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import { SentMessageInfo } from "nodemailer";
import { Attachment } from "nodemailer/lib/mailer";
import { EmailConfig } from "./email.config"; // 경로 확인 필요

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private emailConfig: EmailConfig;

  constructor(private readonly configService: ConfigService) {
    // 설정 로드 (오류 발생 시 ConfigService 내부에서 처리되거나 시작 시점에 문제 발생)
    this.emailConfig = this.configService.get<EmailConfig>("EMAIL");
    // 여기서 명시적인 에러 확인 제거
  }

  /**
   * 이메일을 발송합니다. (성공 시 messageId 반환, 실패 시 예외 발생)
   */
  async sendEmail(
    to: string,
    subject: string,
    content: string,
    type: "text" | "html",
    attachments?: Attachment[]
  ): Promise<string> {
    try {
      // 반환 타입 string (messageId)

      // 파라미터 유효성 검사 등은 제거 (필요시 추가 가능)

      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
          user: this.emailConfig.USER,
          pass: this.emailConfig.PASS,
        },
      });

      const mailOptions: nodemailer.SendMailOptions = {
        from: this.emailConfig.FROM || this.emailConfig.USER,
        to,
        subject,
        attachments,
      };

      if (type === "text") {
        mailOptions.text = content;
      } else {
        mailOptions.html = content;
      }
      const info: SentMessageInfo = await transporter.sendMail(mailOptions);
      return info.messageId; // 성공 시 메시지 ID 반환
    } catch (error) {
      console.error(`Failed to send email to ${to}. Error: ${error}`);
      throw error;
    }
  }
}

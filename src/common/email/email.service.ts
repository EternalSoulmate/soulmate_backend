import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import { SentMessageInfo } from "nodemailer";
import { Attachment } from "nodemailer/lib/mailer";
import { EmailConfig } from "./email.config";

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private emailConfig: EmailConfig;

  constructor(private readonly configService: ConfigService) {
    this.emailConfig = this.configService.get<EmailConfig>("EMAIL");
  }

  async sendEmail(
    to: string,
    subject: string,
    content: string,
    type: "text" | "html",
    attachments?: Attachment[]
  ): Promise<string> {
    try {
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
      return info.messageId;
    } catch (error) {
      console.error(`Failed to send email to ${to}. Error: ${error}`);
      throw error;
    }
  }
}

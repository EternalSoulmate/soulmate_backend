import { DatabaseConnection } from '../databases/database.interface';
import * as nodemailer from 'nodemailer';

export interface EmailConnection extends DatabaseConnection<nodemailer.Transporter> {
  sendEmail(to: string, subject: string, text: string, html?: string): Promise<boolean>;
} 
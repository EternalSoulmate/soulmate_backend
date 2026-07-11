import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer');

describe('EmailService', () => {
  let service: EmailService;
  const mockTransporter = {
    verify: jest.fn(),
    sendMail: jest.fn(),
    close: jest.fn(),
  };
  const mockConfigService = {
    get: jest.fn(),
  };

  const mockedNodemailer = jest.mocked(nodemailer);

  beforeEach(async () => {
    jest.clearAllMocks();
    mockedNodemailer.createTransport.mockReturnValue(mockTransporter as never);
    mockConfigService.get.mockReturnValue({
      USER: 'user@gmail.com',
      PASS: 'app-password',
      SERVICE: 'gmail',
    });

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [EmailService, { provide: ConfigService, useValue: mockConfigService }],
    }).compile();

    service = moduleRef.get(EmailService);
  });

  it('throws in the constructor when EMAIL config is missing', () => {
    mockConfigService.get.mockReturnValue(undefined);

    expect(() => new EmailService(mockConfigService as never)).toThrow('Missing EMAIL configuration');
  });

  describe('onModuleInit (boot-blocking regression)', () => {
    it('creates the transporter and verifies it successfully', async () => {
      mockTransporter.verify.mockResolvedValue(true);

      await service.onModuleInit();

      expect(mockedNodemailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({ service: 'gmail', auth: { user: 'user@gmail.com', pass: 'app-password' } }),
      );
      expect(mockTransporter.verify).toHaveBeenCalled();
    });

    it('defaults the transporter service to gmail when SERVICE is not configured', async () => {
      mockConfigService.get.mockReturnValue({ USER: 'user@gmail.com', PASS: 'app-password' });
      const freshService = new EmailService(mockConfigService as never);
      mockTransporter.verify.mockResolvedValue(true);

      await freshService.onModuleInit();

      expect(mockedNodemailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({ service: 'gmail' }),
      );
    });

    it('does NOT throw when transporter.verify() fails — server must keep booting', async () => {
      mockTransporter.verify.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(service.onModuleInit()).resolves.toBeUndefined();
    });
  });

  describe('sendEmail', () => {
    beforeEach(async () => {
      mockTransporter.verify.mockResolvedValue(true);
      await service.onModuleInit();
    });

    it('sends a text email and returns the message id', async () => {
      mockTransporter.sendMail.mockResolvedValue({ messageId: 'msg-1' });

      const result = await service.sendEmail('to@example.com', 'subject', 'hello', 'text');

      expect(result).toBe('msg-1');
      expect(mockTransporter.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'to@example.com', subject: 'subject', text: 'hello' }),
      );
    });

    it('sends an html email using the html field instead of text', async () => {
      mockTransporter.sendMail.mockResolvedValue({ messageId: 'msg-2' });

      await service.sendEmail('to@example.com', 'subject', '<b>hi</b>', 'html');

      expect(mockTransporter.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ html: '<b>hi</b>' }),
      );
    });

    it('re-throws when sendMail fails', async () => {
      mockTransporter.sendMail.mockRejectedValue(new Error('SMTP error'));

      await expect(service.sendEmail('to@example.com', 'subject', 'hello', 'text')).rejects.toThrow('SMTP error');
    });

    it('re-throws and logs a non-Error rejection from sendMail', async () => {
      mockTransporter.sendMail.mockRejectedValue('a plain string failure');

      await expect(service.sendEmail('to@example.com', 'subject', 'hello', 'text')).rejects.toBe('a plain string failure');
    });

    it('lazily initializes the transporter if sendEmail is called before onModuleInit', async () => {
      const freshService = new EmailService(mockConfigService as never);
      mockTransporter.sendMail.mockResolvedValue({ messageId: 'msg-3' });

      const result = await freshService.sendEmail('to@example.com', 'subject', 'hello', 'text');

      expect(result).toBe('msg-3');
    });
  });

  describe('onModuleDestroy', () => {
    it('closes the transporter if it was created', async () => {
      mockTransporter.verify.mockResolvedValue(true);
      await service.onModuleInit();

      await service.onModuleDestroy();

      expect(mockTransporter.close).toHaveBeenCalled();
    });

    it('does not throw if the transporter was never created', async () => {
      await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    });
  });
});

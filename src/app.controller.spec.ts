import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let controller: AppController;

  const mockAppService = {
    getHello: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [{ provide: AppService, useValue: mockAppService }],
    }).compile();

    controller = moduleRef.get(AppController);
  });

  it('getHello returns whatever AppService.getHello() returns', () => {
    mockAppService.getHello.mockReturnValue('Hello World!');

    expect(controller.getHello()).toBe('Hello World!');
  });
});

import { NotFoundException } from '@nestjs/common';
import { BaseService } from './base.service';

interface Widget {
  id: string;
}

class TestService extends BaseService<Widget> {
  constructor() {
    super('TestService');
  }

  async findById(): Promise<Widget | null> {
    return null;
  }

  async findAll(): Promise<Widget[]> {
    return [];
  }

  async create(): Promise<Widget> {
    return { id: '1' };
  }

  async update(): Promise<Widget> {
    return { id: '1' };
  }

  async delete(): Promise<void> {
    return;
  }

  // 테스트 대상 protected 메서드를 노출하는 헬퍼
  async callEnsureExists(entity: Widget | null, id: string, name?: string): Promise<Widget> {
    return this.ensureExists(entity, id, name);
  }
}

describe('BaseService', () => {
  let service: TestService;

  beforeEach(() => {
    service = new TestService();
  });

  it('ensureExists returns the entity when it is present', async () => {
    const widget = { id: 'widget-1' };

    const result = await service.callEnsureExists(widget, 'widget-1');

    expect(result).toBe(widget);
  });

  it('ensureExists throws NotFoundException with the entity name and id when null', async () => {
    await expect(service.callEnsureExists(null, 'widget-1', 'Widget')).rejects.toThrow(NotFoundException);
    await expect(service.callEnsureExists(null, 'widget-1', 'Widget')).rejects.toThrow('Widget with id widget-1 not found');
  });

  it('ensureExists defaults the entity name to "Entity" when not given', async () => {
    await expect(service.callEnsureExists(null, '1')).rejects.toThrow('Entity with id 1 not found');
  });
});

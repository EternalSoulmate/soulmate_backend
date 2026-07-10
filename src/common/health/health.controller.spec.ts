import { HealthController } from './health.controller';

describe('HealthController', () => {
  const mockDataSource = {
    isInitialized: true,
    query: jest.fn(),
  };

  const mockRedisConnection = {
    healthCheck: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockDataSource.isInitialized = true;
  });

  it('reports healthy when both DB and Redis are up', async () => {
    mockDataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    mockRedisConnection.healthCheck.mockResolvedValue(true);
    const controller = new HealthController(mockRedisConnection as never, mockDataSource as never);

    const result = await controller.healthCheck();

    expect(result.status).toBe('healthy');
    expect(result.services.database.status).toBe('up');
    expect(result.services.redis.status).toBe('up');
  });

  it('reports unhealthy when the database query throws', async () => {
    mockDataSource.query.mockRejectedValue(new Error('connection refused'));
    mockRedisConnection.healthCheck.mockResolvedValue(true);
    const controller = new HealthController(mockRedisConnection as never, mockDataSource as never);

    const result = await controller.healthCheck();

    expect(result.status).toBe('unhealthy');
    expect(result.services.database.status).toBe('down');
  });

  it('reports unhealthy when redis.healthCheck() returns false', async () => {
    mockDataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    mockRedisConnection.healthCheck.mockResolvedValue(false);
    const controller = new HealthController(mockRedisConnection as never, mockDataSource as never);

    const result = await controller.healthCheck();

    expect(result.status).toBe('unhealthy');
    expect(result.services.redis.status).toBe('down');
  });

  it('reports the database as down without querying when the DataSource is not yet initialized', async () => {
    mockDataSource.isInitialized = false;
    mockRedisConnection.healthCheck.mockResolvedValue(true);
    const controller = new HealthController(mockRedisConnection as never, mockDataSource as never);

    const result = await controller.healthCheck();

    expect(result.services.database).toEqual({ status: 'down', message: 'Database not initialized' });
    expect(mockDataSource.query).not.toHaveBeenCalled();
  });

  it('reports redis as unavailable (not down) when RedisConnection is not injected (@Optional)', async () => {
    mockDataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    const controller = new HealthController(undefined as never, mockDataSource as never);

    const result = await controller.healthCheck();

    expect(result.services.redis).toEqual({ status: 'down', message: 'Redis not available' });
  });
});

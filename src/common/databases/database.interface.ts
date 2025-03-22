export interface DatabaseConnection<T> {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getConnection(): T;
} 
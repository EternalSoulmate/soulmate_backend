/**
 * Base Service Interface
 * 모든 서비스가 구현해야 할 기본 인터페이스
 */
export interface IBaseService<T> {
  /**
   * ID로 엔티티 조회
   */
  findById(id: string | number): Promise<T | null>;

  /**
   * 모든 엔티티 조회
   */
  findAll(): Promise<T[]>;

  /**
   * 엔티티 생성
   */
  create(data: unknown): Promise<T>;

  /**
   * 엔티티 업데이트
   */
  update(id: string | number, data: unknown): Promise<T>;

  /**
   * 엔티티 삭제 (소프트 삭제 권장)
   */
  delete(id: string | number): Promise<void>;
}

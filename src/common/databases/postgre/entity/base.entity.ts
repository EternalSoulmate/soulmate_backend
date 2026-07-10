import {
  CreateDateColumn,
  UpdateDateColumn,
  Column,
  DeleteDateColumn,
} from 'typeorm';

export abstract class BaseEntity {
  @CreateDateColumn({ type: 'timestamp' })
    createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamp' })
    updatedAt!: Date;

  @DeleteDateColumn({ type: 'timestamp', nullable: true })
    deletedAt!: Date | null;

  @Column({ type: 'varchar', nullable: true })
    deleteReason!: string | null;
}

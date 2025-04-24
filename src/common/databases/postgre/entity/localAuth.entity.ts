import { BaseEntity, Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity("local_auth")
export class LocalAuth extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar" })
  userId: string;

  @Column({ type: "varchar" })
  password: string;
}

import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { BaseEntity } from "./base.entity";
import { User } from "./user.entity";
import { Emotion } from "./emotion.entity";
@Entity()
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  summary: string;

  @Column()
  content: string;
  
  @Column({ default: false })
  isScrap: boolean;

  @Column({ default: true })
  isPublic: boolean;

  @Column({ nullable: true })
  singURL: string;

  @Column({ nullable: true })
  image: string;
  
  @Column({ nullable: true })
  beforeId: number;

  // userId 컬럼과 연결
  @ManyToOne(() => User)
  user: User;

  @ManyToOne(() => Emotion)
  emotion: Emotion;

}
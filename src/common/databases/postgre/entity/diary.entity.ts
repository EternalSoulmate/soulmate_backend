import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { BaseEntity } from "./base.entity";
import { User } from "./user.entity";
import { IsNumber, IsString } from "class-validator";

export enum EmotionType {
  HAPPY = 1,
  SURPRISED = 2,
  ANGRY = 3,
  SAD = 4,
  DISGUSTED = 5,
  HATE = 6,
  FEAR = 7,
}

export class EmotionData {
  @IsNumber()
  @Column()
  emotion: EmotionType;

  @IsString()
  @Column()
  summary: string;

  @IsString()
  @Column()
  cause: string;
}
@Entity()
export class Diary extends BaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  date: Date;

  @Column("json")
  emotionData: EmotionData[]; //0:초반, 1:중반, 2:말미

  @Column()
  todayDiary: string;
  
  @Column()
  advice:string;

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

}
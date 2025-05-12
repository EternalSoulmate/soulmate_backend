import { BaseEntity, Column, Entity, PrimaryGeneratedColumn } from "typeorm";

export enum EmotionType {
    HAPPY = 'happy',
    SAD = 'sad',
    ANGRY = 'angry',
    EXCITED = 'excited',
}
@Entity()
export class Emotion extends BaseEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column("varchar")// 추가적인 enum 컬럼 추가 가능해서 varchar로 설정
    emotionType: EmotionType;

    @Column()
    imageUrl: string;
}

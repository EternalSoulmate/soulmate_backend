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
}// 여기에다가 감정 변화에 따른 정보 id로 연결- 세부 정보에 대한 crud 하나 추가 제작을 해야겠음 ai 쪽이랑 통신하는거 고려해서 할 예정 이거 월요일에 계속 추가해주고, 채원씨는 일단 기존의 api 연결 해보는 과정 거치는 걸로 안 되는거 있으면 바로 연락 ㄱㄱ 안 되면 바로 수정 때려줌 굿

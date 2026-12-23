export type RandomEventId =
  | 'hostile_stranger'
  | 'lost_wallet'
  | 'street_musician'
  | 'neighbor_favor';

export interface EventChoice {
  id: string;
  label: string;
  description: string;
}

export interface EventNpcVisual {
  id: string;
  name: string;
  tx: number;
  ty: number;
  hostile: boolean;
}

export interface ActiveRandomEvent {
  id: RandomEventId;
  title: string;
  description: string;
  npc: EventNpcVisual | null;
  choices: EventChoice[];
}

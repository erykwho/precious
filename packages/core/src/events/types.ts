export type RandomEventId =
  | 'hostile_stranger'
  | 'lost_wallet'
  | 'street_musician'
  | 'neighbor_favor'
  | 'power_outage'
  | 'urgent_delivery_offer'
  | 'highway_breakdown'
  | 'neighbor_emergency'
  | 'fine_enforcement';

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

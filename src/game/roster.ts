import { MERC_IDS, portraitSlotId, type MercId } from '../assets/manifest';

export const SQUAD_SIZE = 2;

export interface MercProfile {
  id: MercId;
  callsign: string;
  role: string;
  weaponName: string;
  tagline: string;
  maxAp: number;
  maxDryness: number;
  maxRange: number;
  optimalRange: number;
  baseAcc: number;
  shootAp: number;
  damage: number;
  portraitSlotId: string;
}

export interface SquadDraft {
  allyIds: [MercId, MercId];
  rivalIds: [MercId, MercId];
}

const MERC_PROFILES: Readonly<Record<MercId, Readonly<MercProfile>>> = {
  merc_rex: {
    id: 'merc_rex',
    callsign: 'REX',
    role: '밸런스',
    weaponName: '슈퍼소커 라이플',
    tagline: '어떤 물싸움이든 정석대로 끝낸다.',
    maxAp: 10,
    maxDryness: 100,
    maxRange: 5,
    optimalRange: 3,
    baseAcc: 85,
    shootAp: 4,
    damage: 38,
    portraitSlotId: portraitSlotId('merc_rex'),
  },
  merc_vix: {
    id: 'merc_vix',
    callsign: 'VIX',
    role: '저격형',
    weaponName: '고압 펌프 랜스',
    tagline: '한 줄기면 충분해. 젖기 전엔 못 볼 거야.',
    maxAp: 9,
    maxDryness: 80,
    maxRange: 7,
    optimalRange: 5,
    baseAcc: 92,
    shootAp: 5,
    damage: 46,
    portraitSlotId: portraitSlotId('merc_vix'),
  },
  merc_kai: {
    id: 'merc_kai',
    callsign: 'KAI',
    role: '기동형',
    weaponName: '쌍물총',
    tagline: '멈추면 젖는다. 그러니까 난 안 멈춰!',
    maxAp: 12,
    maxDryness: 85,
    maxRange: 4,
    optimalRange: 2,
    baseAcc: 82,
    shootAp: 3,
    damage: 30,
    portraitSlotId: portraitSlotId('merc_kai'),
  },
  merc_bruno: {
    id: 'merc_bruno',
    callsign: 'BRUNO',
    role: '탱커',
    weaponName: '대형 워터캐논',
    tagline: '수영장 물은 내가 다 등에 지고 왔다.',
    maxAp: 8,
    maxDryness: 130,
    maxRange: 4,
    optimalRange: 2,
    baseAcc: 78,
    shootAp: 4,
    damage: 48,
    portraitSlotId: portraitSlotId('merc_bruno'),
  },
};

export const MERC_ROSTER: readonly Readonly<MercProfile>[] = MERC_IDS.map((id) => MERC_PROFILES[id]);

export function isMercId(value: string): value is MercId {
  return (MERC_IDS as readonly string[]).includes(value);
}

export function getMercProfile(id: MercId): Readonly<MercProfile> {
  if (!isMercId(id)) {
    throw new Error(`Unknown mercenary ${String(id)}.`);
  }
  return MERC_PROFILES[id];
}

function requireDistinctPair(ids: readonly MercId[], message: string): [MercId, MercId] {
  const [first, second] = ids;
  if (ids.length !== SQUAD_SIZE || first === undefined || second === undefined || first === second) {
    throw new Error(message);
  }
  return [first, second];
}

export function buildSquadDraft(
  selectedIds: readonly MercId[],
  rosterIds: readonly MercId[] = MERC_IDS,
): SquadDraft {
  const allyIds = requireDistinctPair(selectedIds, 'Exactly 2 distinct mercenaries must be hired.');
  const unknownId = [...allyIds, ...rosterIds].find((id) => !isMercId(id));
  if (unknownId !== undefined) {
    throw new Error(`Unknown mercenary ${String(unknownId)}.`);
  }
  if (allyIds.some((id) => !rosterIds.includes(id))) {
    throw new Error('Hired mercenaries must belong to the roster.');
  }
  const rivalIds = requireDistinctPair(
    rosterIds.filter((id) => !allyIds.includes(id)),
    'Invalid mercenary pool state.',
  );
  return { allyIds, rivalIds };
}

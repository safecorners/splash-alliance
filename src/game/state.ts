import type { MercId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import {
  calculateShotPreview,
  resolveShot,
  type Combatant,
  type Rng,
  type ShotBlockReason,
  type ShotPreview,
  type ShotResolution,
  type Team,
} from './combat';
import { getFacingDirection, type GridPoint } from './iso';
import { createWaterparkMap, type SpawnPoint, type TacticalMap } from './mapData';
import { findPath, findReachableTiles, type GridPath, type ReachableTile } from './pathfinding';
import { buildSquadDraft, getMercProfile, type SquadDraft } from './roster';

export type TurnPhase = 'player' | 'rival';
export type BattleOutcome = 'ongoing' | 'ally_victory' | 'rival_victory';

export interface BattleUnit extends Combatant {
  facing: Direction;
}

export interface UnitStats {
  shotsFired: number;
  hits: number;
  damageDealt: number;
}

export interface BattleLogEntry {
  turn: number;
  phase: TurnPhase;
  message: string;
}

export interface BattleState {
  readonly map: TacticalMap;
  readonly units: readonly Readonly<BattleUnit>[];
  readonly activeUnitId: MercId;
  readonly phase: TurnPhase;
  readonly turn: number;
  readonly outcome: BattleOutcome;
  readonly stats: Readonly<Partial<Record<MercId, Readonly<UnitStats>>>>;
  readonly log: readonly Readonly<BattleLogEntry>[];
}

export type ActionBlockReason =
  | ShotBlockReason
  | 'battle_over'
  | 'unknown_unit'
  | 'unit_soaked'
  | 'not_unit_turn'
  | 'not_ally'
  | 'already_there'
  | 'unreachable';

export interface RejectedAction {
  ok: false;
  state: BattleState;
  reason: ActionBlockReason;
}

export type ActionResult<Details extends object = object> = ({ ok: true; state: BattleState } & Details) | RejectedAction;
export type MoveResult = ActionResult<{ path: GridPath }>;
export type ShotResult = ActionResult<{ preview: ShotPreview; resolution: ShotResolution }>;

export const STANCE_AP_COST = 2;

const PHASE_TEAMS: Readonly<Record<TurnPhase, Team>> = { player: 'ally', rival: 'rival' };
const EMPTY_STATS: Readonly<UnitStats> = { shotsFired: 0, hits: 0, damageDealt: 0 };

function createUnit(id: MercId, team: Team, spawn: Readonly<SpawnPoint>): BattleUnit {
  const { maxAp, maxDryness } = getMercProfile(id);
  return {
    id,
    team,
    x: spawn.x,
    y: spawn.y,
    facing: spawn.facing,
    stance: 'stand',
    ap: maxAp,
    dryness: maxDryness,
    soaked: false,
  };
}

function appendLog(state: BattleState, message: string): BattleState {
  return { ...state, log: [...state.log, { turn: state.turn, phase: state.phase, message }] };
}

function replaceUnit(state: BattleState, updated: Readonly<BattleUnit>): BattleState {
  return { ...state, units: state.units.map((unit) => (unit.id === updated.id ? updated : unit)) };
}

function reject(state: BattleState, reason: ActionBlockReason): RejectedAction {
  return { ok: false, state, reason };
}

export function createBattleState(draft: SquadDraft, map: TacticalMap = createWaterparkMap()): BattleState {
  const { allyIds, rivalIds } = buildSquadDraft(draft.allyIds, [...draft.allyIds, ...draft.rivalIds]);
  const units = [
    createUnit(allyIds[0], 'ally', map.allySpawns[0]),
    createUnit(allyIds[1], 'ally', map.allySpawns[1]),
    createUnit(rivalIds[0], 'rival', map.rivalSpawns[0]),
    createUnit(rivalIds[1], 'rival', map.rivalSpawns[1]),
  ];
  const state: BattleState = {
    map,
    units,
    activeUnitId: allyIds[0],
    phase: 'player',
    turn: 1,
    outcome: 'ongoing',
    stats: Object.fromEntries(units.map((unit) => [unit.id, EMPTY_STATS])),
    log: [],
  };
  return appendLog(state, '작전 개시! 라이벌 스쿼드를 전부 적셔라.');
}

export function getUnit(state: BattleState, unitId: MercId): Readonly<BattleUnit> | null {
  return state.units.find((unit) => unit.id === unitId) ?? null;
}

export function getActiveUnit(state: BattleState): Readonly<BattleUnit> {
  const unit = getUnit(state, state.activeUnitId);
  if (!unit) {
    throw new Error(`Active unit ${state.activeUnitId} is missing.`);
  }
  return unit;
}

export function getLivingUnits(state: BattleState, team: Team): Readonly<BattleUnit>[] {
  return state.units.filter((unit) => unit.team === team && !unit.soaked);
}

export function getUnitStats(state: BattleState, unitId: MercId): Readonly<UnitStats> {
  return state.stats[unitId] ?? EMPTY_STATS;
}

export function getReachableTiles(state: BattleState, unitId: MercId = state.activeUnitId): ReachableTile[] {
  const unit = getUnit(state, unitId);
  return unit && !unit.soaked ? findReachableTiles(state.map, unit, unit.ap, state.units) : [];
}

function findActingUnit(
  state: BattleState,
  unitId: MercId,
): { ok: true; unit: Readonly<BattleUnit> } | RejectedAction {
  if (state.outcome !== 'ongoing') {
    return reject(state, 'battle_over');
  }
  const unit = getUnit(state, unitId);
  if (!unit) {
    return reject(state, 'unknown_unit');
  }
  if (unit.soaked) {
    return reject(state, 'unit_soaked');
  }
  return unit.team === PHASE_TEAMS[state.phase] ? { ok: true, unit } : reject(state, 'not_unit_turn');
}

export function selectUnit(state: BattleState, unitId: MercId): ActionResult {
  const acting = findActingUnit(state, unitId);
  return acting.ok ? { ok: true, state: { ...state, activeUnitId: unitId } } : acting;
}

export function selectAlly(state: BattleState, unitId: MercId): ActionResult {
  if (getUnit(state, unitId)?.team === 'rival') {
    return reject(state, 'not_ally');
  }
  return selectUnit(state, unitId);
}

export function moveUnit(state: BattleState, unitId: MercId, destination: Readonly<GridPoint>): MoveResult {
  const acting = findActingUnit(state, unitId);
  if (!acting.ok) {
    return acting;
  }
  const { unit } = acting;
  if (unit.x === destination.x && unit.y === destination.y) {
    return reject(state, 'already_there');
  }
  const path = findPath(state.map, unit, destination, state.units);
  if (!path) {
    return reject(state, 'unreachable');
  }
  if (path.apCost > unit.ap) {
    return reject(state, 'insufficient_ap');
  }
  const facing = getFacingDirection(path.steps.at(-2) ?? unit, destination) ?? unit.facing;
  const moved = replaceUnit(state, {
    ...unit,
    x: destination.x,
    y: destination.y,
    ap: unit.ap - path.apCost,
    facing,
    stance: 'stand',
  });
  return {
    ok: true,
    state: appendLog(moved, `${getMercProfile(unitId).callsign} 이동 (${path.apCost} AP).`),
    path,
  };
}

export function moveActiveUnit(state: BattleState, destination: Readonly<GridPoint>): MoveResult {
  return moveUnit(state, state.activeUnitId, destination);
}

export function toggleUnitStance(state: BattleState, unitId: MercId = state.activeUnitId): ActionResult {
  const acting = findActingUnit(state, unitId);
  if (!acting.ok) {
    return acting;
  }
  const { unit } = acting;
  if (unit.ap < STANCE_AP_COST) {
    return reject(state, 'insufficient_ap');
  }
  const stance = unit.stance === 'stand' ? 'crouch' : 'stand';
  const toggled = replaceUnit(state, { ...unit, stance, ap: unit.ap - STANCE_AP_COST });
  const stanceLabel = stance === 'crouch' ? '웅크리기' : '일어서기';
  return { ok: true, state: appendLog(toggled, `${getMercProfile(unitId).callsign} ${stanceLabel}.`) };
}

function evaluateOutcome(state: BattleState): BattleOutcome {
  if (getLivingUnits(state, 'rival').length === 0) {
    return 'ally_victory';
  }
  return getLivingUnits(state, 'ally').length === 0 ? 'rival_victory' : 'ongoing';
}

function recordShot(state: BattleState, attackerId: MercId, resolution: Readonly<ShotResolution>): BattleState {
  const previous = getUnitStats(state, attackerId);
  return {
    ...state,
    stats: {
      ...state.stats,
      [attackerId]: {
        shotsFired: previous.shotsFired + 1,
        hits: previous.hits + (resolution.hit ? 1 : 0),
        damageDealt: previous.damageDealt + resolution.damageDealt,
      },
    },
  };
}

function describeShot(attackerId: MercId, targetId: MercId, resolution: Readonly<ShotResolution>): string {
  const attackLabel = `${getMercProfile(attackerId).callsign} → ${getMercProfile(targetId).callsign}`;
  if (!resolution.hit) {
    return `${attackLabel}: 빗나감!`;
  }
  const soakedLabel = resolution.targetSoaked ? ' 완전히 젖었다!' : '';
  return `${attackLabel}: 명중 -${resolution.damageDealt}.${soakedLabel}`;
}

export function fireWaterGun(state: BattleState, attackerId: MercId, targetId: MercId, rng?: Rng): ShotResult {
  const acting = findActingUnit(state, attackerId);
  if (!acting.ok) {
    return acting;
  }
  const attacker = acting.unit;
  const target = getUnit(state, targetId);
  if (!target) {
    return reject(state, 'unknown_unit');
  }
  const preview = calculateShotPreview(state.map, attacker, target);
  if (preview.reason !== null) {
    return reject(state, preview.reason);
  }
  const resolution = resolveShot(preview, target, rng);
  const attackerFired = replaceUnit(state, {
    ...attacker,
    ap: attacker.ap - preview.apCost,
    facing: getFacingDirection(attacker, target) ?? attacker.facing,
  });
  const targetSplashed = replaceUnit(attackerFired, {
    ...target,
    dryness: resolution.remainingDryness,
    soaked: resolution.targetSoaked,
  });
  const recorded = appendLog(
    recordShot(targetSplashed, attackerId, resolution),
    describeShot(attackerId, targetId, resolution),
  );
  return { ok: true, state: { ...recorded, outcome: evaluateOutcome(recorded) }, preview, resolution };
}

export function endTurn(state: BattleState): ActionResult {
  if (state.outcome !== 'ongoing') {
    return reject(state, 'battle_over');
  }
  const phase: TurnPhase = state.phase === 'player' ? 'rival' : 'player';
  const team = PHASE_TEAMS[phase];
  const units = state.units.map((unit) =>
    unit.team === team && !unit.soaked ? { ...unit, ap: getMercProfile(unit.id).maxAp } : unit,
  );
  const nextState: BattleState = {
    ...state,
    units,
    phase,
    turn: phase === 'player' ? state.turn + 1 : state.turn,
    activeUnitId: getLivingUnits(state, team)[0]?.id ?? state.activeUnitId,
  };
  return { ok: true, state: appendLog(nextState, phase === 'player' ? '플레이어 턴 시작.' : '라이벌 턴 시작.') };
}

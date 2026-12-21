import { MERC_IDS, type MercId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import {
  calculateShotPreview,
  canHoldInterrupt,
  getInterruptPriority,
  isInForwardArc,
  resolveShot,
  type Combatant,
  type Rng,
  type ShotBlockReason,
  type ShotPreview,
  type ShotResolution,
  type Team,
} from './combat';
import { getFacingDirection, type GridPoint } from './iso';
import { createWaterparkMap, getMoveCost, type SpawnPoint, type TacticalMap } from './mapData';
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

export interface InterruptEvent {
  watcherId: MercId;
  targetId: MercId;
  preview: ShotPreview;
  resolution: ShotResolution;
  stateBeforeInterrupt: BattleState;
  stateAfterInterrupt: BattleState;
}

export type MoveResult = ActionResult<{
  path: GridPath;
  interrupt: InterruptEvent | null;
  interruptedAt: GridPoint | null;
}>;

interface CompletedShot {
  preview: ShotPreview;
  resolution: ShotResolution;
  interrupt: InterruptEvent | null;
  cancelledByInterrupt: false;
}

interface CancelledShot {
  preview: ShotPreview;
  resolution: null;
  interrupt: InterruptEvent;
  cancelledByInterrupt: true;
}

export type ShotResult = ActionResult<CompletedShot | CancelledShot>;

export type RotationStep = 1 | -1;

export const STANCE_AP_COST = 2;
export const TURN_AP_COST = 1;
export const CLOCKWISE_DIRECTIONS: readonly Direction[] = ['SE', 'SW', 'NW', 'NE'];

const PHASE_TEAMS: Readonly<Record<TurnPhase, Team>> = { player: 'ally', rival: 'rival' };
const INTERRUPT_LOG_PREFIX = '⚡ INTERRUPT! ';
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

function requireUnit(state: BattleState, unitId: MercId): Readonly<BattleUnit> {
  const unit = getUnit(state, unitId);
  if (!unit) {
    throw new Error(`Unit ${unitId} is missing.`);
  }
  return unit;
}

export function getActiveUnit(state: BattleState): Readonly<BattleUnit> {
  return requireUnit(state, state.activeUnitId);
}

export function getLivingUnits(state: BattleState, team: Team): Readonly<BattleUnit>[] {
  return state.units.filter((unit) => unit.team === team && !unit.soaked);
}

export function isOnInterruptWatch(state: BattleState, unitId: MercId): boolean {
  const unit = getUnit(state, unitId);
  return (
    unit !== null && state.outcome === 'ongoing' && unit.team !== PHASE_TEAMS[state.phase] && canHoldInterrupt(unit)
  );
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

function applyShot(
  state: BattleState,
  attackerId: MercId,
  targetId: MercId,
  rng?: Rng,
  logPrefix = '',
): { state: BattleState; preview: ShotPreview; resolution: ShotResolution } {
  const attacker = requireUnit(state, attackerId);
  const target = requireUnit(state, targetId);
  const preview = calculateShotPreview(state.map, attacker, target);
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
    `${logPrefix}${describeShot(attackerId, targetId, resolution)}`,
  );
  return { state: { ...recorded, outcome: evaluateOutcome(recorded) }, preview, resolution };
}

function findInterruptWatcher(
  state: BattleState,
  intruder: Readonly<BattleUnit>,
  priorityToBeat = Number.NEGATIVE_INFINITY,
): Readonly<BattleUnit> | null {
  const candidates = state.units
    .filter((unit) => isOnInterruptWatch(state, unit.id) && isInForwardArc(unit, intruder))
    .map((watcher) => ({
      watcher,
      priority: getInterruptPriority(watcher),
      preview: calculateShotPreview(state.map, watcher, intruder),
    }))
    .filter(({ priority, preview }) => preview.canShoot && priority > priorityToBeat)
    .sort(
      (first, second) =>
        second.priority - first.priority ||
        second.preview.hitChance - first.preview.hitChance ||
        MERC_IDS.indexOf(first.watcher.id) - MERC_IDS.indexOf(second.watcher.id),
    );
  return candidates[0]?.watcher ?? null;
}

function handOverSoakedActiveUnit(state: BattleState): BattleState {
  const active = getActiveUnit(state);
  const successor = active.soaked ? getLivingUnits(state, active.team)[0] : null;
  return successor ? { ...state, activeUnitId: successor.id } : state;
}

function fireInterruptShot(
  state: BattleState,
  watcher: Readonly<BattleUnit>,
  target: Readonly<BattleUnit>,
  rng?: Rng,
): InterruptEvent {
  const shot = applyShot(state, watcher.id, target.id, rng, INTERRUPT_LOG_PREFIX);
  return {
    watcherId: watcher.id,
    targetId: target.id,
    preview: shot.preview,
    resolution: shot.resolution,
    stateBeforeInterrupt: state,
    stateAfterInterrupt: handOverSoakedActiveUnit(shot.state),
  };
}

function walkUntilInterrupted(
  state: BattleState,
  unit: Readonly<BattleUnit>,
  route: readonly GridPoint[],
): { mover: Readonly<BattleUnit>; path: GridPath; watcher: Readonly<BattleUnit> | null } {
  const steps: GridPoint[] = [];
  let mover = unit;
  for (const step of route) {
    mover = {
      ...mover,
      x: step.x,
      y: step.y,
      ap: mover.ap - getMoveCost(state.map, step.x, step.y),
      facing: getFacingDirection(mover, step) ?? mover.facing,
      stance: 'stand',
    };
    steps.push(step);
    const watcher = findInterruptWatcher(state, mover);
    if (watcher) {
      return { mover, path: { steps, apCost: unit.ap - mover.ap }, watcher };
    }
  }
  return { mover, path: { steps, apCost: unit.ap - mover.ap }, watcher: null };
}

export function moveUnit(
  state: BattleState,
  unitId: MercId,
  destination: Readonly<GridPoint>,
  rng?: Rng,
): MoveResult {
  const acting = findActingUnit(state, unitId);
  if (!acting.ok) {
    return acting;
  }
  const { unit } = acting;
  if (unit.x === destination.x && unit.y === destination.y) {
    return reject(state, 'already_there');
  }
  const route = findPath(state.map, unit, destination, state.units);
  if (!route) {
    return reject(state, 'unreachable');
  }
  if (route.apCost > unit.ap) {
    return reject(state, 'insufficient_ap');
  }
  const { mover, path, watcher } = walkUntilInterrupted(state, unit, route.steps);
  const arrived = appendLog(
    replaceUnit(state, mover),
    `${getMercProfile(unitId).callsign} 이동 (${path.apCost} AP).`,
  );
  if (!watcher) {
    return { ok: true, state: arrived, path, interrupt: null, interruptedAt: null };
  }
  const interrupt = fireInterruptShot(arrived, watcher, mover, rng);
  return {
    ok: true,
    state: interrupt.stateAfterInterrupt,
    path,
    interrupt,
    interruptedAt: { x: mover.x, y: mover.y },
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

export function getRotatedDirection(facing: Direction, delta: RotationStep): Direction {
  const count = CLOCKWISE_DIRECTIONS.length;
  const index = (CLOCKWISE_DIRECTIONS.indexOf(facing) + delta + count) % count;
  return CLOCKWISE_DIRECTIONS[index] ?? facing;
}

export function turnUnit(state: BattleState, unitId: MercId, direction: Direction): ActionResult {
  const acting = findActingUnit(state, unitId);
  if (!acting.ok) {
    return acting;
  }
  const { unit } = acting;
  if (unit.facing === direction) {
    return { ok: true, state };
  }
  if (unit.ap < TURN_AP_COST) {
    return reject(state, 'insufficient_ap');
  }
  const turned = replaceUnit(state, { ...unit, facing: direction, ap: unit.ap - TURN_AP_COST });
  return { ok: true, state: appendLog(turned, `${getMercProfile(unitId).callsign} 방향 전환 (${direction}).`) };
}

export function rotateUnitFacing(
  state: BattleState,
  delta: RotationStep,
  unitId: MercId = state.activeUnitId,
): ActionResult {
  const unit = getUnit(state, unitId);
  return unit ? turnUnit(state, unitId, getRotatedDirection(unit.facing, delta)) : reject(state, 'unknown_unit');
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
  const watcher = findInterruptWatcher(state, attacker, getInterruptPriority(attacker));
  const interrupt = watcher ? fireInterruptShot(state, watcher, attacker, rng) : null;
  if (interrupt?.resolution.targetSoaked) {
    return {
      ok: true,
      state: interrupt.stateAfterInterrupt,
      preview,
      resolution: null,
      interrupt,
      cancelledByInterrupt: true,
    };
  }
  const shot = applyShot(interrupt?.stateAfterInterrupt ?? state, attackerId, targetId, rng);
  return { ok: true, ...shot, interrupt, cancelledByInterrupt: false };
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

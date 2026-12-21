import type { MercId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import {
  calculateShotPreview,
  canHoldInterrupt,
  getDirectionalCover,
  getGridDistance,
  getWatchZoneTiles,
  hasLineOfSight,
  isInForwardArc,
  type CoverState,
} from './combat';
import { getFacingDirection, type GridPoint } from './iso';
import { findReachablePaths } from './pathfinding';
import { getMercProfile } from './roster';
import {
  getLivingUnits,
  getUnit,
  isOnInterruptWatch,
  STANCE_AP_COST,
  TURN_AP_COST,
  type BattleState,
  type BattleUnit,
} from './state';

export type RivalAction =
  | { type: 'select' }
  | { type: 'move'; destination: GridPoint }
  | { type: 'crouch' }
  | { type: 'turn'; direction: Direction }
  | { type: 'shoot'; targetId: MercId };

interface Volley {
  targetIds: MercId[];
  apCost: number;
  value: number;
}

interface WatchThreat {
  watcher: Readonly<BattleUnit>;
  guardedTiles: ReadonlySet<string>;
}

interface ScoredPlan {
  actions: RivalAction[];
  score: number;
}

const HOLD_FIRE: Readonly<Volley> = { targetIds: [], apCost: 0, value: 0 };
const KNOCKOUT_VALUE = 30;
const EXPOSURE_WEIGHT = 0.35;
const RANGE_GAP_WEIGHT = 6;
const BLOCKED_SIGHT_GAP = 2;
const CROUCH_READINESS_VALUE = 1;
const INTERRUPT_RISK_WEIGHT = 0.35;
const HELD_INTERRUPT_VALUE = 11;
const CAUTIOUS_TURNS = 6;
const TRAVEL_AP_WEIGHT = 0.05;
const COVER_VALUES: Readonly<Record<CoverState, number>> = { none: 0, half: 2, full: 4 };

function scoreVolley(hitChance: number, damage: number, dryness: number, shots: number): number {
  const hitRate = hitChance / 100;
  let combinations = 1;
  let value = 0;
  for (let hits = 0; hits <= shots; hits += 1) {
    const probability = combinations * hitRate ** hits * (1 - hitRate) ** (shots - hits);
    const soaksTarget = hits * damage >= dryness;
    value += probability * (Math.min(hits * damage, dryness) + (soaksTarget ? KNOCKOUT_VALUE : 0));
    combinations = (combinations * (shots - hits)) / (hits + 1);
  }
  return value;
}

function listVolleys(state: BattleState, shooter: Readonly<BattleUnit>, targets: readonly BattleUnit[]): Volley[] {
  return targets
    .map((target) => ({ target, preview: calculateShotPreview(state.map, shooter, target) }))
    .filter(({ preview }) => preview.canShoot)
    .map(({ target, preview }) => ({
      target,
      preview,
      valueOf: (shots: number) => scoreVolley(preview.hitChance, preview.damage, target.dryness, shots),
    }))
    .sort((first, second) => second.valueOf(1) - first.valueOf(1))
    .reduce<Volley[]>(
      (volleys, { target, preview, valueOf }) =>
        volleys.flatMap((volley) => {
          const maxShots = Math.floor((shooter.ap - volley.apCost) / preview.apCost);
          return Array.from({ length: maxShots + 1 }, (_, shots) => ({
            targetIds: [...volley.targetIds, ...Array.from({ length: shots }, () => target.id)],
            apCost: volley.apCost + preview.apCost * shots,
            value: volley.value + valueOf(shots),
          }));
        }),
      [HOLD_FIRE],
    );
}

function scoreExposure(state: BattleState, unit: Readonly<BattleUnit>, threats: readonly BattleUnit[]): number {
  return threats.reduce((total, threat) => {
    const refreshedThreat = { ...threat, ap: getMercProfile(threat.id).maxAp };
    const preview = calculateShotPreview(state.map, refreshedThreat, unit);
    return total + (preview.hitChance / 100) * preview.damage;
  }, 0);
}

function toTileKey({ x, y }: Readonly<GridPoint>): string {
  return `${x},${y}`;
}

function listWatchThreats(state: BattleState, targets: readonly BattleUnit[]): WatchThreat[] {
  return targets
    .filter((target) => isOnInterruptWatch(state, target.id))
    .map((watcher) => ({
      watcher,
      guardedTiles: new Set(getWatchZoneTiles(state.map, watcher).map(toTileKey)),
    }));
}

function scoreInterruptRisk(
  state: BattleState,
  unit: Readonly<BattleUnit>,
  steps: readonly GridPoint[],
  threats: readonly WatchThreat[],
): number {
  for (const { x, y } of steps) {
    const exposed: BattleUnit = { ...unit, x, y, stance: 'stand' };
    const risks = threats
      .filter(({ guardedTiles }) => guardedTiles.has(toTileKey(exposed)))
      .map(({ watcher }) => calculateShotPreview(state.map, watcher, exposed))
      .filter((preview) => preview.canShoot)
      .map((preview) => scoreVolley(preview.hitChance, preview.damage, unit.dryness, 1));
    if (risks.length > 0) {
      return Math.max(...risks);
    }
  }
  return 0;
}

function measureRangeGap(state: BattleState, unit: Readonly<BattleUnit>, targets: readonly BattleUnit[]): number {
  const { optimalRange } = getMercProfile(unit.id);
  return Math.min(
    ...targets.map(
      (target) =>
        Math.max(0, getGridDistance(unit, target) - optimalRange) +
        (hasLineOfSight(state.map, unit, target) ? 0 : BLOCKED_SIGHT_GAP),
    ),
  );
}

function getCaution(turn: number): number {
  return Math.max(0, 1 - (turn - 1) / CAUTIOUS_TURNS);
}

function findNearestTarget(
  unit: Readonly<GridPoint>,
  targets: readonly Readonly<BattleUnit>[],
): Readonly<BattleUnit> | null {
  return targets.reduce<Readonly<BattleUnit> | null>(
    (nearest, target) =>
      !nearest || getGridDistance(unit, target) < getGridDistance(unit, nearest) ? target : nearest,
    null,
  );
}

function canTurnAndHold(unit: Readonly<BattleUnit>): boolean {
  return unit.ap >= getMercProfile(unit.id).shootAp + TURN_AP_COST;
}

function planWatchTurn(unit: Readonly<BattleUnit>, targets: readonly BattleUnit[]): RivalAction[] {
  const nearest = findNearestTarget(unit, targets);
  if (!nearest || !canTurnAndHold(unit) || isInForwardArc(unit, nearest)) {
    return [];
  }
  const direction = getFacingDirection(unit, nearest);
  return direction ? [{ type: 'turn', direction }] : [];
}

function canCoverNearestTarget(unit: Readonly<BattleUnit>, targets: readonly BattleUnit[]): boolean {
  const nearest = findNearestTarget(unit, targets);
  return nearest !== null && (isInForwardArc(unit, nearest) || canTurnAndHold(unit));
}

function scoreHeldInterrupt(unit: Readonly<BattleUnit>, targets: readonly BattleUnit[]): number {
  const { maxRange } = getMercProfile(unit.id);
  const expectsContact = targets.some(
    (target) => getGridDistance(unit, target) <= maxRange + getMercProfile(target.id).maxAp / 2,
  );
  return expectsContact && canHoldInterrupt(unit) && canCoverNearestTarget(unit, targets) ? HELD_INTERRUPT_VALUE : 0;
}

function scorePosition(state: BattleState, unit: Readonly<BattleUnit>, targets: readonly BattleUnit[]): number {
  const coverValue = targets.reduce(
    (total, target) => total + COVER_VALUES[getDirectionalCover(state.map, target, unit)],
    0,
  );
  return (
    coverValue +
    (unit.stance === 'crouch' ? CROUCH_READINESS_VALUE : 0) -
    scoreExposure(state, unit, targets) * EXPOSURE_WEIGHT -
    measureRangeGap(state, unit, targets) * RANGE_GAP_WEIGHT
  );
}

function listStanceOptions(unit: Readonly<BattleUnit>): { unit: Readonly<BattleUnit>; actions: RivalAction[] }[] {
  const unchanged = { unit, actions: [] };
  if (unit.stance === 'crouch' || unit.ap < STANCE_AP_COST) {
    return [unchanged];
  }
  const crouched: BattleUnit = { ...unit, stance: 'crouch', ap: unit.ap - STANCE_AP_COST };
  return [unchanged, { unit: crouched, actions: [{ type: 'crouch' }] }];
}

function createShotActions(volley: Volley): RivalAction[] {
  return volley.targetIds.map((targetId) => ({ type: 'shoot', targetId }));
}

function listScoredPlans(
  state: BattleState,
  unit: Readonly<BattleUnit>,
  targets: readonly BattleUnit[],
): ScoredPlan[] {
  const openingVolleys = listVolleys(state, unit, targets);
  const caution = getCaution(state.turn);
  const threats = listWatchThreats(state, targets);
  const paths = [{ steps: [], apCost: 0 }, ...findReachablePaths(state.map, unit, unit.ap, state.units)];
  return paths.flatMap(({ steps, apCost }) => {
    const { x, y } = steps.at(-1) ?? unit;
    const facing = getFacingDirection(steps.at(-2) ?? unit, { x, y }) ?? unit.facing;
    const interruptRisk = scoreInterruptRisk(state, unit, steps, threats) * INTERRUPT_RISK_WEIGHT * caution;
    const travelCost = apCost * TRAVEL_AP_WEIGHT + interruptRisk;
    const moves = apCost > 0;
    const moveActions: RivalAction[] = moves ? [{ type: 'move', destination: { x, y } }] : [];
    return openingVolleys
      .filter((opening) => apCost + opening.apCost <= unit.ap)
      .flatMap((opening) => {
        const arrived: BattleUnit = {
          ...unit,
          x,
          y,
          facing,
          ap: unit.ap - apCost - opening.apCost,
          stance: moves ? 'stand' : unit.stance,
        };
        return listStanceOptions(arrived).flatMap((settled) => {
          const positionValue = scorePosition(state, settled.unit, targets) - travelCost;
          const closingVolleys = opening.apCost > 0 ? [HOLD_FIRE] : listVolleys(state, settled.unit, targets);
          const heldValue = opening.apCost === 0 ? scoreHeldInterrupt(settled.unit, targets) * caution : 0;
          return closingVolleys.map((closing) => ({
            actions: [
              ...createShotActions(opening),
              ...moveActions,
              ...settled.actions,
              ...createShotActions(closing),
            ],
            score: positionValue + opening.value + closing.value + (closing.apCost === 0 ? heldValue : 0),
          }));
        });
      });
  });
}

export function planRivalUnitActions(state: BattleState, unitId: MercId): RivalAction[] {
  const unit = getUnit(state, unitId);
  const targets = getLivingUnits(state, 'ally');
  const canAct = state.phase === 'rival' && state.outcome === 'ongoing' && unit?.team === 'rival' && !unit.soaked;
  if (!unit || !canAct || targets.length === 0) {
    return [];
  }
  const best = listScoredPlans(state, unit, targets).reduce<ScoredPlan>(
    (leader, plan) => (plan.score > leader.score ? plan : leader),
    { actions: [], score: Number.NEGATIVE_INFINITY },
  );
  const actions = best.actions.length > 0 ? best.actions : planWatchTurn(unit, targets);
  const needsSelection = actions.length > 0 && state.activeUnitId !== unitId;
  return needsSelection ? [{ type: 'select' }, ...actions] : actions;
}

export function chooseNextRivalAction(state: BattleState, unitId: MercId): RivalAction | null {
  return planRivalUnitActions(state, unitId)[0] ?? null;
}

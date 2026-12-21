import type { MercId } from '../assets/manifest';
import type { Direction } from '../assets/spriteRenderer';
import { chooseNextRivalAction, type RivalAction } from './ai';
import { calculateShotPreview, getWatchZoneTiles, type Rng, type ShotResolution } from './combat';
import { getCursorCss, resolveBattleCursor, type CursorHover } from './cursors';
import { getFacingDirection, gridToScreen, isInsideGrid, screenToGrid, type GridPoint, type ScreenPoint } from './iso';
import { getTileAt } from './mapData';
import { describeApShortage, describeMoveDenial, describeShotDenial, NO_TARGET_NOTICE } from './notices';
import { findPath, type ReachableTile } from './pathfinding';
import {
  clampCameraCenter,
  clientToLogical,
  getCameraOrigin,
  getChestPoint,
  getMuzzlePoint,
  getUnitPose,
  pickUnitAt,
  renderBattle,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  type BattleEffect,
  type BattleScene,
  type InteractionMode,
  type RendererAssets,
  type TurnPreview,
  type TutorialMarker,
  type UnitMotion,
} from './renderer';
import { getMercProfile } from './roster';
import { SILENT_SOUND_ENGINE, type SoundEngine } from './sound';
import {
  endTurn,
  fireWaterGun,
  getActiveUnit,
  getLivingUnits,
  getReachableTiles,
  getRotatedDirection,
  getUnit,
  isOnInterruptWatch,
  moveUnit,
  rotateUnitFacing,
  selectAlly,
  selectUnit,
  toggleUnitStance,
  TURN_AP_COST,
  turnUnit,
  type ActionResult,
  type BattleState,
  type BattleUnit,
  type InterruptEvent,
  type RotationStep,
} from './state';

const STEP_MS = 190;
const RIVAL_PACE_MS = 380;
const SHOT_WINDUP_MS = 220;
const STREAM_LINGER_MS = 160;
const SHOT_RECOVERY_MS = 420;
const SOAKED_MS = 800;
const SPLASH_MS = 340;
const TEXT_MS = 1100;
const CAMERA_EASE_MS = 140;
const CAMERA_PAN_PER_MS = 0.32;
const RETICLE_MS = 420;
const INTERRUPT_LOCK_MS = 520;
const INTERRUPT_TEXT_OFFSET_Y = -92;
const DRAG_THRESHOLD = 7;
const LARGE_CANVAS_WIDTH = 900;
const UNIT_NOTICE_OFFSET_Y = -92;
const GROUND_NOTICE_OFFSET_Y = -26;
const MISS_OVERSHOOT = 0.7;
const TEXT_COLORS = { hit: '#5cecff', miss: '#ffffff', soaked: '#ffc04d', denied: '#ff7a6b', interrupt: '#ffd23f' } as const;
const PAN_KEYS: Readonly<Record<string, ScreenPoint>> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export interface BattleSnapshot {
  state: BattleState;
  mode: InteractionMode;
  busy: boolean;
}

export interface BattleControllerOptions {
  canvas: HTMLCanvasElement;
  assets: RendererAssets;
  battle: BattleState;
  sound?: SoundEngine;
  rng?: Rng;
  onChange?: (snapshot: BattleSnapshot) => void;
  onFinish?: (state: BattleState) => void;
}

export interface BattleController {
  getSnapshot(): BattleSnapshot;
  selectAlly(unitId: MercId): void;
  cycleAlly(): void;
  setMode(mode: InteractionMode): void;
  cycleMode(): void;
  inspectRival(unitId: MercId | null): void;
  focusRival(unitId: MercId): void;
  toggleStance(): void;
  toggleTurnMode(): void;
  turnActiveUnit(direction: Direction): void;
  rotateActiveUnit(delta: RotationStep): void;
  endPlayerTurn(): void;
  setInputPaused(paused: boolean): void;
  setTutorialMarker(marker: TutorialMarker | null): void;
  destroy(): void;
}

interface PointerDrag {
  button: number;
  start: ScreenPoint;
  last: ScreenPoint;
  moved: boolean;
}

interface HoverTarget {
  unit: Readonly<BattleUnit> | null;
  tile: GridPoint | null;
}

export function createBattleController(options: BattleControllerOptions): BattleController {
  const { canvas, assets } = options;
  const sound = options.sound ?? SILENT_SOUND_ENGINE;
  canvas.width = VIEW_WIDTH;
  canvas.height = VIEW_HEIGHT;
  const maybeContext = canvas.getContext('2d');
  if (!maybeContext) {
    throw new Error('Canvas 2D is not available.');
  }
  const context = maybeContext;
  const listeners = new AbortController();
  const motions = new Map<MercId, UnitMotion>();
  const heldPanKeys = new Set<string>();
  let state = options.battle;
  let mode: InteractionMode = 'move';
  let busy = false;
  let inputPaused = false;
  let now = performance.now();
  let frameRequest = 0;
  let effects: BattleEffect[] = [];
  let waiters: { dueAt: number; resume: () => void }[] = [];
  let pointer: ScreenPoint | null = null;
  let drag: PointerDrag | null = null;
  let inspectedRivalId: MercId | null = null;
  let lockedRivalId: MercId | null = null;
  let tutorialMarker: TutorialMarker | null = null;
  let cursorCss = '';
  let reachableCache: { state: BattleState; tiles: ReachableTile[] } | null = null;
  let cameraCenter = clampCameraCenter(gridToScreen(getActiveUnit(state).x, getActiveUnit(state).y));
  let cameraFocus: (() => ScreenPoint) | null = null;

  const getSnapshot = (): BattleSnapshot => ({ state, mode, busy });
  const notify = (): void => options.onChange?.(getSnapshot());
  const commit = (next: BattleState): void => {
    state = next;
    notify();
  };
  const wait = (durationMs: number): Promise<void> =>
    new Promise((resume) => {
      waiters.push({ dueAt: now + durationMs, resume });
    });
  const canCommand = (): boolean => !busy && state.phase === 'player' && state.outcome === 'ongoing';

  const focusOnUnit = (unitId: MercId): void => {
    cameraFocus = () => {
      const unit = getUnit(state, unitId);
      const pose = unit ? getUnitPose(unit, motions.get(unitId), now) : null;
      return pose ? gridToScreen(pose.x, pose.y) : cameraCenter;
    };
  };

  const focusBetween = (first: Readonly<GridPoint>, second: Readonly<GridPoint>): void => {
    const center = gridToScreen((first.x + second.x) / 2, (first.y + second.y) / 2);
    cameraFocus = () => center;
  };

  const playShot = async (
    attackerId: MercId,
    targetId: MercId,
    resolution: Readonly<ShotResolution>,
    stateAtImpact: BattleState,
  ): Promise<void> => {
    const attacker = getUnit(state, attackerId);
    const target = getUnit(state, targetId);
    if (!attacker || !target) {
      throw new Error('Shot participants are missing.');
    }
    const { hit, damageDealt, targetSoaked } = resolution;
    const facing = getFacingDirection(attacker, target) ?? attacker.facing;
    const targetFoot = gridToScreen(target.x, target.y);
    const chest = getChestPoint(target);
    const away = { x: Math.sign(target.x - attacker.x), y: Math.sign(target.y - attacker.y) };
    const impact = hit
      ? chest
      : gridToScreen(target.x + away.x * MISS_OVERSHOOT, target.y + away.y * MISS_OVERSHOOT);
    const muzzle = getMuzzlePoint(attacker, facing);
    const travelMs = 120 + Math.hypot(impact.x - muzzle.x, impact.y - muzzle.y) * 0.9;

    focusBetween(attacker, target);
    motions.set(attackerId, { kind: 'action', animation: 'shoot', facing, startedAt: now });
    await wait(SHOT_WINDUP_MS);
    sound.play('shoot', { mercId: attackerId });
    effects.push({
      kind: 'stream',
      from: muzzle,
      to: impact,
      startedAt: now,
      travelMs,
      durationMs: travelMs * 2 + STREAM_LINGER_MS,
    });
    await wait(travelMs);
    commit(stateAtImpact);
    sound.play(hit ? 'splashHit' : 'splashMiss');
    if (targetSoaked) {
      sound.play('soaked');
      motions.set(targetId, { kind: 'action', animation: 'soaked', facing: target.facing, startedAt: now });
    }
    const textPoint = { x: targetFoot.x, y: targetFoot.y - 62 };
    effects.push(
      { kind: 'splash', at: impact, startedAt: now, durationMs: SPLASH_MS },
      {
        kind: 'text',
        at: textPoint,
        text: hit ? `SPLASH -${damageDealt}` : 'MISS!',
        color: hit ? TEXT_COLORS.hit : TEXT_COLORS.miss,
        startedAt: now,
        durationMs: TEXT_MS,
      },
    );
    if (targetSoaked) {
      effects.push({
        kind: 'text',
        at: { x: textPoint.x, y: textPoint.y + 22 },
        text: 'SOAKED!',
        color: TEXT_COLORS.soaked,
        startedAt: now + SHOT_RECOVERY_MS / 2,
        durationMs: TEXT_MS,
      });
    }
    await wait(SHOT_RECOVERY_MS);
    motions.delete(attackerId);
    if (targetSoaked) {
      await wait(SOAKED_MS);
      motions.delete(targetId);
    }
  };

  const playInterrupt = async (interrupt: Readonly<InterruptEvent>): Promise<void> => {
    const { watcherId, targetId, resolution, stateAfterInterrupt } = interrupt;
    const watcher = getUnit(state, watcherId);
    const target = getUnit(state, targetId);
    if (!watcher || !target) {
      throw new Error('Interrupt participants are missing.');
    }
    const watcherFoot = gridToScreen(watcher.x, watcher.y);
    focusBetween(watcher, target);
    pushReticle(target, false);
    sound.play('interrupt');
    effects.push({
      kind: 'text',
      at: { x: watcherFoot.x, y: watcherFoot.y + INTERRUPT_TEXT_OFFSET_Y },
      text: 'INTERRUPT!',
      color: TEXT_COLORS.interrupt,
      startedAt: now,
      durationMs: TEXT_MS,
    });
    await wait(INTERRUPT_LOCK_MS);
    await playShot(watcherId, targetId, resolution, stateAfterInterrupt);
    if (resolution.targetSoaked && state.phase === 'player' && state.outcome === 'ongoing') {
      mode = 'move';
      focusOnUnit(state.activeUnitId);
    }
  };

  const animateMove = async (unitId: MercId, destination: Readonly<GridPoint>): Promise<boolean> => {
    const start = getUnit(state, unitId);
    const result = moveUnit(state, unitId, destination, options.rng);
    if (!start || !result.ok) {
      return false;
    }
    motions.set(unitId, {
      kind: 'walk',
      route: [{ x: start.x, y: start.y }, ...result.path.steps],
      startedAt: now,
      stepMs: STEP_MS,
    });
    focusOnUnit(unitId);
    commit(result.interrupt?.stateBeforeInterrupt ?? result.state);
    for (const step of result.path.steps) {
      sound.play(getTileAt(state.map, step.x, step.y) === 'tile_water' ? 'stepWater' : 'stepDry');
      await wait(STEP_MS);
    }
    motions.delete(unitId);
    if (result.interrupt) {
      await playInterrupt(result.interrupt);
    }
    return true;
  };

  const animateShot = async (attackerId: MercId, targetId: MercId): Promise<boolean> => {
    const result = fireWaterGun(state, attackerId, targetId, options.rng);
    if (!result.ok) {
      return false;
    }
    if (result.interrupt) {
      await playInterrupt(result.interrupt);
    }
    if (!result.cancelledByInterrupt) {
      await playShot(attackerId, targetId, result.resolution, result.state);
    }
    return true;
  };

  const playRivalAction = async (unitId: MercId, action: RivalAction): Promise<boolean> => {
    switch (action.type) {
      case 'select': {
        const result = selectUnit(state, unitId);
        commit(result.state);
        return result.ok;
      }
      case 'crouch': {
        const result = toggleUnitStance(state, unitId);
        if (result.ok) {
          sound.play('stance');
        }
        commit(result.state);
        return result.ok;
      }
      case 'turn': {
        const result = turnUnit(state, unitId, action.direction);
        commit(result.state);
        return result.ok;
      }
      case 'move':
        return animateMove(unitId, action.destination);
      case 'shoot':
        return animateShot(unitId, action.targetId);
    }
  };

  const playRivalTurn = async (): Promise<void> => {
    for (const { id } of getLivingUnits(state, 'rival')) {
      focusOnUnit(id);
      await wait(RIVAL_PACE_MS);
      let action = chooseNextRivalAction(state, id);
      while (action && (await playRivalAction(id, action))) {
        if (state.outcome !== 'ongoing') {
          return;
        }
        if (action.type !== 'select') {
          await wait(RIVAL_PACE_MS);
        }
        action = chooseNextRivalAction(state, id);
      }
    }
    commit(endTurn(state).state);
    sound.play('turnPlayer');
    focusOnUnit(state.activeUnitId);
  };

  const runExclusive = async (sequence: () => Promise<unknown>): Promise<void> => {
    if (!canCommand()) {
      return;
    }
    busy = true;
    inspectedRivalId = null;
    lockedRivalId = null;
    notify();
    try {
      await sequence();
    } catch (error) {
      console.error(error);
    } finally {
      busy = false;
      if (state.outcome !== 'ongoing') {
        mode = 'move';
      }
      notify();
    }
    if (state.outcome !== 'ongoing') {
      options.onFinish?.(state);
    }
  };

  const setMode = (next: InteractionMode): void => {
    if (canCommand() && mode !== next) {
      mode = next;
      lockedRivalId = null;
      sound.play('uiMode');
      notify();
    }
  };

  const pushNotice = (at: ScreenPoint, text: string): void => {
    effects = effects.filter((effect) => effect.kind !== 'text' || !effect.notice);
    effects.push({ kind: 'text', at, text, color: TEXT_COLORS.denied, startedAt: now, durationMs: TEXT_MS, notice: true });
  };

  const pushReticle = (target: Readonly<GridPoint>, blocked: boolean): void => {
    effects = effects.filter((effect) => effect.kind !== 'reticle');
    effects.push({ kind: 'reticle', at: gridToScreen(target.x, target.y), blocked, startedAt: now, durationMs: RETICLE_MS });
  };

  const pushUnitNotice = (unit: Readonly<GridPoint>, text: string): void => {
    const foot = gridToScreen(unit.x, unit.y);
    pushNotice({ x: foot.x, y: foot.y + UNIT_NOTICE_OFFSET_Y }, text);
  };

  const canAffordShot = (): boolean => {
    const active = getActiveUnit(state);
    return active.ap >= getMercProfile(active.id).shootAp;
  };

  const cycleMode = (): void => {
    if (!canCommand()) {
      return;
    }
    setMode(mode === 'move' ? 'shoot' : 'move');
    if (mode === 'shoot' && !canAffordShot()) {
      const active = getActiveUnit(state);
      sound.play('uiDenied');
      pushUnitNotice(active, describeApShortage(getMercProfile(active.id).shootAp));
    }
  };

  const denyTurn = (): void => {
    sound.play('uiDenied');
    pushUnitNotice(getActiveUnit(state), describeApShortage(TURN_AP_COST));
  };

  const applyTurn = (turn: () => ActionResult): void => {
    if (!canCommand()) {
      return;
    }
    const result = turn();
    if (mode === 'turn') {
      mode = 'move';
    }
    if (result.ok) {
      sound.play('uiClick');
    } else {
      denyTurn();
    }
    commit(result.state);
  };

  const turnActiveUnit = (direction: Direction): void =>
    applyTurn(() => turnUnit(state, state.activeUnitId, direction));

  const rotateActiveUnit = (delta: RotationStep): void => applyTurn(() => rotateUnitFacing(state, delta));

  const toggleTurnMode = (): void => {
    if (!canCommand()) {
      return;
    }
    if (mode !== 'turn' && getActiveUnit(state).ap < TURN_AP_COST) {
      denyTurn();
      return;
    }
    setMode(mode === 'turn' ? 'move' : 'turn');
  };

  const engageRival = (rival: Readonly<BattleUnit>): void => {
    const preview = calculateShotPreview(state.map, getActiveUnit(state), rival);
    pushReticle(rival, !preview.canShoot);
    if (preview.reason === null) {
      void runExclusive(() => animateShot(state.activeUnitId, rival.id));
    } else {
      sound.play('uiDenied');
      pushUnitNotice(rival, describeShotDenial(preview.reason, preview));
    }
  };

  const inspectRival = (unitId: MercId | null): void => {
    inspectedRivalId = unitId;
  };

  const focusRival = (unitId: MercId): void => {
    const rival = getUnit(state, unitId);
    if (!canCommand() || !rival || rival.team !== 'rival' || rival.soaked) {
      return;
    }
    setMode('shoot');
    lockedRivalId = unitId;
    sound.play('uiSelect');
    focusOnUnit(unitId);
    pushReticle(rival, !calculateShotPreview(state.map, getActiveUnit(state), rival).canShoot);
  };

  const chooseAlly = (unitId: MercId): void => {
    if (!canCommand()) {
      return;
    }
    const result = selectAlly(state, unitId);
    if (result.ok) {
      mode = 'move';
      lockedRivalId = null;
      sound.play('uiSelect');
      focusOnUnit(unitId);
      commit(result.state);
    }
  };

  const cycleAlly = (): void => {
    const allies = getLivingUnits(state, 'ally');
    const activeIndex = allies.findIndex((unit) => unit.id === state.activeUnitId);
    const next = allies[(activeIndex + 1) % allies.length];
    if (next) {
      chooseAlly(next.id);
    }
  };

  const toggleStance = (): void => {
    const result = canCommand() ? toggleUnitStance(state) : null;
    if (result?.ok) {
      sound.play('stance');
      commit(result.state);
    }
  };

  const endPlayerTurn = (): void => {
    void runExclusive(async () => {
      mode = 'move';
      sound.play('turnRival');
      commit(endTurn(state).state);
      await playRivalTurn();
    });
  };

  const getHoverTarget = (): HoverTarget => {
    if (!pointer || drag?.moved) {
      return { unit: null, tile: null };
    }
    const origin = getCameraOrigin(cameraCenter);
    const tile = screenToGrid(pointer.x, pointer.y, origin);
    const picked = pickUnitAt(state, pointer, origin);
    return {
      unit: picked?.id === state.activeUnitId ? null : picked,
      tile: isInsideGrid(tile.x, tile.y, state.map.size) ? tile : null,
    };
  };

  const getReachable = (): ReachableTile[] => {
    if (reachableCache?.state !== state) {
      reachableCache = { state, tiles: getReachableTiles(state) };
    }
    return reachableCache.tiles;
  };

  const isReachable = (tile: Readonly<GridPoint> | null): tile is GridPoint =>
    tile !== null && getReachable().some(({ x, y }) => x === tile.x && y === tile.y);

  const getFocusedRival = (hovered: Readonly<BattleUnit> | null): Readonly<BattleUnit> | null => {
    if (hovered) {
      return hovered.team === 'rival' ? hovered : null;
    }
    const focusedId = inspectedRivalId ?? lockedRivalId;
    const rival = focusedId ? getUnit(state, focusedId) : null;
    return rival && !rival.soaked ? rival : null;
  };

  const refuseGroundClick = (point: Readonly<ScreenPoint>, tile: Readonly<GridPoint> | null): void => {
    const origin = getCameraOrigin(cameraCenter);
    sound.play('uiDenied');
    pushNotice(
      { x: point.x - origin.x, y: point.y - origin.y + GROUND_NOTICE_OFFSET_Y },
      mode === 'shoot' ? NO_TARGET_NOTICE : describeMoveDenial(state, tile),
    );
  };

  const getTurnTile = (): GridPoint | null => {
    if (!pointer || drag?.moved) {
      return null;
    }
    return pickUnitAt(state, pointer, getCameraOrigin(cameraCenter)) ?? getHoverTarget().tile;
  };

  const getTurnFacing = (tile: Readonly<GridPoint>): Direction => {
    const active = getActiveUnit(state);
    return getFacingDirection(active, tile) ?? getRotatedDirection(active.facing, 1);
  };

  const describeTurnPreview = (): TurnPreview | null => {
    if (!canCommand() || mode !== 'turn' || inspectedRivalId) {
      return null;
    }
    const active = getActiveUnit(state);
    const tile = getTurnTile();
    const facing = tile ? getTurnFacing(tile) : active.facing;
    return { x: active.x, y: active.y, facing, zone: getWatchZoneTiles(state.map, active, facing) };
  };

  const handleClick = (): void => {
    if (!canCommand()) {
      return;
    }
    const turnTile = mode === 'turn' ? getTurnTile() : null;
    if (turnTile) {
      turnActiveUnit(getTurnFacing(turnTile));
      return;
    }
    const { unit, tile } = getHoverTarget();
    if (unit?.team === 'ally') {
      chooseAlly(unit.id);
    } else if (unit) {
      engageRival(unit);
    } else if (mode === 'move' && isReachable(tile)) {
      void runExclusive(() => animateMove(state.activeUnitId, tile));
    } else if (pointer) {
      refuseGroundClick(pointer, tile);
    }
  };

  const describeHover = ({ unit, tile }: HoverTarget): CursorHover => {
    if (unit?.team === 'ally') {
      return { kind: 'ally' };
    }
    return unit
      ? { kind: 'rival', canShoot: calculateShotPreview(state.map, getActiveUnit(state), unit).canShoot }
      : { kind: 'ground', reachable: isReachable(tile) };
  };

  const updateCursor = (): void => {
    const cursor = resolveBattleCursor({
      mode,
      locked: !canCommand(),
      dragging: drag !== null && (drag.moved || drag.button === 1),
      canAffordShot: canAffordShot(),
      hover: describeHover(getHoverTarget()),
    });
    const nextCss = getCursorCss(cursor, now);
    if (cursorCss !== nextCss) {
      cursorCss = nextCss;
      canvas.style.cursor = nextCss;
      canvas.dataset.cursor = cursor;
    }
  };

  const createScene = (): BattleScene => {
    const active = getActiveUnit(state);
    const interactive = canCommand();
    const { unit, tile } = interactive ? getHoverTarget() : { unit: null, tile: null };
    const reachable = interactive && mode === 'move' ? getReachable() : [];
    const reachesHover = !unit && mode === 'move' && interactive && isReachable(tile);
    const turnPreview = describeTurnPreview();
    const focusedRival = interactive && !turnPreview ? getFocusedRival(unit) : null;
    return {
      state,
      now,
      cameraCenter,
      motions,
      effects,
      reachable,
      hoverTile: unit ? { x: unit.x, y: unit.y } : tile,
      path: reachesHover ? findPath(state.map, active, tile, state.units, active.ap) : null,
      targets:
        interactive && mode === 'shoot'
          ? getLivingUnits(state, 'rival').map((rival) => ({
              x: rival.x,
              y: rival.y,
              canShoot: calculateShotPreview(state.map, active, rival).canShoot,
            }))
          : [],
      selectedAllyId: active.team === 'ally' && !active.soaked ? active.id : null,
      badge: focusedRival
        ? {
            x: focusedRival.x,
            y: focusedRival.y,
            preview: calculateShotPreview(state.map, active, focusedRival),
            maxRange: getMercProfile(active.id).maxRange,
          }
        : null,
      turnPreview,
      rivalWatchZone:
        focusedRival && isOnInterruptWatch(state, focusedRival.id) ? getWatchZoneTiles(state.map, focusedRival) : [],
      tutorialMarker: interactive ? tutorialMarker : null,
      textScale: canvas.clientWidth >= LARGE_CANVAS_WIDTH ? 1 : 2,
    };
  };

  const updateCamera = (deltaMs: number): void => {
    const pan = Array.from(heldPanKeys, (code) => PAN_KEYS[code] ?? { x: 0, y: 0 }).reduce(
      (total, step) => ({ x: total.x + step.x, y: total.y + step.y }),
      { x: 0, y: 0 },
    );
    if (pan.x !== 0 || pan.y !== 0) {
      cameraFocus = null;
      const distance = CAMERA_PAN_PER_MS * deltaMs;
      cameraCenter = clampCameraCenter({ x: cameraCenter.x + pan.x * distance, y: cameraCenter.y + pan.y * distance });
    } else if (cameraFocus) {
      const target = clampCameraCenter(cameraFocus());
      const ease = 1 - Math.exp(-deltaMs / CAMERA_EASE_MS);
      cameraCenter = {
        x: cameraCenter.x + (target.x - cameraCenter.x) * ease,
        y: cameraCenter.y + (target.y - cameraCenter.y) * ease,
      };
    }
  };

  const resumeDueWaiters = (): void => {
    const due = waiters.filter((waiter) => waiter.dueAt <= now);
    waiters = waiters.filter((waiter) => waiter.dueAt > now);
    due.forEach((waiter) => waiter.resume());
  };

  const runFrame = (timestamp: number): void => {
    const deltaMs = Math.max(0, timestamp - now);
    now = Math.max(now, timestamp);
    effects = effects.filter((effect) => now < effect.startedAt + effect.durationMs);
    updateCamera(deltaMs);
    updateCursor();
    renderBattle(context, assets, createScene());
    resumeDueWaiters();
    frameRequest = requestAnimationFrame(runFrame);
  };

  const readPointer = (event: PointerEvent): ScreenPoint =>
    clientToLogical(event.clientX, event.clientY, canvas.getBoundingClientRect());

  const handlePointerDown = (event: PointerEvent): void => {
    if (event.button > 1 || event.ctrlKey) {
      return;
    }
    pointer = readPointer(event);
    drag = { button: event.button, start: pointer, last: pointer, moved: false };
    canvas.setPointerCapture(event.pointerId);
    updateCursor();
  };

  const handlePointerMove = (event: PointerEvent): void => {
    pointer = readPointer(event);
    if (event.buttons === 0) {
      drag = null;
    }
    if (getHoverTarget().unit) {
      lockedRivalId = null;
    }
    if (!drag) {
      updateCursor();
      return;
    }
    if (!drag.moved && Math.hypot(pointer.x - drag.start.x, pointer.y - drag.start.y) > DRAG_THRESHOLD) {
      drag.moved = true;
      drag.last = pointer;
    }
    if (drag.moved) {
      cameraFocus = null;
      cameraCenter = clampCameraCenter({
        x: cameraCenter.x - (pointer.x - drag.last.x),
        y: cameraCenter.y - (pointer.y - drag.last.y),
      });
      drag.last = pointer;
    }
    updateCursor();
  };

  const handlePointerUp = (event: PointerEvent): void => {
    if (!drag) {
      return;
    }
    pointer = readPointer(event);
    const clicked = drag.button === 0 && event.button === 0 && !drag.moved;
    drag = null;
    if (clicked) {
      handleClick();
    }
    updateCursor();
  };

  const handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    if (!drag && !inputPaused) {
      cycleMode();
      updateCursor();
    }
  };

  const preventMiddleClickScroll = (event: MouseEvent): void => {
    if (event.button === 1) {
      event.preventDefault();
    }
  };

  const commandForKey = (event: KeyboardEvent): (() => void) | null => {
    if (event.code === 'Tab') {
      return event.shiftKey || state.outcome !== 'ongoing' ? null : cycleAlly;
    }
    if (event.code === 'Space') {
      return event.target instanceof HTMLButtonElement ? null : endPlayerTurn;
    }
    if (event.code === 'KeyC') {
      return toggleStance;
    }
    if (event.code === 'KeyL') {
      return toggleTurnMode;
    }
    if (event.code === 'KeyQ' || event.code === 'KeyE') {
      return () => rotateActiveUnit(event.code === 'KeyE' ? 1 : -1);
    }
    return event.code === 'Escape' ? () => setMode('move') : null;
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (inputPaused || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (PAN_KEYS[event.code]) {
      event.preventDefault();
      heldPanKeys.add(event.code);
      return;
    }
    const command = commandForKey(event);
    if (command) {
      event.preventDefault();
      if (!event.repeat) {
        command();
      }
    }
  };

  const setInputPaused = (paused: boolean): void => {
    inputPaused = paused;
    heldPanKeys.clear();
    inspectedRivalId = null;
    pointer = null;
    drag = null;
  };

  const { signal } = listeners;
  canvas.addEventListener('pointerdown', handlePointerDown, { signal });
  canvas.addEventListener('pointermove', handlePointerMove, { signal });
  canvas.addEventListener('pointerup', handlePointerUp, { signal });
  canvas.addEventListener('contextmenu', handleContextMenu, { signal });
  canvas.addEventListener('mousedown', preventMiddleClickScroll, { signal });
  canvas.addEventListener('pointercancel', () => (drag = null), { signal });
  canvas.addEventListener('pointerleave', () => (pointer = null), { signal });
  window.addEventListener('keydown', handleKeyDown, { signal });
  window.addEventListener('keyup', (event) => heldPanKeys.delete(event.code), { signal });
  window.addEventListener('blur', () => heldPanKeys.clear(), { signal });
  focusOnUnit(state.activeUnitId);
  frameRequest = requestAnimationFrame(runFrame);

  return {
    getSnapshot,
    selectAlly: chooseAlly,
    cycleAlly,
    setMode,
    cycleMode,
    inspectRival,
    focusRival,
    toggleStance,
    toggleTurnMode,
    turnActiveUnit,
    rotateActiveUnit,
    endPlayerTurn,
    setInputPaused,
    setTutorialMarker: (marker) => (tutorialMarker = marker),
    destroy: () => {
      listeners.abort();
      cancelAnimationFrame(frameRequest);
      waiters = [];
    },
  };
}

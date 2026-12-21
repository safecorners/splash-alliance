import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MERC_IDS, type AssetManifest, type MercId } from '../src/assets/manifest';
import { createBattleController, type BattleController } from '../src/game/battleController';
import { gridToScreen, type GridPoint, type ScreenPoint } from '../src/game/iso';
import { getCameraOrigin, VIEW_HEIGHT, VIEW_WIDTH, type BattleScene } from '../src/game/renderer';
import { buildSquadDraft } from '../src/game/roster';
import { createBattleState, getUnit, type BattleState, type BattleUnit } from '../src/game/state';

const PICK_FIRST_RIVALS = () => 0;
const rendered = vi.hoisted(() => ({ scenes: [] as unknown[] }));

vi.mock('../src/game/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/game/renderer')>()),
  renderBattle: (_context: unknown, _assets: unknown, scene: unknown) => rendered.scenes.push(scene),
}));

class FakeCanvas extends EventTarget {
  width = 0;
  height = 0;
  clientWidth = VIEW_WIDTH;
  style = { cursor: '' };
  dataset: Record<string, string> = {};
  getContext = () => ({});
  setPointerCapture = () => undefined;
  getBoundingClientRect = () => ({ left: 0, top: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT });
}

let canvas: FakeCanvas;
let controller: BattleController;
let clock = 0;
let nextFrame: FrameRequestCallback | null = null;

function advance(durationMs: number): void {
  const end = clock + durationMs;
  while (clock < end) {
    clock = Math.min(end, clock + 16);
    const frame = nextFrame;
    nextFrame = null;
    frame?.(clock);
  }
}

function lastScene(): BattleScene {
  return rendered.scenes.at(-1) as BattleScene;
}

function dispatch(type: string, init: Partial<PointerEvent>): Event {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    button: 0,
    buttons: 0,
    ctrlKey: false,
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    ...init,
  });
  canvas.dispatchEvent(event);
  return event;
}

function pointAt(tile: Readonly<GridPoint>): ScreenPoint {
  return gridToScreen(tile.x, tile.y, getCameraOrigin(lastScene().cameraCenter));
}

function hover(tile: Readonly<GridPoint>): void {
  const { x, y } = pointAt(tile);
  dispatch('pointermove', { clientX: x, clientY: y });
}

function click(tile: Readonly<GridPoint>): void {
  const { x, y } = pointAt(tile);
  dispatch('pointermove', { clientX: x, clientY: y });
  dispatch('pointerdown', { clientX: x, clientY: y, buttons: 1 });
  dispatch('pointerup', { clientX: x, clientY: y });
}

function start(patches: Partial<Record<MercId, Partial<BattleUnit>>> = {}): BattleState {
  const base = createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS));
  const battle = { ...base, units: base.units.map((unit) => ({ ...unit, ...patches[unit.id] })) };
  controller = createBattleController({
    canvas: canvas as unknown as HTMLCanvasElement,
    assets: { manifest: {} as AssetManifest, images: new Map() },
    battle,
  });
  advance(1200);
  return battle;
}

function noticeTexts(): string[] {
  return lastScene().effects.flatMap((effect) => (effect.kind === 'text' && effect.notice ? [effect.text] : []));
}

beforeEach(() => {
  clock = 0;
  nextFrame = null;
  rendered.scenes.length = 0;
  canvas = new FakeCanvas();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('performance', { now: () => clock });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    nextFrame = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(() => {
  controller.destroy();
  vi.unstubAllGlobals();
});

async function advanceAsync(durationMs: number): Promise<void> {
  for (let elapsed = 0; elapsed < durationMs; elapsed += 16) {
    advance(16);
    for (let tick = 0; tick < 6; tick += 1) {
      await Promise.resolve();
    }
  }
}

async function advanceUntil(condition: () => boolean): Promise<void> {
  for (let frame = 0; frame < 600 && !condition(); frame += 1) {
    await advanceAsync(16);
  }
  expect(condition()).toBe(true);
}

function hasText(text: string): boolean {
  return lastScene().effects.some((effect) => effect.kind === 'text' && effect.text === text);
}

function countStreams(): number {
  const streams = (rendered.scenes as BattleScene[]).flatMap(({ effects }) =>
    effects.filter((effect) => effect.kind === 'stream'),
  );
  return new Set(streams).size;
}

function readUnit(unitId: MercId): Readonly<BattleUnit> {
  const unit = getUnit(controller.getSnapshot().state, unitId);
  if (!unit) {
    throw new Error(`Missing unit ${unitId}.`);
  }
  return unit;
}

describe('자동 인터럽트 연출', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('이동 저지는 걷기, INTERRUPT!, 물줄기 명중 순으로 진행하고 명중 순간에만 피해를 반영한다', async () => {
    start({ merc_kai: { x: 0, y: 9 }, merc_bruno: { ap: 0 } });
    click({ x: 1, y: 10 });
    await advanceAsync(16);
    expect(lastScene().motions.get('merc_rex')).toMatchObject({
      kind: 'walk',
      route: [
        { x: 4, y: 10 },
        { x: 3, y: 10 },
      ],
    });
    expect(readUnit('merc_rex')).toMatchObject({ x: 3, y: 10, ap: 9, dryness: 100 });
    expect(readUnit('merc_kai').ap).toBe(12);
    expect(hasText('INTERRUPT!')).toBe(false);
    await advanceUntil(() => hasText('INTERRUPT!'));
    expect(lastScene().motions.has('merc_rex')).toBe(false);
    expect(lastScene().effects).toContainEqual(expect.objectContaining({ kind: 'reticle', blocked: false }));
    await advanceUntil(() => countStreams() === 1);
    expect(readUnit('merc_rex').dryness).toBe(100);
    await advanceUntil(() => hasText('SPLASH -30'));
    expect(readUnit('merc_rex')).toMatchObject({ x: 3, y: 10, ap: 9, dryness: 70 });
    expect(readUnit('merc_kai').ap).toBe(9);
    await advanceUntil(() => !controller.getSnapshot().busy);
    expect(countStreams()).toBe(1);
  });

  it('공격자가 버티면 선제 사격과 본 사격을 이어서 연출하고 피해를 차례로 반영한다', async () => {
    start({ merc_kai: { x: 4, y: 8 }, merc_bruno: { ap: 0 } });
    click({ x: 4, y: 8 });
    await advanceUntil(() => hasText('SPLASH -30'));
    expect(readUnit('merc_rex')).toMatchObject({ dryness: 70, ap: 10 });
    expect(readUnit('merc_kai')).toMatchObject({ dryness: 85, ap: 9 });
    await advanceUntil(() => hasText('SPLASH -38'));
    expect(readUnit('merc_rex').ap).toBe(6);
    expect(readUnit('merc_kai').dryness).toBe(47);
    await advanceUntil(() => !controller.getSnapshot().busy);
    expect(countStreams()).toBe(2);
  });

  it('공격자가 젖으면 취소된 사격을 연출하지 않고 생존 아군에게 조작을 넘긴다', async () => {
    start({ merc_kai: { x: 4, y: 8 }, merc_bruno: { ap: 0 }, merc_rex: { dryness: 20 } });
    controller.setMode('shoot');
    click({ x: 4, y: 8 });
    await advanceUntil(() => !controller.getSnapshot().busy);
    expect(countStreams()).toBe(1);
    expect(readUnit('merc_rex')).toMatchObject({ soaked: true, ap: 10 });
    expect(readUnit('merc_kai').dryness).toBe(85);
    expect(controller.getSnapshot()).toMatchObject({ mode: 'move', state: { activeUnitId: 'merc_vix' } });
  });

  it('라이벌 턴에 마지막 라이벌이 선제 사격으로 젖으면 승리로 끝난다', async () => {
    start({
      merc_rex: { x: 4, y: 8 },
      merc_kai: { x: 4, y: 4, dryness: 10 },
      merc_bruno: { soaked: true, dryness: 0 },
    });
    controller.endPlayerTurn();
    await advanceUntil(() => !controller.getSnapshot().busy);
    expect(controller.getSnapshot().state.outcome).toBe('ally_victory');
  });
});

describe('재기드 얼라이언스식 전투 조작', () => {
  it('우클릭이 기본 메뉴를 막고 이동과 조준 모드 및 커서를 즉시 순환한다', () => {
    start();
    hover({ x: 4, y: 9 });
    expect(canvas.dataset.cursor).toBe('move_ok');
    expect(dispatch('contextmenu', { button: 2 }).defaultPrevented).toBe(true);
    expect(controller.getSnapshot().mode).toBe('shoot');
    expect(canvas.dataset.cursor).toBe('aim_ready');
    expect(canvas.style.cursor).toContain('data:image/svg+xml');
    dispatch('contextmenu', { button: 2 });
    expect(controller.getSnapshot().mode).toBe('move');
    expect(canvas.dataset.cursor).toBe('move_ok');
  });

  it('AP가 부족해도 우클릭 조준을 허용하고 필요한 AP를 알린다', () => {
    start({ merc_rex: { ap: 1 } });
    hover({ x: 4, y: 9 });
    dispatch('contextmenu', { button: 2 });
    advance(16);
    expect(controller.getSnapshot().mode).toBe('shoot');
    expect(canvas.dataset.cursor).toBe('aim_blocked');
    expect(noticeTexts()).toEqual(['NEED 4 AP!']);
  });

  it('사거리 안 라이벌을 이동 모드에서 클릭하면 조준 펄스와 함께 발사한다', async () => {
    const target = { x: 4, y: 8 };
    start({ merc_kai: target });
    hover(target);
    expect(canvas.dataset.cursor).toBe('aim_locked');
    click(target);
    advance(16);
    expect(controller.getSnapshot().busy).toBe(true);
    expect(canvas.dataset.cursor).toBe('busy');
    expect(lastScene().effects).toContainEqual(expect.objectContaining({ kind: 'reticle', blocked: false }));
    for (let step = 0; step < 200; step += 1) {
      advance(16);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(controller.getSnapshot().state.stats.merc_rex?.shotsFired).toBe(1);
    expect(controller.getSnapshot().busy).toBe(false);
  });

  it('쏠 수 없는 라이벌 클릭은 상태를 바꾸지 않고 사유와 붉은 펄스를 띄운다', () => {
    const battle = start({ merc_kai: { x: 4, y: 8 }, merc_rex: { ap: 1 } });
    click({ x: 4, y: 8 });
    advance(16);
    expect(canvas.dataset.cursor).toBe('aim_blocked');
    expect(controller.getSnapshot().state).toBe(battle);
    expect(noticeTexts()).toEqual(['NEED 4 AP!']);
    expect(lastScene().effects).toContainEqual(expect.objectContaining({ kind: 'reticle', blocked: true }));
    expect(lastScene().badge?.preview.reason).toBe('insufficient_ap');
  });

  it('이동할 수 없는 타일 클릭도 사유를 알린다', () => {
    start();
    click({ x: 5, y: 9 });
    advance(16);
    expect(noticeTexts()).toEqual(['BLOCKED!']);
  });

  it('라이벌 칩은 시점을 옮기고 조준 모드로 고정하되 발사하지 않는다', () => {
    const battle = start();
    const rival = getUnit(battle, 'merc_kai');
    controller.focusRival('merc_kai');
    advance(1500);
    expect(controller.getSnapshot()).toMatchObject({ mode: 'shoot', busy: false });
    expect(controller.getSnapshot().state).toBe(battle);
    expect(lastScene().badge).toMatchObject({ x: rival?.x, y: rival?.y });
    controller.setMode('move');
    advance(16);
    expect(lastScene().badge).toBeNull();
  });

  it('칩 호버는 해당 라이벌의 사선을 임시로 표시한다', () => {
    start();
    controller.inspectRival('merc_bruno');
    advance(16);
    expect(lastScene().badge).not.toBeNull();
    controller.inspectRival(null);
    advance(16);
    expect(lastScene().badge).toBeNull();
  });

  it('7px 이하 흔들림은 클릭으로, 그 이상은 시점 이동으로 처리한다', () => {
    start();
    const { x, y } = pointAt({ x: 5, y: 9 });
    dispatch('pointerdown', { clientX: x, clientY: y, buttons: 1 });
    dispatch('pointermove', { clientX: x + 6, clientY: y, buttons: 1 });
    expect(canvas.dataset.cursor).toBe('move_blocked');
    dispatch('pointerup', { clientX: x + 6, clientY: y });
    advance(1200);
    const before = lastScene().cameraCenter;
    dispatch('pointerdown', { clientX: x, clientY: y, buttons: 1 });
    dispatch('pointermove', { clientX: x - 10, clientY: y, buttons: 1 });
    dispatch('pointermove', { clientX: x - 40, clientY: y, buttons: 1 });
    expect(canvas.dataset.cursor).toBe('pan_grab');
    advance(16);
    expect(lastScene().cameraCenter.x).toBeGreaterThan(before.x);
    dispatch('pointerup', { clientX: x - 40, clientY: y });
    advance(16);
    expect(noticeTexts()).toEqual([]);
    expect(canvas.dataset.cursor).not.toBe('pan_grab');
  });

  it('휠 버튼 드래그는 누르는 즉시 시점 이동 커서를 쓰고 클릭을 만들지 않는다', () => {
    const battle = start();
    const { x, y } = pointAt({ x: 4, y: 9 });
    dispatch('pointerdown', { button: 1, buttons: 4, clientX: x, clientY: y });
    expect(canvas.dataset.cursor).toBe('pan_grab');
    dispatch('pointerup', { button: 1, clientX: x, clientY: y });
    expect(controller.getSnapshot().state).toBe(battle);
    expect(controller.getSnapshot().busy).toBe(false);
  });
});

describe('훈련 목표 표시와 난수 주입', () => {
  it('일반 전투는 표시가 없고, 훈련 표시는 라이벌 턴 동안 숨는다', () => {
    start();
    expect(lastScene().tutorialMarker).toBeNull();
    const marker = { x: 4, y: 9, label: 'GOAL' };
    controller.setTutorialMarker(marker);
    advance(16);
    expect(lastScene().tutorialMarker).toEqual(marker);
    controller.endPlayerTurn();
    advance(16);
    expect(lastScene().tutorialMarker).toBeNull();
  });

  it('주입한 난수로 사격 결과를 결정한다', async () => {
    const base = createBattleState(buildSquadDraft(['merc_rex', 'merc_vix'], MERC_IDS, PICK_FIRST_RIVALS));
    const battle = {
      ...base,
      units: base.units.map((unit) => (unit.id === 'merc_kai' ? { ...unit, x: 4, y: 8, ap: 0 } : unit)),
    };
    controller = createBattleController({
      canvas: canvas as unknown as HTMLCanvasElement,
      assets: { manifest: {} as AssetManifest, images: new Map() },
      battle,
      rng: () => 0.999,
    });
    advance(1200);
    click({ x: 4, y: 8 });
    await advanceUntil(() => hasText('MISS!'));
    expect(readUnit('merc_kai').dryness).toBe(85);
  });
});

describe('제자리 방향 전환 조작', () => {
  function press(code: string): void {
    window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }));
    advance(16);
  }

  it('L로 방향 전환 모드를 켜고 L·Esc·우클릭으로 이동 모드에 돌아온다', () => {
    start();
    hover({ x: 4, y: 9 });
    press('KeyL');
    expect(controller.getSnapshot().mode).toBe('turn');
    expect(canvas.dataset.cursor).toBe('turn_face');
    press('KeyL');
    expect(controller.getSnapshot().mode).toBe('move');
    press('KeyL');
    press('Escape');
    expect(controller.getSnapshot().mode).toBe('move');
    press('KeyL');
    dispatch('contextmenu', { button: 2 });
    expect(controller.getSnapshot().mode).toBe('move');
  });

  it('가리킨 타일 쪽 경계 구역을 미리 보여 주고 클릭하면 1 AP로 돌아선다', () => {
    const battle = start();
    controller.toggleTurnMode();
    advance(16);
    expect(lastScene().turnPreview).toMatchObject({ x: 4, y: 10, facing: 'NE' });
    hover({ x: 7, y: 10 });
    advance(16);
    const preview = lastScene().turnPreview;
    expect(preview).toMatchObject({ x: 4, y: 10, facing: 'SE' });
    expect(preview?.zone.length).toBeGreaterThan(0);
    expect(preview?.zone.every(({ x }) => x >= 4)).toBe(true);
    expect(controller.getSnapshot().state).toBe(battle);
    click({ x: 7, y: 10 });
    expect(controller.getSnapshot()).toMatchObject({ mode: 'move', state: { activeUnitId: 'merc_rex' } });
    expect(readUnit('merc_rex')).toMatchObject({ x: 4, y: 10, facing: 'SE', ap: 9 });
    advance(16);
    expect(lastScene().turnPreview).toBeNull();
  });

  it('자기 타일을 클릭하면 시계 방향으로 돈다', () => {
    start();
    controller.toggleTurnMode();
    click({ x: 4, y: 10 });
    expect(readUnit('merc_rex')).toMatchObject({ facing: 'SE', ap: 9 });
  });

  it('방향 전환 모드에서 라이벌을 클릭해도 쏘지 않고 그쪽을 바라본다', () => {
    start({ merc_kai: { x: 2, y: 10 } });
    controller.toggleTurnMode();
    click({ x: 2, y: 10 });
    expect(controller.getSnapshot()).toMatchObject({ mode: 'move', busy: false });
    expect(readUnit('merc_rex')).toMatchObject({ facing: 'NW', ap: 9 });
  });

  it('Q는 반시계, E는 시계 방향으로 즉시 돌고 현재 모드를 유지한다', () => {
    start();
    controller.setMode('shoot');
    press('KeyE');
    expect(readUnit('merc_rex')).toMatchObject({ facing: 'SE', ap: 9 });
    press('KeyQ');
    press('KeyQ');
    expect(readUnit('merc_rex')).toMatchObject({ facing: 'NW', ap: 7 });
    expect(controller.getSnapshot().mode).toBe('shoot');
    controller.turnActiveUnit('NW');
    expect(readUnit('merc_rex').ap).toBe(7);
  });

  it.each(['KeyQ', 'KeyE', 'KeyL'])('AP가 없으면 %s 입력을 거부하고 필요한 AP를 알린다', (code) => {
    const battle = start({ merc_rex: { ap: 0 } });
    press(code);
    expect(controller.getSnapshot()).toMatchObject({ mode: 'move' });
    expect(controller.getSnapshot().state).toBe(battle);
    expect(noticeTexts()).toEqual(['NEED 1 AP!']);
  });

  it('WATCH 라이벌을 가리키거나 칩으로 살피면 전방 경계 구역을 표시한다', () => {
    start({ merc_kai: { x: 4, y: 6, facing: 'NE' }, merc_bruno: { ap: 0 } });
    expect(lastScene().rivalWatchZone).toEqual([]);
    hover({ x: 4, y: 6 });
    advance(16);
    expect(lastScene().rivalWatchZone.length).toBeGreaterThan(0);
    expect(lastScene().rivalWatchZone.every(({ y }) => y <= 6)).toBe(true);
    dispatch('pointerleave', {});
    controller.inspectRival('merc_kai');
    advance(16);
    expect(lastScene().rivalWatchZone.length).toBeGreaterThan(0);
    controller.inspectRival('merc_bruno');
    advance(16);
    expect(lastScene().rivalWatchZone).toEqual([]);
  });
});

import type { AssetManifest, MercId } from '../assets/manifest';
import type { BattleController, BattleSnapshot } from './battleController';
import { calculateShotPreview, canHoldInterrupt, type ShotBlockReason, type Team } from './combat';
import { createButton, createElement } from './domKit';
import { createPortrait } from './hireScreen';
import type { InteractionMode } from './renderer';
import { getMercProfile } from './roster';
import {
  getActiveUnit,
  getLivingUnits,
  getUnit,
  getUnitStats,
  STANCE_AP_COST,
  TURN_AP_COST,
  type BattleOutcome,
  type BattleState,
  type BattleUnit,
  type UnitStats,
} from './state';

export type FinishedOutcome = Exclude<BattleOutcome, 'ongoing'>;

export interface PortraitAssets {
  manifest: AssetManifest;
  baseUrl: string;
}

export interface BattleHudOptions {
  assets: PortraitAssets;
  battle: BattleState;
  getController: () => BattleController;
}

export interface HudPanel {
  element: HTMLElement;
  update: (snapshot: BattleSnapshot) => void;
}

export interface CommandState {
  label: string;
  disabled: boolean;
}

export interface CommandStates {
  move: CommandState;
  shoot: CommandState;
  turn: CommandState;
  stance: CommandState;
  endTurn: CommandState;
}

export type RivalChipTone = 'ready' | 'blocked' | 'waiting';

export interface RivalChipState {
  callsign: string;
  drynessPercent: number;
  status: string;
  tone: RivalChipTone;
  hidden: boolean;
}

export interface SquadSummary extends UnitStats {
  team: Team;
  accuracyPercent: number;
  livingCount: number;
  memberCount: number;
}

export interface MvpSummary extends UnitStats {
  mercId: MercId;
  team: Team;
  callsign: string;
}

export interface MatchSummary {
  turns: number;
  ally: SquadSummary;
  rival: SquadSummary;
  mvp: MvpSummary;
}

export interface ResultOverlayOptions {
  assets: PortraitAssets;
  state: BattleState;
  onRematch: () => void;
  onHireNewSquad: () => void;
}

interface Meter {
  element: HTMLElement;
  update: (value: number) => void;
}

interface CommandButton {
  element: HTMLButtonElement;
  update: (command: CommandState) => void;
}

const HUD_PORTRAIT_SIZE = 64;
const MVP_PORTRAIT_SIZE = 128;
const TEAM_LABELS: Readonly<Record<Team, string>> = { ally: 'YOUR SQUAD', rival: 'RIVAL SQUAD' };
const MODE_LABELS: Readonly<Record<InteractionMode, string>> = { move: '[ MOVE MODE ]', shoot: '[ AIM MODE ]', turn: '[ TURN MODE ]' };
const CHIP_BLOCK_LABELS: Readonly<Record<ShotBlockReason, string>> = {
  attacker_soaked: 'SOAKED',
  target_soaked: 'SOAKED',
  same_team: 'FRIENDLY',
  out_of_range: 'FAR',
  no_line_of_sight: 'BLOCKED',
  insufficient_ap: 'NO AP',
};
export const MODE_CYCLE_HINT = '우클릭: 이동/조준 전환';
export const TURN_MODE_HINT = '클릭: 방향 확정';
const RESULT_TITLES: Readonly<Record<FinishedOutcome, string>> = {
  ally_victory: 'MISSION COMPLETE! (RIVAL SQUAD SOAKED)',
  rival_victory: 'SQUAD SOAKED! (MISSION FAILED)',
};

export function isCommandLocked({ state, busy }: BattleSnapshot): boolean {
  return busy || state.phase !== 'player' || state.outcome !== 'ongoing';
}

function getCommandUnit(state: BattleState): Readonly<BattleUnit> {
  const active = getActiveUnit(state);
  return active.team === 'ally' ? active : (getLivingUnits(state, 'ally')[0] ?? active);
}

export function describeCommands(snapshot: BattleSnapshot): CommandStates {
  const locked = isCommandLocked(snapshot);
  const unit = getCommandUnit(snapshot.state);
  const { shootAp } = getMercProfile(unit.id);
  const stanceLabel = unit.stance === 'crouch' ? 'STAND' : 'CROUCH';
  return {
    move: { label: '[ MOVE ]', disabled: locked },
    shoot: { label: `[ SHOOT (${shootAp} AP) ]`, disabled: locked || unit.ap < shootAp },
    turn: { label: `[ TURN (${TURN_AP_COST} AP) ]`, disabled: locked || unit.ap < TURN_AP_COST },
    stance: { label: `[ ${stanceLabel} (${STANCE_AP_COST} AP) ]`, disabled: locked || unit.ap < STANCE_AP_COST },
    endTurn: { label: '[ END TURN ]', disabled: locked },
  };
}

export function describeMode(mode: InteractionMode): string {
  return MODE_LABELS[mode];
}

export function describeWatchReadiness(unit: Readonly<BattleUnit>): { ready: boolean; tooltip: string } {
  const { callsign, shootAp } = getMercProfile(unit.id);
  return {
    ready: canHoldInterrupt(unit),
    tooltip: `${callsign} 자동 경계(WATCH): 사격 AP ${shootAp} 이상을 남기고 턴을 끝내면 라이벌 턴에 바라보는 전방 180°로 INTERRUPT! 선제 사격을 예약한다.`,
  };
}

export function describeRivalChip(state: BattleState, rivalId: MercId): RivalChipState {
  const { callsign, maxDryness } = getMercProfile(rivalId);
  const rival = getUnit(state, rivalId);
  const base = {
    callsign,
    drynessPercent: Math.round(((rival?.dryness ?? 0) / maxDryness) * 100),
    hidden: !rival || rival.soaked,
  };
  if (!rival || state.phase !== 'player' || state.outcome !== 'ongoing') {
    return { ...base, status: '--', tone: 'waiting' };
  }
  const { reason, hitChance } = calculateShotPreview(state.map, getActiveUnit(state), rival);
  return reason === null
    ? { ...base, status: `HIT ${hitChance}%`, tone: 'ready' }
    : { ...base, status: CHIP_BLOCK_LABELS[reason], tone: 'blocked' };
}

export function describeTurnBanner({ phase, turn }: Pick<BattleState, 'phase' | 'turn'>): string {
  return `${phase === 'player' ? 'PLAYER' : 'RIVAL'} TURN ${turn}`;
}

export function calculateAccuracy({ hits, shotsFired }: Pick<UnitStats, 'hits' | 'shotsFired'>): number {
  return shotsFired === 0 ? 0 : Math.round((hits / shotsFired) * 100);
}

function summarizeSquad(state: BattleState, team: Team): SquadSummary {
  const members = state.units.filter((unit) => unit.team === team);
  const totals = members
    .map((unit) => getUnitStats(state, unit.id))
    .reduce<UnitStats>(
      (sum, stats) => ({
        shotsFired: sum.shotsFired + stats.shotsFired,
        hits: sum.hits + stats.hits,
        damageDealt: sum.damageDealt + stats.damageDealt,
      }),
      { shotsFired: 0, hits: 0, damageDealt: 0 },
    );
  return {
    ...totals,
    team,
    accuracyPercent: calculateAccuracy(totals),
    livingCount: getLivingUnits(state, team).length,
    memberCount: members.length,
  };
}

function compareMvpCandidates(first: MvpSummary, second: MvpSummary): number {
  return (
    second.damageDealt - first.damageDealt ||
    second.hits - first.hits ||
    first.callsign.localeCompare(second.callsign)
  );
}

export function findMvp(state: BattleState): MvpSummary {
  return state.units
    .map((unit) => ({
      ...getUnitStats(state, unit.id),
      mercId: unit.id,
      team: unit.team,
      callsign: getMercProfile(unit.id).callsign,
    }))
    .reduce((leader, candidate) => (compareMvpCandidates(candidate, leader) < 0 ? candidate : leader));
}

export function summarizeMatch(state: BattleState): MatchSummary {
  return {
    turns: state.turn,
    ally: summarizeSquad(state, 'ally'),
    rival: summarizeSquad(state, 'rival'),
    mvp: findMvp(state),
  };
}

export function getResultTitle(outcome: FinishedOutcome): string {
  return RESULT_TITLES[outcome];
}

export function createFramedPortrait(assets: PortraitAssets, mercId: MercId, size: number): HTMLElement {
  return createElement('span', { className: 'portrait-frame' }, [
    createPortrait(assets.manifest, assets.baseUrl, getMercProfile(mercId), size),
  ]);
}

function createMeter(kind: 'dry' | 'ap', maximum: number): Meter {
  const fill = createElement('span', { className: 'meter-fill' });
  const value = createElement('span', { className: 'meter-value' });
  const element = createElement('span', { className: 'meter' }, [
    createElement('span', { className: 'meter-label', text: kind.toUpperCase() }),
    createElement('span', { className: 'meter-track' }, [fill]),
    value,
  ]);
  element.dataset.kind = kind;
  return {
    element,
    update: (current) => {
      fill.style.width = `${(current / maximum) * 100}%`;
      value.textContent = String(current);
    },
  };
}

function createAllyCard(options: BattleHudOptions, mercId: MercId): HudPanel {
  const { callsign, maxAp, maxDryness } = getMercProfile(mercId);
  const portrait = createFramedPortrait(options.assets, mercId, HUD_PORTRAIT_SIZE);
  const badge = createElement('span', { className: 'soaked-badge', text: 'SOAKED' });
  const watch = createElement('span', { className: 'watch-led', text: 'WATCH' });
  const dryness = createMeter('dry', maxDryness);
  const ap = createMeter('ap', maxAp);
  const element = createButton('ally-card bevel', '', () => options.getController().selectAlly(mercId));
  portrait.append(badge);
  element.dataset.mercId = mercId;
  element.append(
    portrait,
    createElement('span', { className: 'ally-dossier' }, [
      createElement('span', { className: 'ally-heading' }, [
        createElement('span', { className: 'callsign', text: callsign }),
        watch,
      ]),
      dryness.element,
      ap.element,
    ]),
  );
  return {
    element,
    update: (snapshot) => {
      const unit = getUnit(snapshot.state, mercId);
      if (!unit) {
        return;
      }
      const active = snapshot.state.activeUnitId === mercId && !unit.soaked;
      element.dataset.soaked = String(unit.soaked);
      element.disabled = unit.soaked || isCommandLocked(snapshot);
      element.setAttribute('aria-pressed', String(active));
      element.title = unit.soaked ? `${callsign}: 전투 불능` : `${callsign} 선택 (Tab: 아군 전환)`;
      const readiness = describeWatchReadiness(unit);
      watch.hidden = !readiness.ready;
      watch.title = readiness.tooltip;
      badge.hidden = !unit.soaked;
      dryness.update(unit.dryness);
      ap.update(unit.soaked ? 0 : unit.ap);
    },
  };
}

function createRosterPanel(options: BattleHudOptions): HudPanel {
  const cards = options.battle.units
    .filter((unit) => unit.team === 'ally')
    .map((unit) => createAllyCard(options, unit.id));
  const element = createElement(
    'section',
    { className: 'hud-panel hud-roster bevel' },
    cards.map((card) => card.element),
  );
  element.setAttribute('aria-label', '아군 스쿼드');
  return { element, update: (snapshot) => cards.forEach((card) => card.update(snapshot)) };
}

function createApSegments(ap: number, maxAp: number): HTMLElement[] {
  return Array.from({ length: maxAp }, (_, index) => {
    const segment = createElement('span', { className: 'ap-segment' });
    segment.dataset.filled = String(index < ap);
    return segment;
  });
}

function createStatusPanel(): HudPanel {
  const banner = createElement('h2', { className: 'turn-banner' });
  const weapon = createElement('span', { className: 'status-weapon' });
  const role = createElement('span', { className: 'merc-role' });
  const gauge = createElement('span', { className: 'ap-gauge' });
  const apValue = createElement('span', { className: 'ap-value' });
  const ticker = createElement('p', { className: 'log-ticker' });
  gauge.setAttribute('aria-hidden', 'true');
  ticker.setAttribute('role', 'status');
  const element = createElement('section', { className: 'hud-panel hud-status bevel' }, [
    banner,
    createElement('p', { className: 'status-line' }, [weapon, role]),
    createElement('p', { className: 'status-line' }, [gauge, apValue]),
    ticker,
  ]);
  element.setAttribute('aria-label', '활성 용병 상태');
  return {
    element,
    update: ({ state }) => {
      const active = getActiveUnit(state);
      const profile = getMercProfile(active.id);
      const message = state.log.at(-1)?.message ?? '';
      element.dataset.phase = state.phase;
      banner.textContent = describeTurnBanner(state);
      weapon.textContent = profile.weaponName;
      role.textContent = `${profile.callsign} · ${profile.role}`;
      gauge.replaceChildren(...createApSegments(active.ap, profile.maxAp));
      apValue.textContent = `AP ${active.ap} / ${profile.maxAp}`;
      if (ticker.textContent !== message) {
        ticker.textContent = message;
        ticker.title = message;
      }
    },
  };
}

function createCommandButton(id: keyof CommandStates, hint: string, tooltip: string, onClick: () => void): CommandButton {
  const label = createElement('span', { className: 'command-label' });
  const element = createButton('command-button hud-command', '', onClick);
  element.dataset.command = id;
  element.title = tooltip;
  element.append(label, createElement('span', { className: 'command-hint', text: hint }));
  return {
    element,
    update: (command) => {
      label.textContent = command.label;
      element.disabled = command.disabled;
    },
  };
}

function createCommandPanel(getController: () => BattleController): HudPanel {
  const move = createCommandButton('move', 'Esc', '이동 모드 (Esc)', () => getController().setMode('move'));
  const shoot = createCommandButton('shoot', '우클릭', '조준 모드 (우클릭): 라이벌을 클릭해 사격', () =>
    getController().setMode('shoot'),
  );
  const turn = createCommandButton('turn', 'L / Q·E', '제자리 방향 전환 (L: 방향 선택, Q·E: 즉시 90° 회전)', () =>
    getController().toggleTurnMode(),
  );
  const stance = createCommandButton('stance', 'C', '자세 전환 (C)', () => getController().toggleStance());
  const endTurn = createCommandButton('endTurn', 'Space', '턴 종료 (Space)', () => getController().endPlayerTurn());
  const modePill = createElement('span', { className: 'mode-pill' });
  modePill.setAttribute('role', 'status');
  const modeHint = createElement('span', { className: 'mode-hint' });
  const modeRow = createElement('p', { className: 'mode-row' }, [modePill, modeHint]);
  const element = createElement('section', { className: 'hud-panel hud-commands bevel' }, [
    modeRow,
    ...[
      [move, shoot, turn],
      [stance, endTurn],
    ].map((row) =>
      createElement(
        'div',
        { className: 'command-row' },
        row.map((button) => button.element),
      ),
    ),
  ]);
  element.setAttribute('aria-label', '전술 명령');
  return {
    element,
    update: (snapshot) => {
      const commands = describeCommands(snapshot);
      const modeLabel = describeMode(snapshot.mode);
      if (modePill.textContent !== modeLabel) {
        modePill.textContent = modeLabel;
      }
      modeHint.textContent = snapshot.mode === 'turn' ? TURN_MODE_HINT : MODE_CYCLE_HINT;
      modeRow.dataset.mode = snapshot.mode;
      modeRow.dataset.locked = String(isCommandLocked(snapshot));
      move.update(commands.move);
      shoot.update(commands.shoot);
      turn.update(commands.turn);
      stance.update(commands.stance);
      endTurn.update(commands.endTurn);
      move.element.setAttribute('aria-pressed', String(snapshot.mode === 'move'));
      shoot.element.setAttribute('aria-pressed', String(snapshot.mode === 'shoot'));
      turn.element.setAttribute('aria-pressed', String(snapshot.mode === 'turn'));
    },
  };
}

function createRivalChip(rivalId: MercId, getController: () => BattleController): HudPanel {
  const { callsign } = getMercProfile(rivalId);
  const fill = createElement('span', { className: 'meter-fill' });
  const status = createElement('span', { className: 'rival-chip-status' });
  const element = createButton('rival-chip', '', () => getController().focusRival(rivalId));
  const inspect = (): void => getController().inspectRival(rivalId);
  const release = (): void => getController().inspectRival(null);
  element.dataset.mercId = rivalId;
  element.append(
    createElement('span', { className: 'rival-chip-name', text: callsign }),
    createElement('span', { className: 'meter-track' }, [fill]),
    status,
  );
  element.addEventListener('pointerenter', inspect);
  element.addEventListener('pointerleave', release);
  element.addEventListener('focus', inspect);
  element.addEventListener('blur', release);
  return {
    element,
    update: (snapshot) => {
      const chip = describeRivalChip(snapshot.state, rivalId);
      element.hidden = chip.hidden;
      element.disabled = isCommandLocked(snapshot);
      element.dataset.tone = chip.tone;
      element.title = `${callsign} 추적: 시점 이동 후 조준 (건조도 ${chip.drynessPercent}%)`;
      fill.style.width = `${chip.drynessPercent}%`;
      status.textContent = chip.status;
    },
  };
}

export function createRivalStrip({ battle, getController }: Omit<BattleHudOptions, 'assets'>): HudPanel {
  const chips = battle.units
    .filter((unit) => unit.team === 'rival')
    .map((unit) => createRivalChip(unit.id, getController));
  const element = createElement('div', { className: 'rival-strip' }, [
    createElement('span', { className: 'rival-strip-label', text: 'TARGETS' }),
    ...chips.map((chip) => chip.element),
  ]);
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', '라이벌 빠른 조준');
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return { element, update: (snapshot) => chips.forEach((chip) => chip.update(snapshot)) };
}

export function createBattleHud(options: BattleHudOptions): HudPanel {
  const panels = [createRosterPanel(options), createStatusPanel(), createCommandPanel(options.getController)];
  const element = createElement(
    'footer',
    { className: 'battle-hud' },
    panels.map((panel) => panel.element),
  );
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return { element, update: (snapshot) => panels.forEach((panel) => panel.update(snapshot)) };
}

function createResultStat(label: string, value: string): HTMLElement {
  return createElement('div', { className: 'result-stat' }, [
    createElement('dt', { text: label }),
    createElement('dd', { text: value }),
  ]);
}

function createSquadRow(squad: SquadSummary): HTMLTableRowElement {
  const heading = createElement('th', { text: TEAM_LABELS[squad.team] });
  heading.scope = 'row';
  const row = createElement('tr', {}, [
    heading,
    ...[
      `${squad.hits} / ${squad.shotsFired}`,
      `${squad.accuracyPercent}%`,
      String(squad.damageDealt),
      `${squad.livingCount} / ${squad.memberCount}`,
    ].map((text) => createElement('td', { text })),
  ]);
  row.dataset.team = squad.team;
  return row;
}

function createSquadTable(summary: MatchSummary): HTMLElement {
  const headings = ['SQUAD', 'HITS', 'ACC', 'DAMAGE', 'STANDING'].map((text) => {
    const heading = createElement('th', { text });
    heading.scope = 'col';
    return heading;
  });
  return createElement('table', { className: 'result-table' }, [
    createElement('thead', {}, [createElement('tr', {}, headings)]),
    createElement('tbody', {}, [createSquadRow(summary.ally), createSquadRow(summary.rival)]),
  ]);
}

function createMvpPanel(assets: PortraitAssets, mvp: MvpSummary): HTMLElement {
  const element = createElement('section', { className: 'result-mvp' }, [
    createFramedPortrait(assets, mvp.mercId, MVP_PORTRAIT_SIZE),
    createElement('h3', { className: 'mvp-title', text: `MVP ${mvp.callsign}` }),
    createElement('p', { className: 'mvp-team', text: TEAM_LABELS[mvp.team] }),
  ]);
  element.dataset.team = mvp.team;
  return element;
}

export function createResultOverlay(options: ResultOverlayOptions): HTMLElement {
  const { assets, state } = options;
  if (state.outcome === 'ongoing') {
    throw new Error('Mission result requires a finished battle.');
  }
  const summary = summarizeMatch(state);
  const title = getResultTitle(state.outcome);
  const panel = createElement('section', { className: 'result-panel bevel' }, [
    createElement('h2', { className: 'result-title', text: title }),
    createElement('div', { className: 'result-body' }, [
      createMvpPanel(assets, summary.mvp),
      createElement('div', { className: 'result-report' }, [
        createElement('dl', { className: 'result-stats' }, [
          createResultStat('TURNS', String(summary.turns)),
          createResultStat('ACCURACY', `${summary.ally.accuracyPercent}%`),
          createResultStat('MVP DAMAGE', String(summary.mvp.damageDealt)),
        ]),
        createSquadTable(summary),
      ]),
    ]),
    createElement('div', { className: 'result-actions' }, [
      createButton('command-button command-primary', '[ REMATCH ]', options.onRematch),
      createButton('command-button', '[ HIRE NEW SQUAD ]', options.onHireNewSquad),
    ]),
  ]);
  panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', title);
  const overlay = createElement('div', { className: 'result-overlay' }, [panel]);
  overlay.dataset.outcome = state.outcome;
  return overlay;
}

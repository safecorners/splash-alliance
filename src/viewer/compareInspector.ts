import {
  FX_SLOT_IDS,
  MERC_ACTIONS,
  MERC_IDS,
  PROP_SLOT_IDS,
  TILE_SLOT_IDS,
  type MercId,
  type SpriteEntry,
} from '../assets/manifest';
import { drawIsoRing } from '../assets/overlays';
import {
  DIRECTIONS,
  drawSpriteFrame,
  frameSourceRect,
  mercSpriteFor,
  resolveFrameIndex,
  type Direction,
} from '../assets/spriteRenderer';
import {
  animationLoop,
  blitStage,
  candidateAudit,
  create2dContext,
  element,
  labeled,
  loadSpriteImage,
  measureFrameBounds,
  paintBackground,
  rangeControl,
  selectControl,
  type BackgroundKind,
  type CandidateAuditSummary,
  type CandidateEntry,
  type CandidateModel,
  type Inspector,
  type ViewerData,
} from './viewerKit';

const MODELS: readonly CandidateModel[] = ['nb3', 'gpt-image'];
const SLOT_STAGE = { width: 112, height: 112 } as const;
const LINEUP_SPACING = 60;
const LINEUP_MARGIN = 52;
export const LINEUP_STAGE = {
  width: LINEUP_MARGIN * 2 + LINEUP_SPACING * (MERC_IDS.length - 1),
  height: 96,
} as const;

type CompareMode = 'slot' | 'lineup';

export interface LineupMember {
  mercId: MercId;
  slotId: string;
  flipX: boolean;
  model: CandidateModel | null;
}

export function lineupFootX(index: number): number {
  return LINEUP_MARGIN + index * LINEUP_SPACING;
}

export function pickLineupModel(
  available: Partial<Record<CandidateModel, unknown>>,
  preferred: CandidateModel,
): CandidateModel | null {
  if (available[preferred]) {
    return preferred;
  }
  return MODELS.find((model) => available[model]) ?? null;
}

export function buildLineup(
  data: ViewerData,
  direction: Direction,
  preferred: CandidateModel,
): LineupMember[] {
  return MERC_IDS.map((mercId) => {
    const target = mercSpriteFor(mercId, direction);
    const available = data.candidates.slots[target.slotId] ?? {};
    return { mercId, slotId: target.slotId, flipX: target.flipX, model: pickLineupModel(available, preferred) };
  });
}

function formatAudit(audit: CandidateAuditSummary | null): string[] {
  if (!audit) {
    return ['-', '-', '-', '-', '-'];
  }
  return [
    `${audit.validFrameCount}/${audit.frameCount}`,
    `${audit.maxHeightDeltaPx}px`,
    `${Math.round(audit.medianCoverage * 1000) / 10}%`,
    audit.seamScore === null ? '-' : audit.seamScore.toFixed(3),
    String(audit.issueCount),
  ];
}

const METRIC_LABELS = ['유효 프레임', '최대 높이 편차', '중앙 커버리지', '이음새 점수', '감사 이슈'];

function metricsTable(columns: { title: string; audit: CandidateAuditSummary | null; extra?: string }[]): HTMLTableElement {
  const header = element('tr', {}, [element('th', {}, ['지표']), ...columns.map((column) => element('th', {}, [column.title]))]);
  const rows = METRIC_LABELS.map((label, index) =>
    element('tr', {}, [
      element('th', {}, [label]),
      ...columns.map((column) => element('td', {}, [formatAudit(column.audit)[index] ?? '-'])),
    ]),
  );
  const extraRow = columns.some((column) => column.extra)
    ? [element('tr', {}, [element('th', {}, ['현재 프레임 실루엣']), ...columns.map((column) => element('td', {}, [column.extra ?? '-']))])]
    : [];
  return element('table', { class: 'metrics' }, [header, ...rows, ...extraRow]);
}

interface CompareState {
  mode: CompareMode;
  slotId: string;
  direction: Direction;
  action: string;
  preferred: CandidateModel;
  background: BackgroundKind;
  zoom: number;
  step: number;
}

export function createCompareInspector(data: ViewerData): Inspector {
  const state: CompareState = {
    mode: 'lineup',
    slotId: 'tile_water',
    direction: 'SE',
    action: 'idle',
    preferred: 'nb3',
    background: 'checker',
    zoom: 3,
    step: 0,
  };

  const slotStages = MODELS.map((model) => {
    const stage = element('canvas', { width: String(SLOT_STAGE.width), height: String(SLOT_STAGE.height) });
    const display = element('canvas', { class: 'stage', 'data-testid': `compare-${model}` });
    return { model, stage, stageContext: create2dContext(stage), displayContext: create2dContext(display), display };
  });
  const lineupStage = element('canvas', { width: String(LINEUP_STAGE.width), height: String(LINEUP_STAGE.height) });
  const lineupStageContext = create2dContext(lineupStage);
  const lineupDisplay = element('canvas', { class: 'stage', 'data-testid': 'compare-lineup' });
  const lineupDisplayContext = create2dContext(lineupDisplay);
  const metrics = element('div', { 'data-testid': 'compare-metrics' });
  const stageArea = element('div', { class: 'grid' });

  const slotOptions = [...TILE_SLOT_IDS, ...PROP_SLOT_IDS, ...FX_SLOT_IDS, ...Object.keys(data.manifest.sprites).filter((id) => id.startsWith('merc_') || id.startsWith('portrait_'))];

  const controls = element('div', { class: 'controls' }, [
    labeled(
      '모드',
      selectControl(
        [
          { value: 'lineup' as CompareMode, label: '교차 용병 라인업' },
          { value: 'slot' as CompareMode, label: '동일 슬롯 비교' },
        ],
        state.mode,
        (value) => {
          state.mode = value;
          layoutStages();
        },
      ),
    ),
    labeled(
      '슬롯',
      selectControl(
        slotOptions.map((slotId) => ({ value: slotId, label: slotId })),
        state.slotId,
        (value) => {
          state.slotId = value;
          state.step = 0;
        },
      ),
    ),
    labeled(
      '방향',
      selectControl(
        DIRECTIONS.map((direction) => ({ value: direction, label: direction })),
        state.direction,
        (value) => {
          state.direction = value;
        },
      ),
    ),
    labeled(
      '동작',
      selectControl(
        MERC_ACTIONS.map((action) => ({ value: action as string, label: action })),
        state.action,
        (value) => {
          state.action = value;
          state.step = 0;
        },
      ),
    ),
    labeled(
      '우선 모델',
      selectControl(
        MODELS.map((model) => ({ value: model, label: model })),
        state.preferred,
        (value) => {
          state.preferred = value;
        },
      ),
    ),
    labeled(
      '배경',
      selectControl(
        (['checker', 'pool', 'dark', 'magenta'] as const).map((background) => ({ value: background, label: background })),
        state.background,
        (value) => {
          state.background = value;
        },
      ),
    ),
    labeled(
      '줌',
      rangeControl(1, 6, state.zoom, (value) => {
        state.zoom = value;
      }),
    ),
  ]);

  const root = element('section', { class: 'inspector', 'data-inspector': 'compare' }, [
    element('h2', {}, ['NB3 vs GPT Image 비교 패널']),
    controls,
    stageArea,
    metrics,
  ]);

  function layoutStages(): void {
    if (state.mode === 'lineup') {
      stageArea.replaceChildren(element('div', { class: 'card' }, [element('h3', {}, ['동기화 라인업 (동일 동작·방향·프레임)']), lineupDisplay]));
      return;
    }
    stageArea.replaceChildren(
      ...slotStages.map((slot) => element('div', { class: 'card' }, [element('h3', {}, [slot.model]), slot.display])),
    );
  }
  layoutStages();

  const images = new Map<string, HTMLImageElement>();
  function imageFor(sprite: SpriteEntry): HTMLImageElement | null {
    const cached = images.get(sprite.src);
    if (!cached) {
      void loadSpriteImage(data, sprite).then((image) => images.set(sprite.src, image));
    }
    return cached ?? null;
  }

  function poolBackground(): { image: HTMLImageElement; sprite: SpriteEntry } | undefined {
    const sprite = data.manifest.sprites.tile_water;
    const image = sprite ? imageFor(sprite) : null;
    return sprite && image ? { image, sprite } : undefined;
  }

  function animationFor(sprite: SpriteEntry): string {
    return sprite.animations[state.action] ? state.action : (Object.keys(sprite.animations)[0] ?? 'default');
  }

  function drawCandidate(
    context: CanvasRenderingContext2D,
    sprite: CandidateEntry,
    x: number,
    y: number,
    flipX: boolean,
  ): string | undefined {
    const image = imageFor(sprite);
    if (!image) {
      return undefined;
    }
    const animation = animationFor(sprite);
    const frames = sprite.animations[animation]?.frames ?? 1;
    const frameIndex = resolveFrameIndex(frames, state.step, 'loop');
    drawSpriteFrame(context, image, sprite, { animation, frameIndex, x, y, flipX });
    const source = frameSourceRect(sprite, animation, frameIndex);
    const bounds = measureFrameBounds(image, source.sx, source.sy, source.sw, source.sh);
    return bounds ? `${bounds.width}×${bounds.height}` : '빈 프레임';
  }

  let lastMetricsKey = '';
  function updateMetrics(key: string, build: () => HTMLElement): void {
    if (key !== lastMetricsKey) {
      lastMetricsKey = key;
      metrics.replaceChildren(build());
    }
  }

  function renderSlotMode(): void {
    const extras: Record<string, string | undefined> = {};
    for (const slot of slotStages) {
      paintBackground(slot.stageContext, SLOT_STAGE.width, SLOT_STAGE.height, state.background, poolBackground());
      const sprite = data.candidates.slots[state.slotId]?.[slot.model];
      if (!sprite) {
        slot.stageContext.fillStyle = '#FFFFFF';
        slot.stageContext.font = '8px monospace';
        slot.stageContext.fillText('NO CANDIDATE', 28, 56);
      } else {
        const isCentered = sprite.kind === 'fx' || sprite.kind === 'tile' || sprite.kind === 'portrait';
        const pointX = isCentered && sprite.kind === 'portrait' ? 24 : 56;
        const pointY = sprite.kind === 'portrait' ? 24 : isCentered ? 56 : 96;
        extras[slot.model] = drawCandidate(slot.stageContext, sprite, pointX, pointY, false);
      }
      blitStage(slot.displayContext, slot.stage, state.zoom);
    }
    updateMetrics(`slot|${state.slotId}|${extras.nb3}|${extras['gpt-image']}`, () =>
      metricsTable(
        MODELS.map((model) => ({
          title: model,
          audit: candidateAudit(data, state.slotId, model),
          extra: extras[model],
        })),
      ),
    );
  }

  function renderLineupMode(): void {
    paintBackground(lineupStageContext, LINEUP_STAGE.width, LINEUP_STAGE.height, state.background, poolBackground());
    const lineup = buildLineup(data, state.direction, state.preferred);
    const extras: (string | undefined)[] = [];
    lineup.forEach((member, index) => {
      const footX = lineupFootX(index);
      const footY = 80;
      drawIsoRing(lineupStageContext, footX, footY, index < 2 ? 'ally' : 'rival');
      const sprite = member.model ? data.candidates.slots[member.slotId]?.[member.model] : undefined;
      extras.push(sprite ? drawCandidate(lineupStageContext, sprite, footX, footY, member.flipX) : undefined);
      lineupStageContext.fillStyle = member.model === 'nb3' ? '#FFE14D' : member.model ? '#7CFF6B' : '#FF6A6A';
      lineupStageContext.font = '7px monospace';
      lineupStageContext.fillText(member.model ?? 'none', footX - 14, 92);
    });
    blitStage(lineupDisplayContext, lineupStage, state.zoom);
    updateMetrics(`lineup|${state.direction}|${state.preferred}|${extras.join(',')}`, () =>
      metricsTable(
        lineup.map((member, index) => ({
          title: `${member.mercId.replace('merc_', '').toUpperCase()} (${member.model ?? '없음'})`,
          audit: member.model ? candidateAudit(data, member.slotId, member.model) : null,
          extra: extras[index],
        })),
      ),
    );
  }

  let lastNow = 0;
  function render(now: number): void {
    const elapsed = lastNow === 0 ? 0 : now - lastNow;
    lastNow = now;
    state.step += (elapsed * 6) / 1000;
    if (state.mode === 'slot') {
      renderSlotMode();
    } else {
      renderLineupMode();
    }
  }

  const loop = animationLoop(render);
  return {
    root,
    activate() {
      lastNow = 0;
      loop.start();
    },
    deactivate() {
      loop.stop();
    },
  };
}

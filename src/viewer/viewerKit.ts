import {
  fetchManifest,
  loadImage,
  parseSpriteEntry,
  resolveAssetUrl,
  type AssetManifest,
  type SpriteEntry,
} from '../assets/manifest';

export const VIEWER_SOURCES = ['active', 'nb3', 'gpt-image'] as const;
export type ViewerSource = (typeof VIEWER_SOURCES)[number];
export type CandidateModel = Exclude<ViewerSource, 'active'>;

export interface CandidateAuditSummary {
  validFrameCount: number;
  frameCount: number;
  maxHeightDeltaPx: number;
  medianCoverage: number;
  issueCount: number;
  seamScore: number | null;
}

export type CandidateEntry = SpriteEntry & { audit?: CandidateAuditSummary };

export interface CandidateIndex {
  slots: Record<string, Partial<Record<CandidateModel, CandidateEntry>>>;
}

export interface ViewerData {
  baseUrl: string;
  manifest: AssetManifest;
  candidates: CandidateIndex;
}

export const BACKGROUNDS = ['checker', 'pool', 'dark', 'magenta'] as const;
export type BackgroundKind = (typeof BACKGROUNDS)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseCandidateIndex(value: unknown): CandidateIndex {
  if (!isRecord(value) || !isRecord(value.slots)) {
    return { slots: {} };
  }
  const slots: CandidateIndex['slots'] = {};
  for (const [slotId, byModel] of Object.entries(value.slots)) {
    if (!isRecord(byModel)) {
      continue;
    }
    slots[slotId] = parseManifestEntries(byModel);
  }
  return { slots };
}

function parseManifestEntries(byModel: Record<string, unknown>): Partial<Record<CandidateModel, CandidateEntry>> {
  const result: Partial<Record<CandidateModel, CandidateEntry>> = {};
  for (const model of ['nb3', 'gpt-image'] as const) {
    const raw = byModel[model];
    if (!isRecord(raw) || typeof raw.id !== 'string') {
      continue;
    }
    const sprite = parseSpriteEntry(raw.id, raw);
    const audit = isRecord(raw.audit) ? (raw.audit as unknown as CandidateAuditSummary) : undefined;
    result[model] = audit ? { ...sprite, audit } : sprite;
  }
  return result;
}

export async function loadViewerData(baseUrl: string): Promise<ViewerData> {
  const manifest = await fetchManifest(baseUrl);
  let candidates: CandidateIndex = { slots: {} };
  try {
    const response = await fetch(resolveAssetUrl(baseUrl, 'assets/candidates/index.json'), { cache: 'no-cache' });
    if (response.ok) {
      candidates = parseCandidateIndex(await response.json());
    }
  } catch {
    candidates = { slots: {} };
  }
  return { baseUrl, manifest, candidates };
}

export function resolveViewerSprite(data: ViewerData, slotId: string, source: ViewerSource): SpriteEntry | null {
  if (source === 'active') {
    return data.manifest.sprites[slotId] ?? null;
  }
  return data.candidates.slots[slotId]?.[source] ?? null;
}

export function candidateAudit(data: ViewerData, slotId: string, model: CandidateModel): CandidateAuditSummary | null {
  return data.candidates.slots[slotId]?.[model]?.audit ?? null;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadSpriteImage(data: ViewerData, sprite: SpriteEntry): Promise<HTMLImageElement> {
  const url = resolveAssetUrl(data.baseUrl, sprite.src);
  let pending = imageCache.get(url);
  if (!pending) {
    pending = loadImage(url);
    imageCache.set(url, pending);
  }
  return pending;
}

const boundsCache = new Map<string, FrameBounds | null>();

export interface FrameBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function measureFrameBounds(
  image: HTMLImageElement,
  sx: number,
  sy: number,
  width: number,
  height: number,
): FrameBounds | null {
  const key = `${image.src}|${sx}|${sy}|${width}|${height}`;
  if (boundsCache.has(key)) {
    return boundsCache.get(key) ?? null;
  }
  const scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  const context = scratch.getContext('2d', { willReadFrequently: true });
  if (!context) {
    return null;
  }
  context.drawImage(image, sx, sy, width, height, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((pixels[(y * width + x) * 4 + 3] ?? 0) > 0) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const bounds = maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  boundsCache.set(key, bounds);
  return bounds;
}

export function create2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D context unavailable.');
  }
  context.imageSmoothingEnabled = false;
  return context;
}

export function paintBackground(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  kind: BackgroundKind,
  poolTile?: { image: HTMLImageElement; sprite: SpriteEntry },
): void {
  if (kind === 'dark') {
    context.fillStyle = '#14141C';
    context.fillRect(0, 0, width, height);
    return;
  }
  if (kind === 'magenta') {
    context.fillStyle = '#FF00FF';
    context.fillRect(0, 0, width, height);
    return;
  }
  if (kind === 'pool' && poolTile) {
    context.fillStyle = '#1A2630';
    context.fillRect(0, 0, width, height);
    const tileWidth = poolTile.sprite.frameWidth;
    const tileHeight = poolTile.sprite.frameHeight;
    for (let row = -1; row <= Math.ceil(height / (tileHeight / 2)) + 1; row += 1) {
      for (let column = -1; column <= Math.ceil(width / tileWidth) + 1; column += 1) {
        const x = column * tileWidth + (row % 2 === 0 ? 0 : tileWidth / 2) - tileWidth / 2;
        const y = row * (tileHeight / 2) - tileHeight / 2;
        context.drawImage(poolTile.image, 0, 0, tileWidth, tileHeight, Math.round(x), Math.round(y), tileWidth, tileHeight);
      }
    }
    return;
  }
  const cell = 8;
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      context.fillStyle = (x / cell + y / cell) % 2 === 0 ? '#3A3F4B' : '#2C303A';
      context.fillRect(x, y, cell, cell);
    }
  }
}

export function blitStage(
  target: CanvasRenderingContext2D,
  stage: HTMLCanvasElement,
  zoom: number,
): void {
  const canvas = target.canvas;
  const width = stage.width * zoom;
  const height = stage.height * zoom;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  target.imageSmoothingEnabled = false;
  target.clearRect(0, 0, width, height);
  target.drawImage(stage, 0, 0, width, height);
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

export function labeled(label: string, control: HTMLElement): HTMLLabelElement {
  return element('label', { class: 'control' }, [element('span', {}, [label]), control]);
}

export function selectControl<T extends string>(
  options: readonly { value: T; label: string }[],
  initial: T,
  onChange: (value: T) => void,
): HTMLSelectElement {
  const select = element('select');
  for (const option of options) {
    const optionNode = element('option', { value: option.value }, [option.label]);
    select.append(optionNode);
  }
  select.value = initial;
  select.addEventListener('change', () => onChange(select.value as T));
  return select;
}

export function rangeControl(
  min: number,
  max: number,
  initial: number,
  onChange: (value: number) => void,
): HTMLInputElement {
  const input = element('input', { type: 'range', min: String(min), max: String(max), step: '1' });
  input.value = String(initial);
  input.addEventListener('input', () => onChange(Number(input.value)));
  return input;
}

export function checkboxControl(initial: boolean, onChange: (value: boolean) => void): HTMLInputElement {
  const input = element('input', { type: 'checkbox' });
  input.checked = initial;
  input.addEventListener('change', () => onChange(input.checked));
  return input;
}

export function buttonControl(label: string, onClick: () => void): HTMLButtonElement {
  const button = element('button', { type: 'button' }, [label]);
  button.addEventListener('click', onClick);
  return button;
}

export interface Inspector {
  root: HTMLElement;
  activate(): void;
  deactivate(): void;
}

export function animationLoop(onFrame: (now: number) => void): { start(): void; stop(): void } {
  let handle = 0;
  const tick = (now: number) => {
    onFrame(now);
    handle = requestAnimationFrame(tick);
  };
  return {
    start() {
      if (handle === 0) {
        handle = requestAnimationFrame(tick);
      }
    },
    stop() {
      cancelAnimationFrame(handle);
      handle = 0;
    },
  };
}

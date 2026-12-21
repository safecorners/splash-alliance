export const MERC_IDS = ['merc_rex', 'merc_vix', 'merc_kai', 'merc_bruno', 'merc_maya', 'merc_otto'] as const;
export type MercId = (typeof MERC_IDS)[number];

export const SOURCE_DIRECTIONS = ['SE', 'NE'] as const;
export type SourceDirection = (typeof SOURCE_DIRECTIONS)[number];

export const MERC_ACTIONS = ['idle', 'walk', 'crouch', 'shoot', 'soaked'] as const;
export type MercAction = (typeof MERC_ACTIONS)[number];

export const ASSET_SOURCES = ['nb3', 'gpt-image', 'placeholder'] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];

export const SPRITE_KINDS = ['merc', 'portrait', 'tile', 'prop', 'propTall', 'fx'] as const;
export type SpriteKind = (typeof SPRITE_KINDS)[number];

export const TILE_SLOT_IDS = ['tile_nonslip', 'tile_deck', 'tile_water'] as const;
export type TileSlotId = (typeof TILE_SLOT_IDS)[number];

export const PROP_SLOT_IDS = [
  'prop_sunbed',
  'prop_flamingo',
  'prop_icebox',
  'prop_umbrella',
  'prop_lifeguard',
] as const;
export type PropSlotId = (typeof PROP_SLOT_IDS)[number];

export const FX_SLOT_IDS = ['fx_splash'] as const;

export type CoverLevel = 'half' | 'full';

export function mercSheetSlotId(mercId: MercId, direction: SourceDirection): string {
  return `${mercId}_${direction.toLowerCase()}`;
}

export function portraitSlotId(mercId: MercId): string {
  return `portrait_${mercId.replace('merc_', '')}`;
}

export const REQUIRED_SLOT_IDS: readonly string[] = [
  ...MERC_IDS.flatMap((mercId) => SOURCE_DIRECTIONS.map((direction) => mercSheetSlotId(mercId, direction))),
  ...MERC_IDS.map(portraitSlotId),
  ...TILE_SLOT_IDS,
  ...PROP_SLOT_IDS,
  ...FX_SLOT_IDS,
];

export interface AnimationTrack {
  row: number;
  frames: number;
}

export interface SpriteEntry {
  id: string;
  kind: SpriteKind;
  src: string;
  source: AssetSource;
  frameWidth: number;
  frameHeight: number;
  anchorX: number;
  anchorY: number;
  columns: number;
  rows: number;
  animations: Record<string, AnimationTrack>;
  mercId?: MercId;
  direction?: SourceDirection;
  cover?: CoverLevel;
}

export interface AssetManifest {
  version: number;
  tile: { width: number; height: number };
  sprites: Record<string, SpriteEntry>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requirePositiveInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return value;
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value;
}

function requireOneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new Error(`${label} must be one of ${allowed.join(', ')}.`);
  }
  return value as T;
}

function parseAnimations(value: unknown, label: string, rows: number, columns: number): Record<string, AnimationTrack> {
  if (!isRecord(value) || Object.keys(value).length === 0) {
    throw new Error(`${label}.animations must be a non-empty object.`);
  }
  const tracks: Record<string, AnimationTrack> = {};
  for (const [name, track] of Object.entries(value)) {
    if (!isRecord(track)) {
      throw new Error(`${label}.animations.${name} must be an object.`);
    }
    const row = requireNonNegativeInteger(track.row, `${label}.animations.${name}.row`);
    const frames = requirePositiveInteger(track.frames, `${label}.animations.${name}.frames`);
    if (row >= rows || frames > columns) {
      throw new Error(`${label}.animations.${name} exceeds the sheet grid.`);
    }
    tracks[name] = { row, frames };
  }
  return tracks;
}

export function parseSpriteEntry(id: string, value: unknown): SpriteEntry {
  const label = `sprites.${id}`;
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object.`);
  }
  if (value.id !== id) {
    throw new Error(`${label}.id must equal its key.`);
  }
  if (typeof value.src !== 'string' || !value.src.endsWith('.png')) {
    throw new Error(`${label}.src must be a PNG path.`);
  }
  const kind = requireOneOf(value.kind, SPRITE_KINDS, `${label}.kind`);
  const frameWidth = requirePositiveInteger(value.frameWidth, `${label}.frameWidth`);
  const frameHeight = requirePositiveInteger(value.frameHeight, `${label}.frameHeight`);
  const anchorX = requireNonNegativeInteger(value.anchorX, `${label}.anchorX`);
  const anchorY = requireNonNegativeInteger(value.anchorY, `${label}.anchorY`);
  if (anchorX > frameWidth || anchorY > frameHeight) {
    throw new Error(`${label} anchor must lie inside the frame.`);
  }
  const columns = requirePositiveInteger(value.columns, `${label}.columns`);
  const rows = requirePositiveInteger(value.rows, `${label}.rows`);
  const entry: SpriteEntry = {
    id,
    kind,
    src: value.src,
    source: requireOneOf(value.source, ASSET_SOURCES, `${label}.source`),
    frameWidth,
    frameHeight,
    anchorX,
    anchorY,
    columns,
    rows,
    animations: parseAnimations(value.animations, label, rows, columns),
  };
  if (value.mercId !== undefined) {
    entry.mercId = requireOneOf(value.mercId, MERC_IDS, `${label}.mercId`);
  }
  if (value.direction !== undefined) {
    entry.direction = requireOneOf(value.direction, SOURCE_DIRECTIONS, `${label}.direction`);
  }
  if (value.cover !== undefined) {
    entry.cover = requireOneOf(value.cover, ['half', 'full'] as const, `${label}.cover`);
  }
  if (kind === 'merc') {
    for (const action of MERC_ACTIONS) {
      if (!entry.animations[action]) {
        throw new Error(`${label} is missing the ${action} animation.`);
      }
    }
    if (!entry.mercId || !entry.direction) {
      throw new Error(`${label} merc sheets need mercId and direction.`);
    }
  }
  return entry;
}

export function parseManifest(value: unknown): AssetManifest {
  if (!isRecord(value)) {
    throw new Error('Manifest must be an object.');
  }
  const version = requirePositiveInteger(value.version, 'version');
  if (!isRecord(value.tile)) {
    throw new Error('tile must be an object.');
  }
  const tile = {
    width: requirePositiveInteger(value.tile.width, 'tile.width'),
    height: requirePositiveInteger(value.tile.height, 'tile.height'),
  };
  if (!isRecord(value.sprites)) {
    throw new Error('sprites must be an object.');
  }
  const sprites: Record<string, SpriteEntry> = {};
  for (const [id, entry] of Object.entries(value.sprites)) {
    sprites[id] = parseSpriteEntry(id, entry);
  }
  const missing = REQUIRED_SLOT_IDS.filter((slotId) => !sprites[slotId]);
  if (missing.length > 0) {
    throw new Error(`Manifest is missing slots: ${missing.join(', ')}.`);
  }
  return { version, tile, sprites };
}

export function getSprite(manifest: AssetManifest, slotId: string): SpriteEntry {
  const sprite = manifest.sprites[slotId];
  if (!sprite) {
    throw new Error(`Unknown sprite slot ${slotId}.`);
  }
  return sprite;
}

export function resolveAssetUrl(baseUrl: string, src: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}${src.replace(/^\/+/, '')}`;
}

export async function fetchManifest(baseUrl: string, manifestPath = 'assets/manifest.json'): Promise<AssetManifest> {
  const response = await fetch(resolveAssetUrl(baseUrl, manifestPath), { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Failed to load manifest: HTTP ${response.status}.`);
  }
  return parseManifest(await response.json());
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolvePromise, rejectPromise) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolvePromise(image);
    image.onerror = () => rejectPromise(new Error(`Failed to load image ${url}.`));
    image.src = url;
  });
}

export type SpriteImageMap = Map<string, HTMLImageElement>;

export async function loadSpriteImages(manifest: AssetManifest, baseUrl: string): Promise<SpriteImageMap> {
  const entries = await Promise.all(
    Object.values(manifest.sprites).map(
      async (sprite) => [sprite.id, await loadImage(resolveAssetUrl(baseUrl, sprite.src))] as const,
    ),
  );
  return new Map(entries);
}

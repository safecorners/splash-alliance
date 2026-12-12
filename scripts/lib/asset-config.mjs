import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
export const CONFIG_PATH = resolve(PROJECT_ROOT, 'assets', 'pipeline.config.json');
export const SELECTION_PATH = resolve(PROJECT_ROOT, 'assets', 'selection.json');
export const RAW_ROOT = resolve(PROJECT_ROOT, 'assets', 'raw');
export const PLACEHOLDER_ROOT = resolve(PROJECT_ROOT, 'assets', 'placeholders');
export const PUBLIC_ASSETS_ROOT = resolve(PROJECT_ROOT, 'public', 'assets');
export const ACTIVE_ROOT = resolve(PUBLIC_ASSETS_ROOT, 'active');
export const CANDIDATE_ROOT = resolve(PUBLIC_ASSETS_ROOT, 'candidates');
export const MANIFEST_PATH = resolve(PUBLIC_ASSETS_ROOT, 'manifest.json');
export const CANDIDATE_INDEX_PATH = resolve(CANDIDATE_ROOT, 'index.json');
export const AUDIT_REPORT_PATH = resolve(PROJECT_ROOT, 'reports', 'asset-audit.json');

export const PLACEHOLDER_SOURCE = 'placeholder';
export const ALLOWED_SOURCES = ['nb3', 'gpt-image', PLACEHOLDER_SOURCE];

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadPipelineConfig(path = CONFIG_PATH) {
  return readJson(path);
}

export function loadSelection(config, path = SELECTION_PATH) {
  const rawSelection = readJson(path);
  const selection = {};
  for (const slotId of Object.keys(config.slots)) {
    const chosen = rawSelection[slotId] ?? PLACEHOLDER_SOURCE;
    if (!ALLOWED_SOURCES.includes(chosen)) {
      throw new Error(`Invalid selection "${chosen}" for slot ${slotId}.`);
    }
    selection[slotId] = chosen;
  }
  for (const slotId of Object.keys(rawSelection)) {
    if (!(slotId in config.slots)) {
      throw new Error(`Selection references unknown slot ${slotId}.`);
    }
  }
  return selection;
}

function resolveActions(config, slotOverrides) {
  const overrides = slotOverrides.actionColumns ?? {};
  return config.actions.map((action) => ({
    name: action.name,
    row: action.row,
    columns: overrides[action.name] ?? action.columns,
  }));
}

export function resolveSlotSpec(config, slotId) {
  const slot = config.slots[slotId];
  if (!slot) {
    throw new Error(`Unknown slot ${slotId}.`);
  }
  const kindSpec = config.kinds[slot.kind];
  if (!kindSpec) {
    throw new Error(`Unknown kind ${slot.kind} for slot ${slotId}.`);
  }
  const merged = { ...config.defaults, ...kindSpec, ...slot, id: slotId };
  if (merged.layout === 'actionGrid') {
    const actions = resolveActions(config, slot);
    const columns = Math.max(...actions.map((action) => action.columns.length));
    return {
      ...merged,
      actions,
      sheetColumns: columns,
      sheetRows: actions.length,
      animations: Object.fromEntries(
        actions.map((action, index) => [action.name, { row: index, frames: action.columns.length }]),
      ),
    };
  }
  const frames = merged.frames ?? 1;
  return {
    ...merged,
    actions: [{ name: 'default', row: 0, columns: Array.from({ length: frames }, (_, index) => index) }],
    sheetColumns: frames,
    sheetRows: 1,
    animations: { default: { row: 0, frames } },
  };
}

export function listSlotIds(config) {
  return Object.keys(config.slots);
}

export function sheetSize(spec) {
  return { width: spec.sheetColumns * spec.frameWidth, height: spec.sheetRows * spec.frameHeight };
}

export function buildManifestEntry(spec, src, source) {
  const entry = {
    id: spec.id,
    kind: spec.kind,
    src,
    source,
    frameWidth: spec.frameWidth,
    frameHeight: spec.frameHeight,
    anchorX: spec.anchorX,
    anchorY: spec.anchorY,
    columns: spec.sheetColumns,
    rows: spec.sheetRows,
    animations: spec.animations,
  };
  if (spec.mercId) {
    entry.mercId = spec.mercId;
  }
  if (spec.direction) {
    entry.direction = spec.direction;
  }
  if (spec.cover) {
    entry.cover = spec.cover;
  }
  return entry;
}

import { existsSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  ACTIVE_ROOT,
  CANDIDATE_ROOT,
  MANIFEST_PATH,
  PLACEHOLDER_ROOT,
  PLACEHOLDER_SOURCE,
  buildManifestEntry,
  listSlotIds,
  loadSelection,
  resolveSlotSpec,
} from './asset-config.mjs';

export function candidatePath(model, slotId) {
  return resolve(CANDIDATE_ROOT, model, `${slotId}.png`);
}

export function placeholderPath(slotId) {
  return resolve(PLACEHOLDER_ROOT, `${slotId}.png`);
}

export function resolveActiveSource(selectedSource, slotId) {
  if (selectedSource !== PLACEHOLDER_SOURCE && existsSync(candidatePath(selectedSource, slotId))) {
    return { source: selectedSource, path: candidatePath(selectedSource, slotId), fellBack: false };
  }
  if (!existsSync(placeholderPath(slotId))) {
    throw new Error(`Placeholder missing for ${slotId}. Run npm run assets:placeholders first.`);
  }
  return {
    source: PLACEHOLDER_SOURCE,
    path: placeholderPath(slotId),
    fellBack: selectedSource !== PLACEHOLDER_SOURCE,
  };
}

export async function assembleActivePack(config) {
  const selection = loadSelection(config);
  await rm(ACTIVE_ROOT, { recursive: true, force: true });
  await mkdir(ACTIVE_ROOT, { recursive: true });
  const sprites = {};
  const assembly = {};
  for (const slotId of listSlotIds(config)) {
    const spec = resolveSlotSpec(config, slotId);
    const resolved = resolveActiveSource(selection[slotId], slotId);
    await copyFile(resolved.path, resolve(ACTIVE_ROOT, `${slotId}.png`));
    sprites[slotId] = buildManifestEntry(spec, `assets/active/${slotId}.png`, resolved.source);
    assembly[slotId] = {
      selected: selection[slotId],
      active: resolved.source,
      fellBack: resolved.fellBack,
    };
  }
  const manifest = {
    version: config.version,
    tile: config.tile,
    sprites,
  };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, assembly };
}

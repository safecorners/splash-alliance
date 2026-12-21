import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { alignFrameToAnchor, placeWithOffset } from './lib/anchor.mjs';
import { assembleActivePack, candidatePath } from './lib/assemble.mjs';
import {
  ACTIVE_ROOT,
  AUDIT_REPORT_PATH,
  CANDIDATE_INDEX_PATH,
  CANDIDATE_ROOT,
  PROJECT_ROOT,
  RAW_ROOT,
  buildManifestEntry,
  listSlotIds,
  loadPipelineConfig,
  resolveSlotSpec,
  sheetSize,
} from './lib/asset-config.mjs';
import { auditSheet } from './lib/audit.mjs';
import {
  applyDiamondMask,
  createDiamondMask,
  erodeMaskEdge,
  fillTransparentFromNeighbors,
  removeBackground,
  resizeNearest,
  round,
  scaleNearest,
  sliceAdaptiveGrid,
  sliceGridCell,
  trimToContent,
} from './lib/pipeline-core.mjs';
import { readRaster, writeRaster } from './lib/png-io.mjs';
import { blit, createRaster, cropRaster, opaqueBounds } from './lib/raster.mjs';

function cleanupOptions(spec) {
  return {
    chromaKey: spec.chromaKey,
    keyTolerance: spec.keyTolerance,
    despillThreshold: spec.despillThreshold,
    smartAlphaTransparentRatio: spec.smartAlphaTransparentRatio,
    alphaThreshold: spec.alphaThreshold,
    allowSemiTransparent: spec.kind === 'fx',
    minComponentPixels: spec.minComponentPixels,
    fringePasses: spec.fringePasses,
    purgeKeyHue: spec.purgeKeyHue === true,
  };
}

function cleanRaster(raster, spec) {
  if (!spec.removeBackground) {
    return { raster, stats: { mode: 'none' } };
  }
  return removeBackground(raster, cleanupOptions(spec));
}

function rawSheetPath(model, slotId) {
  return resolve(RAW_ROOT, model, `${slotId}.png`);
}

function rawStripPath(model, slotId, actionName) {
  return resolve(RAW_ROOT, model, `${slotId}_${actionName}.png`);
}

export function findRawSource(model, spec) {
  const sheetPath = rawSheetPath(model, spec.id);
  if (existsSync(sheetPath)) {
    return { type: 'sheet', paths: [sheetPath] };
  }
  if (spec.layout !== 'actionGrid') {
    return null;
  }
  const stripPaths = spec.actions.map((action) => rawStripPath(model, spec.id, action.name));
  if (stripPaths.every((path) => existsSync(path))) {
    return { type: 'strips', paths: stripPaths };
  }
  return null;
}

async function collectMercCells(rawSource, spec) {
  const cleanupStats = [];
  const cells = {};
  if (rawSource.type === 'sheet') {
    const cleaned = cleanRaster(await readRaster(rawSource.paths[0]), spec);
    cleanupStats.push(cleaned.stats);
    const grid = sliceAdaptiveGrid(cleaned.raster, spec.rawGrid.columns, spec.rawGrid.rows, spec.cellInset);
    for (const action of spec.actions) {
      cells[action.name] = action.columns.map((column) => trimToContent(grid[action.row][column]));
    }
    return { cells, cleanupStats };
  }
  for (const [actionIndex, action] of spec.actions.entries()) {
    const cleaned = cleanRaster(await readRaster(rawSource.paths[actionIndex]), spec);
    cleanupStats.push(cleaned.stats);
    const [rowCells] = sliceAdaptiveGrid(cleaned.raster, spec.rawGrid.columns, 1, spec.cellInset);
    cells[action.name] = action.columns.map((column) => trimToContent(rowCells[column]));
  }
  return { cells, cleanupStats };
}

export function computeReferenceScale(cells, spec) {
  const referenceHeights = (cells[spec.referenceAction] ?? [])
    .filter(Boolean)
    .map((cell) => cell.height);
  const fallbackHeights = Object.values(cells)
    .flat()
    .filter(Boolean)
    .map((cell) => cell.height);
  const heights = referenceHeights.length > 0 ? referenceHeights : fallbackHeights;
  if (heights.length === 0) {
    return null;
  }
  return spec.targetHeight / Math.max(...heights);
}

export function assembleMercSheet(cells, spec) {
  const size = sheetSize(spec);
  const sheet = createRaster(size.width, size.height);
  const scale = computeReferenceScale(cells, spec);
  const clippedPixels = {};
  if (scale === null) {
    return { sheet, scale: 0, clippedPixels };
  }
  spec.actions.forEach((action, rowIndex) => {
    cells[action.name].forEach((cell, frameIndex) => {
      if (!cell) {
        return;
      }
      const aligned = alignFrameToAnchor(scaleNearest(cell, scale), {
        frameWidth: spec.frameWidth,
        frameHeight: spec.frameHeight,
        anchorX: spec.anchorX,
        anchorY: spec.anchorY,
        mode: spec.anchorMode,
        footBandRatio: spec.footBandRatio,
      });
      clippedPixels[`${action.name}:${frameIndex}`] = aligned.clippedPixels;
      blit(aligned.frame, sheet, frameIndex * spec.frameWidth, rowIndex * spec.frameHeight);
    });
  });
  return { sheet, scale: round(scale, 4), clippedPixels };
}

function sliceStripCells(raster, spec) {
  return Array.from({ length: spec.sheetColumns }, (_, column) =>
    sliceGridCell(raster, spec.rawGrid.columns, spec.rawGrid.rows, column, 0, spec.rawGrid.columns > 1 ? spec.cellInset : 0),
  );
}

export function buildPortraitFrame(raster, spec) {
  const side = Math.min(raster.width, raster.height);
  const square = cropRaster(
    raster,
    Math.floor((raster.width - side) / 2),
    Math.floor((raster.height - side) / 2),
    side,
    side,
  );
  return { frame: resizeNearest(square, spec.frameWidth, spec.frameHeight), scale: spec.frameWidth / side };
}

export function buildTileFrame(cell, spec) {
  const trimmed = trimToContent(cell);
  if (!trimmed) {
    return { frame: createRaster(spec.frameWidth, spec.frameHeight), scale: 0 };
  }
  const mask = createDiamondMask(spec.frameWidth, spec.frameHeight);
  const stretched = applyDiamondMask(resizeNearest(trimmed, spec.frameWidth, spec.frameHeight));
  const eroded = erodeMaskEdge(stretched, mask, spec.tileEdgeErodePx ?? 0);
  const filled = fillTransparentFromNeighbors(eroded, mask);
  return { frame: applyDiamondMask(filled), scale: spec.frameWidth / trimmed.width };
}

export function buildPropFrame(cell, spec) {
  const trimmed = trimToContent(cell);
  if (!trimmed) {
    return { frame: createRaster(spec.frameWidth, spec.frameHeight), scale: 0, clippedPixels: 0 };
  }
  const scale = Math.min(spec.maxWidth / trimmed.width, spec.maxHeight / trimmed.height);
  const aligned = alignFrameToAnchor(scaleNearest(trimmed, scale), {
    frameWidth: spec.frameWidth,
    frameHeight: spec.frameHeight,
    anchorX: spec.anchorX,
    anchorY: spec.anchorY,
    mode: spec.anchorMode,
  });
  return { frame: aligned.frame, scale, clippedPixels: aligned.clippedPixels };
}

export function buildUnionFitFrames(cells, spec) {
  const bounds = cells.map((cell) => opaqueBounds(cell)).filter(Boolean);
  if (bounds.length === 0) {
    return { frames: cells.map(() => createRaster(spec.frameWidth, spec.frameHeight)), scale: 0 };
  }
  const left = Math.min(...bounds.map((bound) => bound.x));
  const top = Math.min(...bounds.map((bound) => bound.y));
  const right = Math.max(...bounds.map((bound) => bound.x + bound.width));
  const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height));
  const unionWidth = right - left;
  const unionHeight = bottom - top;
  const scale = Math.min(spec.maxWidth / unionWidth, spec.maxHeight / unionHeight);
  const scaledWidth = Math.round(unionWidth * scale);
  const scaledHeight = Math.round(unionHeight * scale);
  const offsetX = spec.anchorX - Math.round(scaledWidth / 2);
  const offsetY = spec.anchorY - Math.round(scaledHeight / 2);
  const frames = cells.map((cell) => {
    const cropped = cropRaster(cell, left, top, unionWidth, unionHeight);
    return placeWithOffset(resizeNearest(cropped, scaledWidth, scaledHeight), spec.frameWidth, spec.frameHeight, offsetX, offsetY).frame;
  });
  return { frames, scale };
}

async function processStripSlot(rawSource, spec) {
  const raw = await readRaster(rawSource.paths[0]);
  const size = sheetSize(spec);
  const sheet = createRaster(size.width, size.height);
  const clippedPixels = {};
  if (spec.kind === 'portrait') {
    const portrait = buildPortraitFrame(raw, spec);
    blit(portrait.frame, sheet, 0, 0);
    return { sheet, scale: round(portrait.scale, 4), clippedPixels, cleanupStats: [{ mode: 'none' }] };
  }
  const cleaned = cleanRaster(raw, spec);
  const cells = sliceStripCells(cleaned.raster, spec);
  let scale = 0;
  if (spec.scaleMode === 'unionFit') {
    const result = buildUnionFitFrames(cells, spec);
    result.frames.forEach((frame, index) => blit(frame, sheet, index * spec.frameWidth, 0));
    scale = result.scale;
  } else {
    cells.forEach((cell, index) => {
      const result = spec.kind === 'tile' ? buildTileFrame(cell, spec) : buildPropFrame(cell, spec);
      blit(result.frame, sheet, index * spec.frameWidth, 0);
      clippedPixels[`default:${index}`] = result.clippedPixels ?? 0;
      scale = result.scale;
    });
  }
  return { sheet, scale: round(scale, 4), clippedPixels, cleanupStats: [cleaned.stats] };
}

export async function processSlot(rawSource, spec) {
  if (spec.layout === 'actionGrid') {
    const { cells, cleanupStats } = await collectMercCells(rawSource, spec);
    const assembled = assembleMercSheet(cells, spec);
    return { ...assembled, cleanupStats };
  }
  return processStripSlot(rawSource, spec);
}

function summarizeCleanup(cleanupStats) {
  return cleanupStats.map((stats) => ({ ...stats }));
}

function toProjectPath(path) {
  return relative(PROJECT_ROOT, path);
}

async function processCandidates(config) {
  const candidates = {};
  const candidateIndex = {};
  for (const model of config.models) {
    candidates[model] = {};
    for (const slotId of listSlotIds(config)) {
      const spec = resolveSlotSpec(config, slotId);
      const rawSource = findRawSource(model, spec);
      if (!rawSource) {
        continue;
      }
      const processed = await processSlot(rawSource, spec);
      const outputPath = candidatePath(model, slotId);
      await writeRaster(processed.sheet, outputPath);
      const audit = auditSheet(processed.sheet, spec, config.audit, { clippedPixels: processed.clippedPixels });
      candidates[model][slotId] = {
        raw: rawSource.paths.map(toProjectPath),
        output: toProjectPath(outputPath),
        scale: processed.scale,
        cleanup: summarizeCleanup(processed.cleanupStats),
        ...audit,
      };
      candidateIndex[slotId] ??= {};
      candidateIndex[slotId][model] = {
        ...buildManifestEntry(spec, `assets/candidates/${model}/${slotId}.png`, model),
        audit: {
          validFrameCount: audit.validFrameCount,
          frameCount: audit.frameCount,
          maxHeightDeltaPx: audit.maxHeightDeltaPx,
          medianCoverage: audit.medianCoverage,
          issueCount: audit.issues.length,
          seamScore: audit.seam?.continuityScore ?? null,
        },
      };
      console.log(`  [${model}] ${slotId} → 프레임 ${audit.validFrameCount}/${audit.frameCount}, 이슈 ${audit.issues.length}건`);
    }
  }
  return { candidates, candidateIndex };
}

async function auditActivePack(config, assembly) {
  const active = {};
  for (const slotId of listSlotIds(config)) {
    const spec = resolveSlotSpec(config, slotId);
    const sheet = await readRaster(resolve(ACTIVE_ROOT, `${slotId}.png`));
    active[slotId] = {
      ...assembly[slotId],
      ...auditSheet(sheet, spec, config.audit),
    };
  }
  return active;
}

function collectIssues(scope, slotAudits) {
  return Object.entries(slotAudits).flatMap(([slotId, audit]) =>
    audit.issues.map((issue) => ({ scope, slotId, ...issue })),
  );
}

async function main() {
  const config = loadPipelineConfig();
  await rm(CANDIDATE_ROOT, { recursive: true, force: true });
  await mkdir(CANDIDATE_ROOT, { recursive: true });
  console.log('후보 에셋 처리 중...');
  const { candidates, candidateIndex } = await processCandidates(config);
  await writeFile(CANDIDATE_INDEX_PATH, `${JSON.stringify({ version: config.version, slots: candidateIndex }, null, 2)}\n`);
  const { assembly } = await assembleActivePack(config);
  const active = await auditActivePack(config, assembly);
  const issues = [
    ...Object.entries(candidates).flatMap(([model, slots]) => collectIssues(`candidate:${model}`, slots)),
    ...collectIssues('active', active),
  ];
  const report = {
    version: config.version,
    thresholds: config.audit,
    summary: {
      candidateCount: Object.values(candidates).reduce((sum, slots) => sum + Object.keys(slots).length, 0),
      activeSources: Object.fromEntries(Object.entries(assembly).map(([slotId, entry]) => [slotId, entry.active])),
      fallbacks: Object.entries(assembly)
        .filter(([, entry]) => entry.fellBack)
        .map(([slotId]) => slotId),
      issueCount: issues.length,
    },
    issues,
    candidates,
    active,
  };
  await mkdir(dirname(AUDIT_REPORT_PATH), { recursive: true });
  await writeFile(AUDIT_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `완료: 후보 ${report.summary.candidateCount}개 · 폴백 ${report.summary.fallbacks.length}개 · 감사 이슈 ${issues.length}건 → ${toProjectPath(AUDIT_REPORT_PATH)}`,
  );
  for (const issue of issues) {
    console.log(`  ! ${issue.scope} ${issue.slotId} ${issue.type} ${JSON.stringify(issue)}`);
  }
  if (process.argv.includes('--strict') && issues.length > 0) {
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isDirectRun) {
  await main();
}

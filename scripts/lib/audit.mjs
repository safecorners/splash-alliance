import { computeAnchorOffset } from './anchor.mjs';
import { measureCarpetGaps, measureDiamondMask, measureTileSeam, round } from './pipeline-core.mjs';
import { countOpaquePixels, cropRaster, opaqueBounds } from './raster.mjs';

const ANCHORED_KINDS = new Set(['merc', 'prop', 'propTall']);

export function extractFrame(sheet, spec, row, column) {
  return cropRaster(sheet, column * spec.frameWidth, row * spec.frameHeight, spec.frameWidth, spec.frameHeight);
}

export function anchorModeForKind(kind) {
  if (kind === 'merc') {
    return 'foot';
  }
  return ANCHORED_KINDS.has(kind) ? 'bottomCenter' : null;
}

export function measureFrame(frame, spec) {
  const opaquePixels = countOpaquePixels(frame);
  const bounds = opaqueBounds(frame);
  const metrics = {
    opaquePixels,
    coverage: round(opaquePixels / (frame.width * frame.height)),
    width: bounds ? bounds.width : 0,
    height: bounds ? bounds.height : 0,
    bottomY: bounds ? bounds.y + bounds.height - 1 : null,
  };
  const anchorMode = anchorModeForKind(spec.kind);
  if (anchorMode && bounds) {
    const offset = computeAnchorOffset(frame, spec.anchorX, spec.anchorY, anchorMode, spec.footBandRatio);
    metrics.anchorOffset = offset ? [offset.offsetX, offset.offsetY] : null;
  }
  return metrics;
}

function median(values) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function heightJumpLimit(auditConfig, actionName) {
  const limits = auditConfig.maxHeightJumpPx;
  return limits[actionName] ?? limits.default;
}

export function auditSheet(sheet, spec, auditConfig, extras = {}) {
  const frames = [];
  for (const [actionName, track] of Object.entries(spec.animations)) {
    for (let index = 0; index < track.frames; index += 1) {
      const frame = extractFrame(sheet, spec, track.row, index);
      frames.push({
        action: actionName,
        index,
        ...measureFrame(frame, spec),
        clippedPixels: extras.clippedPixels?.[`${actionName}:${index}`] ?? 0,
        frameRaster: frame,
      });
    }
  }

  const issues = [];
  const emptyFrames = frames
    .filter((frame) => frame.opaquePixels < auditConfig.minOpaquePixels)
    .map((frame) => `${frame.action}:${frame.index}`);
  for (const label of emptyFrames) {
    issues.push({ type: 'emptyFrame', frame: label });
  }

  const heightJumps = [];
  let maxHeightDeltaPx = 0;
  const checksHeight = auditConfig.heightCheckedKinds.includes(spec.kind);
  for (const actionName of checksHeight ? Object.keys(spec.animations) : []) {
    const actionFrames = frames.filter((frame) => frame.action === actionName && frame.opaquePixels > 0);
    for (let index = 1; index < actionFrames.length; index += 1) {
      const delta = Math.abs(actionFrames[index].height - actionFrames[index - 1].height);
      maxHeightDeltaPx = Math.max(maxHeightDeltaPx, delta);
      const limit = heightJumpLimit(auditConfig, actionName);
      if (delta > limit) {
        const jump = { action: actionName, from: index - 1, to: index, deltaPx: delta, limitPx: limit };
        heightJumps.push(jump);
        issues.push({ type: 'heightJump', ...jump });
      }
    }
  }

  const coverageOutliers = [];
  const filledFrames = frames.filter((frame) => frame.opaquePixels > 0);
  const medianCoverage = median(filledFrames.map((frame) => frame.coverage));
  if (auditConfig.coverageCheckedKinds.includes(spec.kind) && filledFrames.length > 1 && medianCoverage > 0) {
    const [minRatio, maxRatio] = auditConfig.coverageRatioRange;
    for (const frame of filledFrames) {
      const ratio = round(frame.coverage / medianCoverage);
      if (ratio < minRatio || ratio > maxRatio) {
        const outlier = { frame: `${frame.action}:${frame.index}`, ratio };
        coverageOutliers.push(outlier);
        issues.push({ type: 'coverageOutlier', ...outlier });
      }
    }
  }

  const anchorMisaligned = frames
    .filter((frame) => frame.anchorOffset && (Math.abs(frame.anchorOffset[0]) > 1 || frame.anchorOffset[1] !== 0))
    .map((frame) => ({ frame: `${frame.action}:${frame.index}`, offset: frame.anchorOffset }));
  for (const misaligned of anchorMisaligned) {
    issues.push({ type: 'anchorMisaligned', ...misaligned });
  }

  const tileMetrics = spec.kind === 'tile' ? measureTileFrames(frames.map((frame) => frame.frameRaster)) : null;
  if (tileMetrics) {
    if (tileMetrics.diamondMask.outsideOpaque > 0 || tileMetrics.diamondMask.insideTransparent > 0) {
      issues.push({ type: 'diamondMaskViolation', ...tileMetrics.diamondMask });
    }
    if (tileMetrics.seam.carpetGapPixels > 0) {
      issues.push({ type: 'tileCarpetGap', gapPixels: tileMetrics.seam.carpetGapPixels });
    }
    if (tileMetrics.seam.continuityScore < auditConfig.minTileSeamScore) {
      issues.push({ type: 'tileSeam', score: tileMetrics.seam.continuityScore });
    }
  }

  return {
    kind: spec.kind,
    frameCount: frames.length,
    validFrameCount: frames.length - emptyFrames.length,
    emptyFrames,
    maxHeightDeltaPx,
    heightJumps,
    medianCoverage: round(medianCoverage),
    coverageOutliers,
    anchorMisaligned,
    diamondMask: tileMetrics?.diamondMask ?? null,
    seam: tileMetrics?.seam ?? null,
    issues,
    frames: frames.map(({ frameRaster: _frameRaster, ...metrics }) => metrics),
  };
}

function measureTileFrames(tileFrames) {
  const diamondMask = tileFrames.map((frame) => measureDiamondMask(frame));
  const seams = tileFrames.map((frame) => measureTileSeam(frame));
  const carpetGaps = tileFrames.map((frame) => measureCarpetGaps(frame));
  return {
    diamondMask: {
      outsideOpaque: diamondMask.reduce((sum, entry) => sum + entry.outsideOpaque, 0),
      insideTransparent: diamondMask.reduce((sum, entry) => sum + entry.insideTransparent, 0),
    },
    seam: {
      continuityScore: Math.min(...seams.map((seam) => seam.continuityScore)),
      perFrame: seams,
      carpetGapPixels: carpetGaps.reduce((sum, gaps) => sum + gaps, 0),
    },
  };
}

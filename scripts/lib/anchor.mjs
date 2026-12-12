import { createRaster, getAlpha, getPixel, isInside, opaqueBounds, setPixel } from './raster.mjs';

export function footBandCenterX(raster, bounds, footBandRatio) {
  const bandHeight = Math.max(1, Math.round(bounds.height * footBandRatio));
  const bottom = bounds.y + bounds.height - 1;
  let minX = raster.width;
  let maxX = -1;
  for (let y = bottom - bandHeight + 1; y <= bottom; y += 1) {
    for (let x = bounds.x; x < bounds.x + bounds.width; x += 1) {
      if (getAlpha(raster, x, y) > 0) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
    }
  }
  return (minX + maxX + 1) / 2;
}

export function boundsCenterX(bounds) {
  return bounds.x + bounds.width / 2;
}

export function computeAnchorOffset(raster, anchorX, anchorY, mode, footBandRatio = 0.12) {
  const bounds = opaqueBounds(raster);
  if (!bounds) {
    return null;
  }
  const bottom = bounds.y + bounds.height - 1;
  const centerX = mode === 'foot' ? footBandCenterX(raster, bounds, footBandRatio) : boundsCenterX(bounds);
  return {
    offsetX: anchorX - Math.round(centerX),
    offsetY: anchorY - bottom,
  };
}

export function placeWithOffset(raster, frameWidth, frameHeight, offsetX, offsetY) {
  const frame = createRaster(frameWidth, frameHeight);
  let clippedPixels = 0;
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      if (getAlpha(raster, x, y) === 0) {
        continue;
      }
      const targetX = x + offsetX;
      const targetY = y + offsetY;
      if (isInside(frame, targetX, targetY)) {
        setPixel(frame, targetX, targetY, getPixel(raster, x, y));
      } else {
        clippedPixels += 1;
      }
    }
  }
  return { frame, clippedPixels };
}

export function alignFrameToAnchor(raster, options) {
  const { frameWidth, frameHeight, anchorX, anchorY, mode, footBandRatio } = options;
  const offset = computeAnchorOffset(raster, anchorX, anchorY, mode, footBandRatio);
  if (!offset) {
    return { frame: createRaster(frameWidth, frameHeight), clippedPixels: 0 };
  }
  return placeWithOffset(raster, frameWidth, frameHeight, offset.offsetX, offset.offsetY);
}

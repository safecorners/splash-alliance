import {
  cloneRaster,
  createRaster,
  cropRaster,
  getAlpha,
  getPixel,
  hexToRgba,
  isInside,
  isInsideIsoDiamond,
  opaqueBounds,
  pixelOffset,
  setPixel,
} from './raster.mjs';

const FOUR_NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const EIGHT_NEIGHBORS = [...FOUR_NEIGHBORS, [1, 1], [1, -1], [-1, 1], [-1, -1]];

export const MAX_RGB_DISTANCE = Math.sqrt(3 * 255 * 255);

export function colorDistance(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function transparentRatio(raster, alphaCutoff = 10) {
  let transparent = 0;
  for (let index = 3; index < raster.data.length; index += 4) {
    if (raster.data[index] < alphaCutoff) {
      transparent += 1;
    }
  }
  return transparent / (raster.width * raster.height);
}

export function hasUsableAlpha(raster, minTransparentRatio) {
  return transparentRatio(raster) > minTransparentRatio;
}

export function quantizeAlpha(raster, options = {}) {
  const threshold = options.threshold ?? 128;
  const allowSemiTransparent = options.allowSemiTransparent === true;
  const result = cloneRaster(raster);
  for (let index = 3; index < result.data.length; index += 4) {
    const alpha = result.data[index];
    if (allowSemiTransparent) {
      result.data[index] = alpha < threshold / 2 ? 0 : alpha < threshold + 64 ? 128 : 255;
    } else {
      result.data[index] = alpha < threshold ? 0 : 255;
    }
    if (result.data[index] === 0) {
      result.data[index - 3] = 0;
      result.data[index - 2] = 0;
      result.data[index - 1] = 0;
    }
  }
  return result;
}

function medianChannel(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function sampleCornerColor(raster, patchSize = 4) {
  const samples = [];
  const corners = [
    [0, 0],
    [raster.width - patchSize, 0],
    [0, raster.height - patchSize],
    [raster.width - patchSize, raster.height - patchSize],
  ];
  for (const [cornerX, cornerY] of corners) {
    for (let y = 0; y < patchSize; y += 1) {
      for (let x = 0; x < patchSize; x += 1) {
        if (isInside(raster, cornerX + x, cornerY + y)) {
          samples.push(getPixel(raster, cornerX + x, cornerY + y));
        }
      }
    }
  }
  return [0, 1, 2].map((channel) => medianChannel(samples.map((sample) => sample[channel])));
}

export function detectBackgroundKey(raster, chromaKeyHex, tolerance) {
  const chroma = hexToRgba(chromaKeyHex);
  const corner = sampleCornerColor(raster);
  if (colorDistance(corner, chroma) <= tolerance * 2.5) {
    return { color: chroma, isChroma: true, sampled: corner };
  }
  return { color: corner, isChroma: false, sampled: corner };
}

function effectiveKeyColor(key) {
  return key.isChroma ? key.sampled : key.color;
}

function isKeyLike(rgba, key, tolerance) {
  return (
    colorDistance(rgba, effectiveKeyColor(key)) <= tolerance ||
    (key.isChroma && colorDistance(rgba, key.color) <= tolerance)
  );
}

export function floodFillBackground(raster, key, tolerance) {
  const result = cloneRaster(raster);
  const visited = new Uint8Array(raster.width * raster.height);
  const queue = new Int32Array(raster.width * raster.height);
  let head = 0;
  let tail = 0;
  const enqueue = (x, y) => {
    const index = y * raster.width + x;
    if (visited[index]) {
      return;
    }
    visited[index] = 1;
    const rgba = getPixel(raster, x, y);
    if (rgba[3] === 0 || isKeyLike(rgba, key, tolerance)) {
      queue[tail] = index;
      tail += 1;
    }
  };
  for (let x = 0; x < raster.width; x += 1) {
    enqueue(x, 0);
    enqueue(x, raster.height - 1);
  }
  for (let y = 0; y < raster.height; y += 1) {
    enqueue(0, y);
    enqueue(raster.width - 1, y);
  }
  let removed = 0;
  while (head < tail) {
    const index = queue[head];
    head += 1;
    const x = index % raster.width;
    const y = Math.floor(index / raster.width);
    setPixel(result, x, y, [0, 0, 0, 0]);
    removed += 1;
    for (const [dx, dy] of FOUR_NEIGHBORS) {
      if (isInside(raster, x + dx, y + dy)) {
        enqueue(x + dx, y + dy);
      }
    }
  }
  return { raster: result, removed };
}

export function removeEnclosedKey(raster, key, tolerance) {
  const result = cloneRaster(raster);
  let removed = 0;
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      const rgba = getPixel(raster, x, y);
      if (rgba[3] > 0 && isKeyLike(rgba, key, tolerance)) {
        setPixel(result, x, y, [0, 0, 0, 0]);
        removed += 1;
      }
    }
  }
  return { raster: result, removed };
}

function touchesTransparent(raster, x, y) {
  return EIGHT_NEIGHBORS.some(
    ([dx, dy]) => !isInside(raster, x + dx, y + dy) || getAlpha(raster, x + dx, y + dy) === 0,
  );
}

export function despillFringe(raster, key, tolerance, despillThreshold) {
  const result = cloneRaster(raster);
  let erased = 0;
  let corrected = 0;
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      const rgba = getPixel(raster, x, y);
      if (rgba[3] === 0 || !touchesTransparent(raster, x, y)) {
        continue;
      }
      if (colorDistance(rgba, effectiveKeyColor(key)) <= tolerance * 1.8) {
        setPixel(result, x, y, [0, 0, 0, 0]);
        erased += 1;
        continue;
      }
      if (!key.isChroma) {
        continue;
      }
      const [red, green, blue] = rgba;
      const magentaExcess = Math.min(red, blue) - green;
      if (isMagentaContaminated(rgba, despillThreshold)) {
        setPixel(result, x, y, [red - magentaExcess, green, blue - magentaExcess, rgba[3]]);
        corrected += 1;
      }
    }
  }
  return { raster: result, erased, corrected };
}

export function isMagentaContaminated(rgba, despillThreshold) {
  const [red, green, blue] = rgba;
  return Math.min(red, blue) - green > despillThreshold && Math.abs(red - blue) < 64;
}

export function purgeKeyHue(raster, despillThreshold) {
  const result = cloneRaster(raster);
  let purged = 0;
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      const rgba = getPixel(raster, x, y);
      if (rgba[3] > 0 && isMagentaContaminated(rgba, despillThreshold)) {
        setPixel(result, x, y, [0, 0, 0, 0]);
        purged += 1;
      }
    }
  }
  return { raster: result, purged };
}

export function removeSmallComponents(raster, minPixels) {
  const result = cloneRaster(raster);
  const visited = new Uint8Array(raster.width * raster.height);
  let removedComponents = 0;
  for (let startY = 0; startY < raster.height; startY += 1) {
    for (let startX = 0; startX < raster.width; startX += 1) {
      const startIndex = startY * raster.width + startX;
      if (visited[startIndex] || getAlpha(raster, startX, startY) === 0) {
        continue;
      }
      const component = [startIndex];
      visited[startIndex] = 1;
      for (let cursor = 0; cursor < component.length; cursor += 1) {
        const index = component[cursor];
        const x = index % raster.width;
        const y = Math.floor(index / raster.width);
        for (const [dx, dy] of EIGHT_NEIGHBORS) {
          const nx = x + dx;
          const ny = y + dy;
          if (!isInside(raster, nx, ny)) {
            continue;
          }
          const neighborIndex = ny * raster.width + nx;
          if (!visited[neighborIndex] && getAlpha(raster, nx, ny) > 0) {
            visited[neighborIndex] = 1;
            component.push(neighborIndex);
          }
        }
      }
      if (component.length < minPixels) {
        removedComponents += 1;
        for (const index of component) {
          result.data.fill(0, index * 4, index * 4 + 4);
        }
      }
    }
  }
  return { raster: result, removedComponents };
}

export function removeBackground(raster, options) {
  const stats = {
    mode: 'none',
    removed: 0,
    enclosedRemoved: 0,
    fringeErased: 0,
    fringeCorrected: 0,
    huePurged: 0,
    specks: 0,
  };
  let working = raster;
  if (hasUsableAlpha(raster, options.smartAlphaTransparentRatio)) {
    stats.mode = 'existingAlpha';
    working = quantizeAlpha(raster, {
      threshold: options.alphaThreshold,
      allowSemiTransparent: options.allowSemiTransparent,
    });
  } else {
    const key = detectBackgroundKey(raster, options.chromaKey, options.keyTolerance);
    stats.mode = key.isChroma ? 'chromaKey' : 'cornerSample';
    const filled = floodFillBackground(raster, key, options.keyTolerance);
    working = filled.raster;
    stats.removed = filled.removed;
    if (key.isChroma) {
      const enclosed = removeEnclosedKey(working, key, options.keyTolerance);
      working = enclosed.raster;
      stats.enclosedRemoved = enclosed.removed;
    }
    for (let pass = 0; pass < (options.fringePasses ?? 1); pass += 1) {
      const despilled = despillFringe(working, key, options.keyTolerance, options.despillThreshold);
      working = despilled.raster;
      stats.fringeErased += despilled.erased;
      stats.fringeCorrected += despilled.corrected;
    }
    if (key.isChroma && options.purgeKeyHue) {
      const purged = purgeKeyHue(working, options.despillThreshold);
      working = purged.raster;
      stats.huePurged = purged.purged;
    }
    working = quantizeAlpha(working, { threshold: options.alphaThreshold });
  }
  if (options.minComponentPixels > 1) {
    const cleaned = removeSmallComponents(working, options.minComponentPixels);
    working = cleaned.raster;
    stats.specks = cleaned.removedComponents;
  }
  return { raster: working, stats };
}

export function gridCellRect(raster, columns, rows, column, row, inset = 0) {
  const left = Math.round((column * raster.width) / columns);
  const right = Math.round(((column + 1) * raster.width) / columns);
  const top = Math.round((row * raster.height) / rows);
  const bottom = Math.round(((row + 1) * raster.height) / rows);
  return {
    x: left + inset,
    y: top + inset,
    width: Math.max(1, right - left - inset * 2),
    height: Math.max(1, bottom - top - inset * 2),
  };
}

export function sliceGridCell(raster, columns, rows, column, row, inset = 0) {
  const rect = gridCellRect(raster, columns, rows, column, row, inset);
  return cropRaster(raster, rect.x, rect.y, rect.width, rect.height);
}

function countOpaquePerRow(raster, left, right) {
  const counts = new Int32Array(raster.height);
  for (let y = 0; y < raster.height; y += 1) {
    let count = 0;
    for (let x = left; x < right; x += 1) {
      if (getAlpha(raster, x, y) > 0) {
        count += 1;
      }
    }
    counts[y] = count;
  }
  return counts;
}

function countOpaquePerColumn(raster, top, bottom) {
  const counts = new Int32Array(raster.width);
  for (let x = 0; x < raster.width; x += 1) {
    let count = 0;
    for (let y = top; y < bottom; y += 1) {
      if (getAlpha(raster, x, y) > 0) {
        count += 1;
      }
    }
    counts[x] = count;
  }
  return counts;
}

function findZeroRuns(counts, start, end) {
  const runs = [];
  let cursor = start;
  while (cursor <= end) {
    if (counts[cursor] !== 0) {
      cursor += 1;
      continue;
    }
    const runStart = cursor;
    while (cursor <= end && counts[cursor] === 0) {
      cursor += 1;
    }
    const runEnd = cursor - 1;
    runs.push({
      start: runStart,
      end: runEnd,
      length: runEnd - runStart + 1,
      mid: Math.floor((runStart + runEnd) / 2),
    });
  }
  return runs;
}

function chooseBoundary(counts, nominal, start, end) {
  const runs = findZeroRuns(counts, start, end);
  if (runs.length > 0) {
    runs.sort((a, b) => b.length - a.length || Math.abs(a.mid - nominal) - Math.abs(b.mid - nominal));
    return runs[0].mid;
  }
  let bestPos = nominal;
  let bestValue = counts[nominal];
  for (let pos = start; pos <= end; pos += 1) {
    const value = counts[pos];
    if (value < bestValue || (value === bestValue && Math.abs(pos - nominal) < Math.abs(bestPos - nominal))) {
      bestValue = value;
      bestPos = pos;
    }
  }
  return bestPos;
}

export function detectAxisCuts(counts, divisions) {
  const total = counts.length;
  const cuts = [0];
  const cellSize = total / divisions;
  const radius = Math.max(1, Math.floor(cellSize * 0.35));
  for (let index = 1; index < divisions; index += 1) {
    const nominal = Math.round(index * cellSize);
    const start = Math.max(cuts[index - 1] + 1, nominal - radius);
    const end = Math.min(total - 2, nominal + radius);
    cuts.push(start <= end ? chooseBoundary(counts, nominal, start, end) : nominal);
  }
  cuts.push(total);
  return cuts;
}

export function sliceAdaptiveGrid(raster, columns, rows, inset = 0) {
  const rowCuts = rows > 1 ? detectAxisCuts(countOpaquePerRow(raster, 0, raster.width), rows) : [0, raster.height];
  const grid = [];
  for (let row = 0; row < rows; row += 1) {
    const rawTop = rowCuts[row];
    const rawBottom = rowCuts[row + 1];
    const top = row === 0 ? Math.min(rawBottom - 1, rawTop + inset) : rawTop;
    const bottom = row === rows - 1 ? Math.max(top + 1, rawBottom - inset) : rawBottom;
    const colCuts =
      columns > 1 ? detectAxisCuts(countOpaquePerColumn(raster, top, bottom), columns) : [0, raster.width];
    const rowCells = [];
    for (let column = 0; column < columns; column += 1) {
      const rawLeft = colCuts[column];
      const rawRight = colCuts[column + 1];
      const left = column === 0 ? Math.min(rawRight - 1, rawLeft + inset) : rawLeft;
      const right = column === columns - 1 ? Math.max(left + 1, rawRight - inset) : rawRight;
      rowCells.push(cropRaster(raster, left, top, Math.max(1, right - left), Math.max(1, bottom - top)));
    }
    grid.push(rowCells);
  }
  return grid;
}

export function trimToContent(raster) {
  const bounds = opaqueBounds(raster);
  if (!bounds) {
    return null;
  }
  return cropRaster(raster, bounds.x, bounds.y, bounds.width, bounds.height);
}

export function resizeNearest(raster, width, height) {
  const targetWidth = Math.max(1, Math.round(width));
  const targetHeight = Math.max(1, Math.round(height));
  const result = createRaster(targetWidth, targetHeight);
  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(raster.height - 1, Math.floor(((y + 0.5) * raster.height) / targetHeight));
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(raster.width - 1, Math.floor(((x + 0.5) * raster.width) / targetWidth));
      const sourceOffset = pixelOffset(raster, sourceX, sourceY);
      const targetOffset = pixelOffset(result, x, y);
      result.data[targetOffset] = raster.data[sourceOffset];
      result.data[targetOffset + 1] = raster.data[sourceOffset + 1];
      result.data[targetOffset + 2] = raster.data[sourceOffset + 2];
      result.data[targetOffset + 3] = raster.data[sourceOffset + 3];
    }
  }
  return result;
}

export function scaleNearest(raster, scale) {
  return resizeNearest(raster, raster.width * scale, raster.height * scale);
}

export function createDiamondMask(width, height) {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      mask[y * width + x] = isInsideIsoDiamond(x, y, width, height) ? 1 : 0;
    }
  }
  return mask;
}

export function applyDiamondMask(raster, fillColor = null) {
  const result = cloneRaster(raster);
  const mask = createDiamondMask(raster.width, raster.height);
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      const inside = mask[y * raster.width + x] === 1;
      if (!inside) {
        setPixel(result, x, y, [0, 0, 0, 0]);
      } else if (getAlpha(result, x, y) === 0 && fillColor) {
        setPixel(result, x, y, fillColor);
      }
    }
  }
  return result;
}

export function fillTransparentFromNeighbors(raster, mask) {
  const result = cloneRaster(raster);
  let remaining = true;
  let guard = raster.width + raster.height;
  while (remaining && guard > 0) {
    remaining = false;
    guard -= 1;
    const snapshot = cloneRaster(result);
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        if (mask[y * raster.width + x] !== 1 || getAlpha(snapshot, x, y) > 0) {
          continue;
        }
        const neighbor = FOUR_NEIGHBORS.map(([dx, dy]) => [x + dx, y + dy]).find(
          ([nx, ny]) => isInside(snapshot, nx, ny) && getAlpha(snapshot, nx, ny) > 0,
        );
        if (neighbor) {
          setPixel(result, x, y, getPixel(snapshot, neighbor[0], neighbor[1]));
        } else {
          remaining = true;
        }
      }
    }
  }
  return result;
}

export function erodeMaskEdge(raster, mask, depth) {
  const result = cloneRaster(raster);
  const remaining = Uint8Array.from(mask);
  for (let pass = 0; pass < depth; pass += 1) {
    const ring = [];
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        if (remaining[y * raster.width + x] !== 1) {
          continue;
        }
        const onEdge = FOUR_NEIGHBORS.some(
          ([dx, dy]) => !isInside(raster, x + dx, y + dy) || remaining[(y + dy) * raster.width + x + dx] !== 1,
        );
        if (onEdge) {
          ring.push(y * raster.width + x);
        }
      }
    }
    for (const index of ring) {
      remaining[index] = 0;
      result.data.fill(0, index * 4, index * 4 + 4);
    }
  }
  return result;
}

export function measureDiamondMask(frame) {
  const mask = createDiamondMask(frame.width, frame.height);
  let outsideOpaque = 0;
  let insideTransparent = 0;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const inside = mask[y * frame.width + x] === 1;
      const opaque = getAlpha(frame, x, y) > 0;
      if (!inside && opaque) {
        outsideOpaque += 1;
      }
      if (inside && !opaque) {
        insideTransparent += 1;
      }
    }
  }
  return { outsideOpaque, insideTransparent, maskPixels: mask.reduce((sum, value) => sum + value, 0) };
}

export function buildIsoCarpet(tile, size) {
  const halfWidth = tile.width / 2;
  const halfHeight = tile.height / 2;
  const width = tile.width * size;
  const height = tile.height * size;
  const carpet = createRaster(width, height);
  const owner = new Int32Array(width * height).fill(-1);
  const originX = width / 2 - halfWidth;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const offsetX = originX + (column - row) * halfWidth;
      const offsetY = (column + row) * halfHeight;
      const tileIndex = row * size + column;
      for (let y = 0; y < tile.height; y += 1) {
        for (let x = 0; x < tile.width; x += 1) {
          if (getAlpha(tile, x, y) === 0) {
            continue;
          }
          const targetX = offsetX + x;
          const targetY = offsetY + y;
          if (isInside(carpet, targetX, targetY)) {
            setPixel(carpet, targetX, targetY, getPixel(tile, x, y));
            owner[targetY * width + targetX] = tileIndex;
          }
        }
      }
    }
  }
  return { carpet, owner };
}

export function measureTileSeam(tile, size = 3) {
  const { carpet, owner } = buildIsoCarpet(tile, size);
  let crossSum = 0;
  let crossCount = 0;
  let intraSum = 0;
  let intraCount = 0;
  for (let y = 0; y < carpet.height; y += 1) {
    for (let x = 0; x < carpet.width - 1; x += 1) {
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!isInside(carpet, nx, ny)) {
          continue;
        }
        const ownerA = owner[y * carpet.width + x];
        const ownerB = owner[ny * carpet.width + nx];
        if (ownerA < 0 || ownerB < 0) {
          continue;
        }
        const distance = colorDistance(getPixel(carpet, x, y), getPixel(carpet, nx, ny));
        if (ownerA === ownerB) {
          intraSum += distance;
          intraCount += 1;
        } else {
          crossSum += distance;
          crossCount += 1;
        }
      }
    }
  }
  const crossMean = crossCount > 0 ? crossSum / crossCount : 0;
  const intraMean = intraCount > 0 ? intraSum / intraCount : 0;
  const crossScore = Math.max(0, 1 - Math.max(0, crossMean - intraMean) / 128);
  const edgeRingDiff = measureEdgeRingDistance(tile);
  const ringScore = Math.max(0, 1 - edgeRingDiff / 128);
  return {
    crossEdgeMeanDiff: round(crossMean),
    intraMeanDiff: round(intraMean),
    edgeRingMeanDiff: round(edgeRingDiff),
    continuityScore: round(Math.min(crossScore, ringScore)),
  };
}

function meanColor(colors) {
  if (colors.length === 0) {
    return [0, 0, 0];
  }
  return [0, 1, 2].map((channel) => colors.reduce((sum, color) => sum + color[channel], 0) / colors.length);
}

export function measureEdgeRingDistance(tile, ringDepth = 2) {
  const mask = createDiamondMask(tile.width, tile.height);
  const depth = new Int32Array(tile.width * tile.height).fill(-1);
  let frontier = [];
  for (let y = 0; y < tile.height; y += 1) {
    for (let x = 0; x < tile.width; x += 1) {
      if (mask[y * tile.width + x] !== 1) {
        continue;
      }
      const onEdge = FOUR_NEIGHBORS.some(
        ([dx, dy]) => !isInside(tile, x + dx, y + dy) || mask[(y + dy) * tile.width + x + dx] !== 1,
      );
      if (onEdge) {
        depth[y * tile.width + x] = 0;
        frontier.push([x, y]);
      }
    }
  }
  for (let level = 1; frontier.length > 0; level += 1) {
    const next = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of FOUR_NEIGHBORS) {
        const nx = x + dx;
        const ny = y + dy;
        const index = ny * tile.width + nx;
        if (isInside(tile, nx, ny) && mask[index] === 1 && depth[index] < 0) {
          depth[index] = level;
          next.push([nx, ny]);
        }
      }
    }
    frontier = next;
  }
  const ringColors = [];
  const innerColors = [];
  for (let y = 0; y < tile.height; y += 1) {
    for (let x = 0; x < tile.width; x += 1) {
      const pixelDepth = depth[y * tile.width + x];
      if (pixelDepth < 0 || getAlpha(tile, x, y) === 0) {
        continue;
      }
      if (pixelDepth < ringDepth) {
        ringColors.push(getPixel(tile, x, y));
      } else if (pixelDepth >= ringDepth * 2) {
        innerColors.push(getPixel(tile, x, y));
      }
    }
  }
  return colorDistance(meanColor(ringColors), meanColor(innerColors));
}

export function measureCarpetGaps(tile, size = 3) {
  const { owner, carpet } = buildIsoCarpet(tile, size);
  let gaps = 0;
  for (let y = 0; y < carpet.height; y += 1) {
    for (let x = 0; x < carpet.width; x += 1) {
      if (isInsideIsoDiamond(x, y, carpet.width, carpet.height) && owner[y * carpet.width + x] < 0) {
        gaps += 1;
      }
    }
  }
  return gaps;
}

export function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function createRaster(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneRaster(raster) {
  return { width: raster.width, height: raster.height, data: new Uint8ClampedArray(raster.data) };
}

export function pixelOffset(raster, x, y) {
  return (y * raster.width + x) * 4;
}

export function isInside(raster, x, y) {
  return x >= 0 && y >= 0 && x < raster.width && y < raster.height;
}

export function getPixel(raster, x, y) {
  const offset = pixelOffset(raster, x, y);
  const data = raster.data;
  return [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
}

export function getAlpha(raster, x, y) {
  return raster.data[pixelOffset(raster, x, y) + 3];
}

export function setPixel(raster, x, y, rgba) {
  if (!isInside(raster, x, y)) {
    return;
  }
  const offset = pixelOffset(raster, x, y);
  raster.data[offset] = rgba[0];
  raster.data[offset + 1] = rgba[1];
  raster.data[offset + 2] = rgba[2];
  raster.data[offset + 3] = rgba[3] ?? 255;
}

export function clearPixel(raster, x, y) {
  setPixel(raster, x, y, [0, 0, 0, 0]);
}

export function hexToRgba(hex, alpha = 255) {
  const normalized = hex.replace('#', '');
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
    alpha,
  ];
}

export function fillRect(raster, x, y, width, height, rgba) {
  for (let py = Math.floor(y); py < Math.floor(y + height); py += 1) {
    for (let px = Math.floor(x); px < Math.floor(x + width); px += 1) {
      setPixel(raster, px, py, rgba);
    }
  }
}

export function fillEllipse(raster, centerX, centerY, radiusX, radiusY, rgba) {
  for (let py = Math.floor(centerY - radiusY); py <= Math.ceil(centerY + radiusY); py += 1) {
    for (let px = Math.floor(centerX - radiusX); px <= Math.ceil(centerX + radiusX); px += 1) {
      const dx = (px + 0.5 - centerX) / radiusX;
      const dy = (py + 0.5 - centerY) / radiusY;
      if (dx * dx + dy * dy <= 1) {
        setPixel(raster, px, py, rgba);
      }
    }
  }
}

export function drawLine(raster, x0, y0, x1, y1, rgba) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    setPixel(raster, Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), rgba);
  }
}

export function blit(source, target, offsetX, offsetY, options = {}) {
  const flipX = options.flipX === true;
  const overwrite = options.overwrite === true;
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const sourceX = flipX ? source.width - 1 - x : x;
      const rgba = getPixel(source, sourceX, y);
      if (rgba[3] === 0 && !overwrite) {
        continue;
      }
      setPixel(target, offsetX + x, offsetY + y, rgba);
    }
  }
}

export function cropRaster(raster, x, y, width, height) {
  const cropped = createRaster(width, height);
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      if (isInside(raster, x + px, y + py)) {
        setPixel(cropped, px, py, getPixel(raster, x + px, y + py));
      }
    }
  }
  return cropped;
}

export function opaqueBounds(raster, alphaThreshold = 1) {
  let minX = raster.width;
  let minY = raster.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      if (getAlpha(raster, x, y) >= alphaThreshold) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  if (maxX < 0) {
    return null;
  }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function countOpaquePixels(raster, alphaThreshold = 1) {
  let count = 0;
  for (let index = 3; index < raster.data.length; index += 4) {
    if (raster.data[index] >= alphaThreshold) {
      count += 1;
    }
  }
  return count;
}

export function isInsideIsoDiamond(x, y, width, height) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const normalizedX = Math.abs(x + 0.5 - halfWidth) / halfWidth;
  const normalizedY = Math.abs(y + 0.5 - halfHeight) / halfHeight;
  return normalizedX + normalizedY < 1;
}

export function addOutline(raster, rgba) {
  const outlined = cloneRaster(raster);
  const neighbors = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      if (getAlpha(raster, x, y) > 0) {
        continue;
      }
      const touchesOpaque = neighbors.some(
        ([dx, dy]) => isInside(raster, x + dx, y + dy) && getAlpha(raster, x + dx, y + dy) > 0,
      );
      if (touchesOpaque) {
        setPixel(outlined, x, y, rgba);
      }
    }
  }
  return outlined;
}

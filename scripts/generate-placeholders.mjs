import { resolve } from 'node:path';
import { alignFrameToAnchor } from './lib/anchor.mjs';
import { assembleActivePack } from './lib/assemble.mjs';
import {
  PLACEHOLDER_ROOT,
  listSlotIds,
  loadPipelineConfig,
  resolveSlotSpec,
  sheetSize,
} from './lib/asset-config.mjs';
import { writeRaster } from './lib/png-io.mjs';
import {
  addOutline,
  blit,
  createRaster,
  drawLine,
  fillEllipse,
  fillRect,
  hexToRgba,
  isInsideIsoDiamond,
  setPixel,
} from './lib/raster.mjs';

const OUTLINE = hexToRgba('#1A1426');
const WATER_LIGHT = hexToRgba('#9FEFFF');
const WATER_MID = hexToRgba('#38C6E8');
const WATER_DEEP = hexToRgba('#1E8FC0');
const WHITE = hexToRgba('#FFFFFF');

const MERC_STYLES = {
  merc_rex: {
    skin: '#E0A070',
    hair: '#5A3220',
    shirt: '#FF7F50',
    shorts: '#263040',
    accent: '#2E7BFF',
    gunMain: '#FFD23F',
    gunAccent: '#34D6E8',
    pack: '#6FC3D8',
    bodyWidth: 14,
    gun: { length: 16, thickness: 4, twin: false },
  },
  merc_vix: {
    skin: '#D9A27A',
    hair: '#3B2A22',
    shirt: '#1FA38A',
    shorts: '#1B2B33',
    accent: '#F2F2F2',
    gunMain: '#F5F7FA',
    gunAccent: '#2348C8',
    pack: '#E8E8E8',
    bodyWidth: 12,
    gun: { length: 22, thickness: 3, twin: false },
  },
  merc_kai: {
    skin: '#C98A5E',
    hair: '#1E1E1E',
    shirt: '#FFD23F',
    shorts: '#3A6FD8',
    accent: '#FF3FA4',
    gunMain: '#FF3FA4',
    gunAccent: '#FFFFFF',
    pack: '#34D6E8',
    bodyWidth: 12,
    gun: { length: 8, thickness: 3, twin: true },
  },
  merc_bruno: {
    skin: '#B9805A',
    hair: '#4A2E1C',
    shirt: '#1B2A4A',
    shorts: '#C8102E',
    accent: '#C8102E',
    gunMain: '#9AA4AE',
    gunAccent: '#FF8A1F',
    pack: '#9FE3F5',
    bodyWidth: 18,
    gun: { length: 14, thickness: 6, twin: false },
  },
  merc_maya: {
    skin: '#C88D64',
    hair: '#241B29',
    shirt: '#533B9A',
    shorts: '#242730',
    accent: '#86E845',
    gunMain: '#86E845',
    gunAccent: '#F4F7FA',
    pack: '#B4D6E0',
    bodyWidth: 13,
    gun: { length: 15, thickness: 5, twin: false },
  },
  merc_otto: {
    skin: '#D69B70',
    hair: '#4F3424',
    shirt: '#6B7242',
    shorts: '#A99262',
    accent: '#FF6F1F',
    gunMain: '#8C969E',
    gunAccent: '#FF6F1F',
    pack: '#4FA8B8',
    bodyWidth: 15,
    gun: { length: 15, thickness: 4, twin: false },
  },
};

const ACTION_POSES = {
  idle: [
    { drop: 0, legs: 'stand', gun: 'hold' },
    { drop: 1, legs: 'stand', gun: 'hold' },
  ],
  walk: [
    { drop: 0, legs: 'walkA', gun: 'hold' },
    { drop: 1, legs: 'stand', gun: 'hold' },
    { drop: 0, legs: 'walkB', gun: 'hold' },
    { drop: 1, legs: 'stand', gun: 'hold' },
  ],
  crouch: [
    { drop: 9, legs: 'kneel', gun: 'aim' },
    { drop: 10, legs: 'kneel', gun: 'aim' },
  ],
  shoot: [
    { drop: 0, legs: 'brace', gun: 'aim' },
    { drop: 0, legs: 'brace', gun: 'fire', jet: 8 },
    { drop: 1, legs: 'brace', gun: 'fire', jet: 14 },
  ],
  soaked: [
    { drop: 0, legs: 'stand', gun: 'none', drops: true, armsUp: true },
    { drop: 14, legs: 'sit', gun: 'none', drops: true, puddle: true },
  ],
};

function rgba(hex) {
  return hexToRgba(hex);
}

function drawLegs(raster, style, pose, centerX, hipY) {
  const shorts = rgba(style.shorts);
  const skin = rgba(style.skin);
  const half = Math.floor(style.bodyWidth / 2);
  const leftX = centerX - half + 1;
  const rightX = centerX + half - 5;
  fillRect(raster, centerX - half, hipY, style.bodyWidth, 5, shorts);
  if (pose.legs === 'sit') {
    fillRect(raster, centerX - half, hipY + 3, style.bodyWidth + 10, 4, skin);
    fillRect(raster, centerX + half + 8, hipY + 1, 3, 6, skin);
    return;
  }
  if (pose.legs === 'kneel') {
    fillRect(raster, leftX, hipY + 5, 4, 4, skin);
    fillRect(raster, leftX - 4, hipY + 8, 8, 3, skin);
    fillRect(raster, rightX, hipY + 5, 4, 6, skin);
    return;
  }
  const legShift = { stand: [0, 0], walkA: [-3, 3], walkB: [3, -3], brace: [-3, 2] }[pose.legs] ?? [0, 0];
  fillRect(raster, leftX + legShift[0], hipY + 5, 4, 9, skin);
  fillRect(raster, rightX + legShift[1], hipY + 5, 4, 9, skin);
  fillRect(raster, leftX + legShift[0] - 1, hipY + 13, 5, 2, rgba('#3A2A20'));
  fillRect(raster, rightX + legShift[1], hipY + 13, 5, 2, rgba('#3A2A20'));
}

function drawTorso(raster, style, centerX, topY) {
  const half = Math.floor(style.bodyWidth / 2);
  fillRect(raster, centerX - half, topY, style.bodyWidth, 16, rgba(style.shirt));
  fillRect(raster, centerX - half, topY + 3, style.bodyWidth, 1, rgba(style.accent));
}

function drawPack(raster, style, centerX, topY, isBackView) {
  const half = Math.floor(style.bodyWidth / 2);
  const packWidth = style.bodyWidth >= 18 ? 14 : 9;
  const packX = isBackView ? centerX - Math.floor(packWidth / 2) : centerX - half - packWidth + 3;
  fillRect(raster, packX, topY - 1, packWidth, 15, rgba(style.pack));
  fillRect(raster, packX + 1, topY + 1, 2, 10, WHITE);
}

function drawHead(raster, style, centerX, topY, isBackView, armsUp) {
  const headCenterY = topY - 6;
  fillEllipse(raster, centerX, headCenterY, 6, 6, rgba(style.skin));
  fillRect(raster, centerX - 6, headCenterY - 6, 12, isBackView ? 9 : 4, rgba(style.hair));
  fillRect(raster, centerX - 6, headCenterY - 3, 12, 2, rgba(style.accent));
  if (!isBackView) {
    setPixel(raster, centerX + 1, headCenterY, OUTLINE);
    setPixel(raster, centerX + 4, headCenterY, OUTLINE);
    fillRect(raster, centerX + 1, headCenterY + 3, 3, 1, rgba('#7A3A2A'));
  }
  if (armsUp) {
    fillRect(raster, centerX - 10, headCenterY - 4, 3, 10, rgba(style.skin));
    fillRect(raster, centerX + 7, headCenterY - 4, 3, 10, rgba(style.skin));
  }
}

function drawGun(raster, style, pose, centerX, topY, isBackView) {
  if (pose.gun === 'none') {
    return;
  }
  const half = Math.floor(style.bodyWidth / 2);
  const gunY = topY + (pose.gun === 'hold' ? 8 : 5) - (isBackView ? 3 : 0);
  const startX = centerX + half - 4;
  const length = style.gun.length;
  const thickness = style.gun.thickness;
  const barrels = style.gun.twin ? [0, thickness + 2] : [0];
  for (const barrelOffset of barrels) {
    const y = gunY + barrelOffset;
    fillRect(raster, startX, y, length, thickness, rgba(style.gunMain));
    fillRect(raster, startX + 2, y, Math.max(3, Math.floor(length / 3)), 1, rgba(style.gunAccent));
    fillRect(raster, startX + length - 2, y + 1, 2, Math.max(1, thickness - 2), rgba(style.gunAccent));
    if (pose.gun === 'fire') {
      const jetStart = startX + length;
      drawLine(raster, jetStart, y + 1, jetStart + (pose.jet ?? 8), y + 1, WATER_LIGHT);
      drawLine(raster, jetStart, y + 2, jetStart + (pose.jet ?? 8) - 2, y + 2, WATER_MID);
    }
  }
  fillRect(raster, startX - 2, gunY + 1, 4, 3, rgba(style.skin));
}

function drawDrops(raster, centerX, topY) {
  const dropPositions = [
    [-9, -12],
    [8, -14],
    [11, -4],
    [-12, 0],
    [3, -18],
  ];
  for (const [dx, dy] of dropPositions) {
    fillRect(raster, centerX + dx, topY + dy, 2, 3, WATER_LIGHT);
  }
}

function drawPuddle(raster, centerX, groundY) {
  fillEllipse(raster, centerX + 4, groundY, 16, 3, WATER_MID);
  fillEllipse(raster, centerX + 2, groundY, 8, 1.5, WATER_LIGHT);
}

function drawMercFrame(style, direction, pose) {
  const raster = createRaster(64, 64);
  const isBackView = direction === 'NE';
  const centerX = 28;
  const groundY = 55;
  const hipY = groundY - 14 + (pose.legs === 'sit' ? 7 : 0) + (pose.legs === 'kneel' ? 3 : 0);
  const torsoTop = 26 + pose.drop;
  if (pose.puddle) {
    drawPuddle(raster, centerX, groundY);
  }
  if (isBackView) {
    drawGun(raster, style, pose, centerX, torsoTop, isBackView);
  } else {
    drawPack(raster, style, centerX, torsoTop, isBackView);
  }
  drawLegs(raster, style, pose, centerX, Math.max(hipY, torsoTop + 15));
  drawTorso(raster, style, centerX, torsoTop);
  if (isBackView) {
    drawPack(raster, style, centerX, torsoTop, isBackView);
  }
  drawHead(raster, style, centerX, torsoTop, isBackView, pose.armsUp === true);
  if (!isBackView) {
    drawGun(raster, style, pose, centerX, torsoTop, isBackView);
  }
  if (pose.drops) {
    drawDrops(raster, centerX, torsoTop);
  }
  return addOutline(raster, OUTLINE);
}

function buildMercSheet(spec) {
  const style = MERC_STYLES[spec.mercId];
  const size = { width: spec.sheetColumns * spec.frameWidth, height: spec.sheetRows * spec.frameHeight };
  const sheet = createRaster(size.width, size.height);
  spec.actions.forEach((action, rowIndex) => {
    const poses = ACTION_POSES[action.name];
    action.columns.forEach((_, frameIndex) => {
      const pose = poses[Math.min(frameIndex, poses.length - 1)];
      const drawn = drawMercFrame(style, spec.direction, pose);
      const { frame } = alignFrameToAnchor(drawn, {
        frameWidth: spec.frameWidth,
        frameHeight: spec.frameHeight,
        anchorX: spec.anchorX,
        anchorY: spec.anchorY,
        mode: 'foot',
        footBandRatio: spec.footBandRatio,
      });
      blit(frame, sheet, frameIndex * spec.frameWidth, rowIndex * spec.frameHeight);
    });
  });
  return sheet;
}

function buildPortrait(spec) {
  const style = MERC_STYLES[spec.mercId];
  const raster = createRaster(spec.frameWidth, spec.frameHeight);
  const background = rgba(style.shirt);
  for (let y = 0; y < raster.height; y += 1) {
    const shade = y % 4 < 2 ? 0.35 : 0.45;
    const row = [background[0] * shade, background[1] * shade, background[2] * shade, 255].map(Math.round);
    fillRect(raster, 0, y, raster.width, 1, row);
  }
  fillEllipse(raster, 32, 70, 30, 20, rgba(style.shirt));
  fillRect(raster, 26, 44, 12, 8, rgba(style.skin));
  fillEllipse(raster, 32, 30, 15, 18, rgba(style.skin));
  fillEllipse(raster, 32, 16, 16, 9, rgba(style.hair));
  fillRect(raster, 16, 20, 32, 4, rgba(style.accent));
  fillRect(raster, 23, 30, 5, 3, OUTLINE);
  fillRect(raster, 36, 30, 5, 3, OUTLINE);
  fillRect(raster, 27, 41, 10, 2, rgba('#7A3A2A'));
  fillRect(raster, 0, 0, 64, 1, OUTLINE);
  fillRect(raster, 0, 63, 64, 1, OUTLINE);
  fillRect(raster, 0, 0, 1, 64, OUTLINE);
  fillRect(raster, 63, 0, 1, 64, OUTLINE);
  return raster;
}

const TILE_PAINTERS = {
  tile_nonslip: (x, y) => {
    const onGrid = (x + 2 * y) % 16 === 0 || (x - 2 * y + 64) % 16 === 0;
    if (onGrid) {
      return rgba('#9DBBC7');
    }
    return (x * 7 + y * 13) % 11 === 0 ? rgba('#BCD6DF') : rgba('#D3E6EC');
  },
  tile_deck: (x, y) => {
    const plankLine = (x - 2 * y + 128) % 12 === 0;
    if (plankLine) {
      return rgba('#7A4A22');
    }
    return (x + 3 * y) % 17 === 0 ? rgba('#C98B4F') : rgba('#B07038');
  },
  tile_water: (x, y, frame) => {
    const wave = Math.sin((x + frame * 6) * 0.35 + y * 0.9) + Math.sin((x - y * 2 - frame * 4) * 0.2);
    if (wave > 1.5) {
      return WATER_LIGHT;
    }
    if (wave < -1.2) {
      return WATER_DEEP;
    }
    return WATER_MID;
  },
};

function buildTile(spec) {
  const painter = TILE_PAINTERS[spec.id];
  const size = sheetSize(spec);
  const raster = createRaster(size.width, size.height);
  for (let frame = 0; frame < spec.sheetColumns; frame += 1) {
    for (let y = 0; y < spec.frameHeight; y += 1) {
      for (let x = 0; x < spec.frameWidth; x += 1) {
        if (isInsideIsoDiamond(x, y, spec.frameWidth, spec.frameHeight)) {
          setPixel(raster, frame * spec.frameWidth + x, y, painter(x, y, frame));
        }
      }
    }
  }
  return raster;
}

const PROP_PAINTERS = {
  prop_sunbed: (raster) => {
    fillRect(raster, 12, 40, 40, 6, rgba('#F4F4F4'));
    for (let x = 14; x < 50; x += 4) {
      fillRect(raster, x, 41, 2, 4, rgba('#2E8BD8'));
    }
    fillRect(raster, 8, 28, 8, 14, rgba('#F4F4F4'));
    fillRect(raster, 10, 30, 4, 10, rgba('#2E8BD8'));
    fillRect(raster, 14, 46, 2, 8, rgba('#9AA4AE'));
    fillRect(raster, 48, 46, 2, 8, rgba('#9AA4AE'));
  },
  prop_flamingo: (raster) => {
    fillEllipse(raster, 30, 46, 20, 8, rgba('#FF7EB6'));
    fillEllipse(raster, 30, 45, 9, 3, [0, 0, 0, 0]);
    fillRect(raster, 44, 22, 4, 22, rgba('#FF7EB6'));
    fillEllipse(raster, 46, 20, 5, 4, rgba('#FF7EB6'));
    fillRect(raster, 50, 20, 5, 2, rgba('#FF9A2E'));
    setPixel(raster, 47, 19, OUTLINE);
  },
  prop_icebox: (raster) => {
    fillRect(raster, 16, 34, 32, 20, rgba('#2F6FD6'));
    fillRect(raster, 14, 29, 36, 6, rgba('#F4F4F4'));
    fillRect(raster, 26, 25, 12, 3, rgba('#C8102E'));
    fillRect(raster, 20, 40, 24, 2, rgba('#5A93E8'));
  },
  prop_umbrella: (raster) => {
    fillRect(raster, 31, 26, 3, 56, rgba('#C8CED6'));
    fillEllipse(raster, 32, 83, 12, 4, rgba('#F4F4F4'));
    for (let y = 8; y <= 30; y += 1) {
      const halfWidth = Math.round(6 + (y - 8) * 1.2);
      for (let x = 32 - halfWidth; x <= 32 + halfWidth; x += 1) {
        const stripe = Math.floor((x - 32) / 6 + 20) % 2 === 0;
        setPixel(raster, x, y, stripe ? rgba('#E8323C') : rgba('#F4F4F4'));
      }
    }
  },
  prop_lifeguard: (raster) => {
    drawLine(raster, 18, 86, 26, 44, rgba('#F4F4F4'));
    drawLine(raster, 19, 86, 27, 44, rgba('#F4F4F4'));
    drawLine(raster, 46, 86, 38, 44, rgba('#F4F4F4'));
    drawLine(raster, 45, 86, 37, 44, rgba('#F4F4F4'));
    for (let y = 52; y < 84; y += 8) {
      fillRect(raster, 22, y, 20, 2, rgba('#E8323C'));
    }
    fillRect(raster, 20, 38, 24, 6, rgba('#E8323C'));
    fillRect(raster, 22, 16, 20, 22, rgba('#F4F4F4'));
    fillRect(raster, 24, 20, 16, 3, rgba('#E8323C'));
    fillRect(raster, 24, 28, 16, 3, rgba('#E8323C'));
  },
};

function buildProp(spec) {
  const raster = createRaster(spec.frameWidth, spec.frameHeight);
  PROP_PAINTERS[spec.id](raster);
  const outlined = addOutline(raster, OUTLINE);
  return alignFrameToAnchor(outlined, {
    frameWidth: spec.frameWidth,
    frameHeight: spec.frameHeight,
    anchorX: spec.anchorX,
    anchorY: spec.anchorY,
    mode: 'bottomCenter',
  }).frame;
}

function drawSplashFrame(frameIndex, size) {
  const raster = createRaster(size, size);
  const center = size / 2;
  if (frameIndex === 0) {
    for (let ray = 0; ray < 8; ray += 1) {
      const angle = (ray / 8) * Math.PI * 2;
      drawLine(raster, center, center, Math.round(center + Math.cos(angle) * 7), Math.round(center + Math.sin(angle) * 7), WATER_LIGHT);
    }
    fillEllipse(raster, center, center, 3, 3, WHITE);
    return raster;
  }
  const radius = [0, 9, 16, 20][frameIndex];
  const dropletCount = 10 + frameIndex * 4;
  if (frameIndex < 3) {
    fillEllipse(raster, center, center + 4, radius, radius * 0.45, WATER_MID);
    fillEllipse(raster, center, center + 4, radius - 3, (radius - 3) * 0.45, [0, 0, 0, 0]);
  }
  for (let droplet = 0; droplet < dropletCount; droplet += 1) {
    const angle = (droplet / dropletCount) * Math.PI * 2 + frameIndex;
    const distance = radius + (droplet % 3) * 2;
    const x = Math.round(center + Math.cos(angle) * distance);
    const y = Math.round(center + Math.sin(angle) * distance * 0.7 - (frameIndex < 3 ? 4 : 0));
    fillRect(raster, x, y, 2, 2, droplet % 2 === 0 ? WATER_LIGHT : WHITE);
  }
  return raster;
}

function buildFx(spec) {
  const size = sheetSize(spec);
  const sheet = createRaster(size.width, size.height);
  for (let frameIndex = 0; frameIndex < spec.sheetColumns; frameIndex += 1) {
    blit(drawSplashFrame(frameIndex, spec.frameWidth), sheet, frameIndex * spec.frameWidth, 0);
  }
  return sheet;
}

const BUILDERS = {
  merc: buildMercSheet,
  portrait: buildPortrait,
  tile: buildTile,
  prop: buildProp,
  propTall: buildProp,
  fx: buildFx,
};

export function buildPlaceholder(spec) {
  const builder = BUILDERS[spec.kind];
  if (!builder) {
    throw new Error(`No placeholder builder for kind ${spec.kind}.`);
  }
  return builder(spec);
}

async function main() {
  const config = loadPipelineConfig();
  for (const slotId of listSlotIds(config)) {
    const spec = resolveSlotSpec(config, slotId);
    await writeRaster(buildPlaceholder(spec), resolve(PLACEHOLDER_ROOT, `${slotId}.png`));
  }
  const { assembly } = await assembleActivePack(config);
  const placeholderCount = Object.values(assembly).filter((entry) => entry.active === 'placeholder').length;
  console.log(
    `플레이스홀더 ${listSlotIds(config).length}종 생성 완료 · 활성 팩 플레이스홀더 사용 ${placeholderCount}개`,
  );
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isDirectRun) {
  await main();
}

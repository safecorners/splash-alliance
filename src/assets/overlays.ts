export type TeamSide = 'ally' | 'rival';

export interface TeamPalette {
  ring: string;
  ringShade: string;
  barFill: string;
  barBack: string;
}

export const TEAM_PALETTES: Record<TeamSide, TeamPalette> = {
  ally: { ring: '#35E8F0', ringShade: '#14B88A', barFill: '#38D6FF', barBack: '#0E3B4A' },
  rival: { ring: '#FF3B4E', ringShade: '#FF8A1F', barFill: '#FF6A3D', barBack: '#4A1414' },
};

export interface PixelContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, width: number, height: number): void;
}

export function isoDiamondOutlinePixels(halfWidth: number, halfHeight: number): { x: number; y: number }[] {
  const pixels: { x: number; y: number }[] = [];
  for (let row = -halfHeight; row < halfHeight; row += 1) {
    const rowCenter = row + 0.5;
    const span = Math.floor(halfWidth * (1 - Math.abs(rowCenter) / halfHeight));
    pixels.push({ x: -span, y: row }, { x: span - 1, y: row });
    if (span > 1) {
      pixels.push({ x: -span + 1, y: row }, { x: span - 2, y: row });
    }
  }
  return pixels;
}

export function drawIsoRing(
  context: PixelContext,
  centerX: number,
  centerY: number,
  side: TeamSide,
  halfWidth = 20,
  halfHeight = 10,
): void {
  const palette = TEAM_PALETTES[side];
  const originX = Math.round(centerX);
  const originY = Math.round(centerY);
  for (const pixel of isoDiamondOutlinePixels(halfWidth, halfHeight)) {
    context.fillStyle = pixel.y < 0 ? palette.ring : palette.ringShade;
    context.fillRect(originX + pixel.x, originY + pixel.y, 1, 1);
  }
}

export function drawMiniBar(
  context: PixelContext,
  centerX: number,
  topY: number,
  ratio: number,
  side: TeamSide,
  width = 20,
): void {
  const palette = TEAM_PALETTES[side];
  const left = Math.round(centerX - width / 2);
  const top = Math.round(topY);
  const clamped = Math.min(1, Math.max(0, ratio));
  context.fillStyle = '#000000';
  context.fillRect(left - 1, top - 1, width + 2, 4);
  context.fillStyle = palette.barBack;
  context.fillRect(left, top, width, 2);
  context.fillStyle = palette.barFill;
  context.fillRect(left, top, Math.round(width * clamped), 2);
}

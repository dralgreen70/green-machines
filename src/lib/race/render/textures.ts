/**
 * Small textures painted once per page and reused every frame. Browser only.
 */
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function makeCanvas(width: number, height: number): AnyCanvas | null {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

function context2d(canvas: AnyCanvas): CanvasRenderingContext2D | null {
  return canvas.getContext("2d") as CanvasRenderingContext2D | null;
}

let caustic: AnyCanvas | null | undefined;

/**
 * A tileable caustic pattern: bright filaments where Voronoi cells meet,
 * like sunlight focused by ripples on a pool floor.
 */
export function causticTile(): AnyCanvas | null {
  if (caustic !== undefined) return caustic;
  const size = 192;
  const canvas = makeCanvas(size, size);
  const ctx = canvas && context2d(canvas);
  if (!canvas || !ctx) return (caustic = null);
  const points: Array<[number, number]> = [];
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 26; i += 1) points.push([rand() * size, rand() * size]);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let d1 = Infinity;
      let d2 = Infinity;
      for (const [px, py] of points) {
        for (let ox = -1; ox <= 1; ox += 1) {
          for (let oy = -1; oy <= 1; oy += 1) {
            const dx = x - (px + ox * size);
            const dy = y - (py + oy * size);
            const d = dx * dx + dy * dy;
            if (d < d1) {
              d2 = d1;
              d1 = d;
            } else if (d < d2) d2 = d;
          }
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const glow = Math.max(0, 1 - edge / 7);
      const value = Math.pow(glow, 2.4);
      const i = (y * size + x) * 4;
      image.data[i] = 255;
      image.data[i + 1] = 255;
      image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(value * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return (caustic = canvas);
}

const beads = new Map<string, AnyCanvas | null>();

/** A shaded rope float, lit from the top left. */
export function beadSprite(color: string): AnyCanvas | null {
  const cached = beads.get(color);
  if (cached !== undefined) return cached;
  const size = 48;
  const canvas = makeCanvas(size, size);
  const ctx = canvas && context2d(canvas);
  if (!canvas || !ctx) {
    beads.set(color, null);
    return null;
  }
  const r = size / 2 - 2;
  const grad = ctx.createRadialGradient(size * 0.38, size * 0.34, 1, size / 2, size / 2, r);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.22, color);
  grad.addColorStop(0.85, color);
  grad.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  beads.set(color, canvas);
  return canvas;
}

let foam: AnyCanvas | null | undefined;

/** A soft white blob for splash, whitewater, and bubbles. */
export function foamSprite(): AnyCanvas | null {
  if (foam !== undefined) return foam;
  const size = 64;
  const canvas = makeCanvas(size, size);
  const ctx = canvas && context2d(canvas);
  if (!canvas || !ctx) return (foam = null);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.75)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return (foam = canvas);
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: AnyCanvas | null,
  x: number,
  y: number,
  size: number,
  alpha = 1
): void {
  if (!sprite || size <= 0.3 || alpha <= 0.01) return;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * Math.min(1, alpha);
  ctx.drawImage(sprite as CanvasImageSource, x - size / 2, y - size / 2, size, size);
  ctx.globalAlpha = prev;
}

import type { WorldBox } from "./camera";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Orientation = "horizontal" | "vertical";

/**
 * Maps world coordinates (x along the pool, y across in lanes) to screen
 * pixels. Horizontal: the start wall is on the left. Vertical: the start wall
 * is at the bottom and the race swims up the screen.
 */
export class View {
  constructor(
    readonly rect: Rect,
    readonly box: WorldBox,
    readonly orientation: Orientation,
    /** Sprite size relative to true scale; the wide view enlarges swimmers to read. */
    readonly boost = 1.08
  ) {}

  /** Pixels per pool unit along the pool. */
  get alongPx(): number {
    const span = this.box.x1 - this.box.x0;
    return (this.orientation === "horizontal" ? this.rect.width : this.rect.height) / span;
  }

  /** Pixels per lane. */
  get lanePx(): number {
    const span = this.box.y1 - this.box.y0;
    return (this.orientation === "horizontal" ? this.rect.height : this.rect.width) / span;
  }

  /** Screen scale for sprites drawn in centimetres (lane = 250 cm). */
  get spriteScale(): number {
    return Math.min(this.alongPx / 100, this.lanePx / 250) * this.boost;
  }

  pt(x: number, y: number): [number, number] {
    const { rect, box } = this;
    const u = (x - box.x0) / (box.x1 - box.x0);
    const v = (y - box.y0) / (box.y1 - box.y0);
    if (this.orientation === "horizontal") {
      return [rect.x + u * rect.width, rect.y + v * rect.height];
    }
    return [rect.x + v * rect.width, rect.y + rect.height - u * rect.height];
  }

  /** Screen angle for travelling along +x (heading 1) or -x (heading -1). */
  angle(heading: 1 | -1): number {
    if (this.orientation === "horizontal") return heading === 1 ? 0 : Math.PI;
    return heading === 1 ? -Math.PI / 2 : Math.PI / 2;
  }

  /** Multiply the context so world units can be drawn directly. */
  applyWorld(ctx: CanvasRenderingContext2D): void {
    const { rect, box } = this;
    const sx = 1 / (box.x1 - box.x0);
    const sy = 1 / (box.y1 - box.y0);
    if (this.orientation === "horizontal") {
      const a = rect.width * sx;
      const d = rect.height * sy;
      ctx.transform(a, 0, 0, d, rect.x - box.x0 * a, rect.y - box.y0 * d);
    } else {
      const c = rect.width * sy;
      const b = -rect.height * sx;
      ctx.transform(0, b, c, 0, rect.x - box.y0 * c, rect.y + rect.height + box.x0 * rect.height * sx);
    }
  }

  /** Is world x (with margin) inside the visible window? */
  visibleX(x: number, margin = 1): boolean {
    return x >= this.box.x0 - margin && x <= this.box.x1 + margin;
  }
}

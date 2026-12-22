import * as THREE from "three";
import type { HallBoard } from "../render/hallBoard";
import { POOL_W } from "./layout";

const W = 9;
const H = 2.4;
const AMBER = "#ffb347";

/**
 * The timing board at each end of the hall: the amber one the wet surfaces
 * already reflect (see environment.ts), and its twin behind the blocks,
 * where the finish camera looks. Both show the same picture, repainted only
 * when a board is in view and what it says has changed.
 */
export class Scoreboard {
  readonly group = new THREE.Group();
  private canvas = document.createElement("canvas");
  private texture: THREE.CanvasTexture;
  private shown = "";
  private boards: THREE.Mesh[] = [];
  private sphere = new THREE.Sphere(new THREE.Vector3(), W * 0.6);
  private frustum = new THREE.Frustum();
  private matrix = new THREE.Matrix4();

  constructor() {
    this.canvas.width = 1152;
    this.canvas.height = 308;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: this.texture, color: new THREE.Color(1.25, 1.25, 1.25) });
    const frame = new THREE.MeshStandardMaterial({ color: "#0b1420", roughness: 0.6 });
    for (let i = 0; i < 2; i += 1) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, H + 0.3, 0.2), frame);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(W, H), face);
      board.position.z = 0.11;
      back.add(board);
      this.boards.push(back);
      this.group.add(back);
    }
  }

  place(L: number): void {
    const [far, blocks] = this.boards as [THREE.Mesh, THREE.Mesh];
    far.position.set(L + 14.7, 9, POOL_W / 2);
    far.rotation.y = -Math.PI / 2;
    blocks.position.set(-7.3, 4.75, POOL_W / 2);
    blocks.rotation.y = Math.PI / 2;
  }

  /** Repaint if a board, or its reflection, is on screen and out of date. */
  update(board: HallBoard | undefined, camera: THREE.PerspectiveCamera): void {
    this.group.visible = board != null;
    if (!board) return;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const inView = this.boards.some((mesh) =>
      [1, -1].some((side) => {
        this.sphere.center.set(mesh.position.x, mesh.position.y * side, mesh.position.z);
        return this.frustum.intersectsSphere(this.sphere);
      })
    );
    if (!inView) return;
    const key = JSON.stringify(board);
    if (key === this.shown) return;
    this.shown = key;
    this.paint(board);
    this.texture.needsUpdate = true;
  }

  private paint(board: HallBoard): void {
    const { width, height } = this.canvas;
    const ctx = this.canvas.getContext("2d")!;
    ctx.fillStyle = "#0a0f16";
    ctx.fillRect(0, 0, width, height);
    const sans = "system-ui, sans-serif";
    const mono = "ui-monospace, 'SF Mono', Menlo, monospace";
    // Left: the race and its clock.
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#6ee7b7";
    ctx.font = `800 30px ${sans}`;
    ctx.fillText("LANEREEL", 34, 44);
    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 34px ${sans}`;
    ctx.fillText(board.title, 34, 92, 380);
    ctx.fillStyle = AMBER;
    ctx.font = `800 124px ${mono}`;
    ctx.fillText(board.clock, 30, 206, 390);
    ctx.fillStyle = "rgba(255,179,71,0.35)";
    ctx.fillRect(444, 24, 3, height - 48);
    // Right: place, lane, name, time.
    const rowH = 46;
    const top = (height - Math.max(1, board.rows.length) * rowH) / 2 + rowH / 2;
    board.rows.forEach((row, i) => {
      const y = top + i * rowH;
      ctx.fillStyle = row.done ? "#fff3dc" : AMBER;
      ctx.font = `800 36px ${mono}`;
      ctx.textAlign = "center";
      ctx.fillText(row.place, 488, y);
      ctx.fillText(row.lane, 552, y);
      ctx.textAlign = "right";
      ctx.fillText(row.mark, width - 30, y);
      ctx.textAlign = "left";
      ctx.font = `800 35px ${sans}`;
      ctx.fillText(row.name, 600, y, 330);
    });
  }
}

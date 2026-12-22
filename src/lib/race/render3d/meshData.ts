import * as THREE from "three";
import { BODY, CHEER, SIT, STAND } from "./swimmerModel";

function bytes(data: string): Uint8Array {
  const raw = atob(data);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function base(data: { position: string; index: string; region: string }): THREE.BufferGeometry {
  const packed = new Int16Array(bytes(data.position).buffer);
  const position = new Float32Array(packed.length);
  for (let i = 0; i < packed.length; i += 1) position[i] = packed[i]! / 20000;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(data.index).buffer), 1));
  g.setAttribute("aRegion", new THREE.BufferAttribute(Float32Array.from(bytes(data.region)), 1));
  g.computeVertexNormals();
  return g;
}

let body: THREE.BufferGeometry | null = null;

/** The swimmer's skin, shared by every lane. */
export function bodyGeometry(): THREE.BufferGeometry {
  if (body) return body;
  body = base(BODY);
  body.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(bytes(BODY.bone)), 4));
  body.setAttribute("skinWeight", new THREE.BufferAttribute(bytes(BODY.weight), 4, true));
  return body;
}

export function personGeometry(kind: "sit" | "cheer" | "stand"): THREE.BufferGeometry {
  return base(kind === "sit" ? SIT : kind === "cheer" ? CHEER : STAND);
}

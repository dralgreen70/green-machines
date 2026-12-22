import * as THREE from "three";

/**
 * The hall as wet things reflect it: a dark trussed ceiling with rows of LED
 * banks, daylight from tall windows, the glow of the pool, and a scoreboard.
 * Drawn once into a small reflection map; it is never shown directly.
 */
export function hallEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const materials: THREE.Material[] = [];
  const add = (color: string, power: number, size: [number, number, number], at: [number, number, number], inside = false) => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(power),
      side: inside ? THREE.BackSide : THREE.FrontSide,
    });
    materials.push(material);
    const mesh = new THREE.Mesh(box, material);
    mesh.scale.set(...size);
    mesh.position.set(...at);
    scene.add(mesh);
  };
  // The camera sits at the waterline, in the middle of the pool.
  add("#2c3a46", 1, [54, 15.4, 56], [0, 6.2, 0], true);
  add("#10161d", 1, [54, 0.2, 56], [0, 13.8, 0]);
  add("#5a6f80", 1, [54, 0.2, 56], [0, -1.4, 0]);
  add("#2fb4d6", 1.1, [26, 0.2, 26], [0, -1.2, 0]);
  for (let x = -24; x <= 24; x += 6) add("#04070a", 1, [0.5, 0.7, 56], [x, 12.6, 0]);
  for (let x = -20; x <= 20; x += 5)
    for (let z = -17.5; z <= 17.5; z += 7) add(z % 2 === 0 ? "#fff1dc" : "#eaf5ff", 15, [0.7, 0.12, 4.4], [x, 12.1, z]);
  for (let k = -21; k <= 21; k += 7) {
    add("#a9cbe6", 2.6, [5.4, 5.6, 0.1], [k, 8.4, -27.8]);
    add("#a9cbe6", 1.6, [0.1, 5.6, 5.4], [-26.8, 8.4, k]);
  }
  // Stands on one side, scoreboard at the far end, ribbon boards along the deck.
  add("#141d30", 1, [54, 5, 0.3], [0, 2.6, 27.6]);
  add("#0b1420", 1, [0.3, 4.2, 12], [26.6, 8.2, 0]);
  add("#ffb347", 3, [0.1, 2.4, 9], [26.3, 8.2, 0]);
  add("#12b886", 1.6, [50, 0.5, 0.1], [0, 0.7, 26]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.015, 0.1, 100).texture;
  pmrem.dispose();
  box.dispose();
  materials.forEach((m) => m.dispose());
  return texture;
}

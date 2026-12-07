import * as THREE from 'three';
import type { FlagSkin } from '../render/palette';
import { clothTexture } from './textures';

/** How tall a flag stands, for click blocking. */
export const FLAG_HEIGHT = 0.85;

const baseGeo = new THREE.BoxGeometry(0.22, 0.05, 0.22);
const box = (w: number, h: number, d: number, tx = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(tx, 0, 0); return g; };
const geos = {
  pole: box(0.04, 1, 0.04),
  thinPole: box(0.025, 1, 0.025),
  cloth: box(0.34, 0.24, 0.018, 0.17),
  thinCloth: box(0.34, 0.09, 0.014, 0.17),
  smallCloth: box(0.24, 0.17, 0.018, 0.12),
  banner: box(0.2, 0.42, 0.018, 0.1),
  pennant: (() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.13); s.lineTo(0.4, 0); s.lineTo(0, -0.13); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: false }).translate(0, 0, -0.009);
  })(),
};

const cache = new Map<string, { pole: THREE.Material; cloth: THREE.Material }>();
const silhouette = new THREE.MeshBasicMaterial({ color: '#000000' });

function mats(skin: FlagSkin) {
  let m = cache.get(skin.id);
  if (!m) {
    const cloth = new THREE.MeshLambertMaterial({ map: clothTexture(skin), alphaTest: skin.shape === 'holes' ? 0.5 : 0, side: THREE.DoubleSide });
    if (skin.glow) { cloth.emissive.set(skin.glow); cloth.emissiveIntensity = 0.4; }
    m = { pole: new THREE.MeshLambertMaterial({ color: skin.pole }), cloth };
    cache.set(skin.id, m);
  }
  return m;
}

/** A flag standing on y=0, built from boxes like everything else. */
export function makeFlag(skin: FlagSkin, black = false): THREE.Group {
  const m = black ? { pole: silhouette, cloth: silhouette } : mats(skin);
  const shape = skin.shape ?? 'standard';
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, sy = 1) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, 0);
    mesh.scale.y = sy;
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  add(baseGeo, m.pole, 0, 0.025);
  const poleH = shape === 'short' ? 0.5 : shape === 'tall' ? 1.15 : shape === 'stub' ? 0.28 : 0.78;
  add(shape === 'thin' ? geos.thinPole : geos.pole, m.pole, 0, 0.05 + poleH / 2, poleH);
  const top = 0.05 + poleH;
  switch (shape) {
    case 'thin': add(geos.thinCloth, m.cloth, 0.012, top - 0.06); break;
    case 'short': add(geos.smallCloth, m.cloth, 0.02, top - 0.1); break;
    case 'stub': add(geos.smallCloth, m.cloth, 0.02, top - 0.06); break;
    case 'pennant': add(geos.pennant, m.cloth, 0.02, top - 0.14); break;
    case 'lefty': add(geos.cloth, m.cloth, -0.02, top - 0.13).scale.x = -1; break;
    case 'banner': add(geos.banner, m.cloth, 0.02, top - 0.23); break;
    case 'twin': add(geos.smallCloth, m.cloth, 0.02, top - 0.1); add(geos.smallCloth, m.cloth, 0.02, top - 0.32); break;
    case 'wire': {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geos.cloth), new THREE.LineBasicMaterial({ color: black ? '#000000' : skin.cloth }));
      edges.position.set(0.02, top - 0.13, 0);
      g.add(edges);
      break;
    }
    default: add(geos.cloth, m.cloth, 0.02, top - 0.13);
  }
  if (shape === 'tilted') { const inner = new THREE.Group(); inner.add(...g.children); inner.rotation.z = -0.38; g.add(inner); }
  return g;
}

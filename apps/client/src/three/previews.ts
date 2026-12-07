import * as THREE from 'three';
import type { FlagSkin } from '../render/palette';
import { makeFlag } from './flags';
import { Sky, skyById } from './sky';

let renderer: THREE.WebGLRenderer | null = null;
const cache = new Map<string, string>();

function getRenderer(w: number, h: number) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  return renderer;
}

/** A rendered picture of a flag; locked flags come out as black silhouettes. */
export function flagPreview(skin: FlagSkin, locked: boolean): string {
  const key = 'f:' + skin.id + (locked ? ':l' : '');
  const hit = cache.get(key);
  if (hit) return hit;
  const r = getRenderer(180, 180);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#666666', 1.6));
  const d = new THREE.DirectionalLight('#ffffff', 1.8);
  d.position.set(2, 3, 4);
  scene.add(d);
  const f = makeFlag(skin, locked);
  f.rotation.y = -0.5;
  f.position.set(-0.08, -0.42, 0);
  scene.add(f);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  cam.position.set(0, 0.1, 2.1);
  cam.lookAt(0, 0, 0);
  r.setClearColor(0x000000, 0);
  r.render(scene, cam);
  const url = r.domElement.toDataURL();
  cache.set(key, url);
  return url;
}

/** A small picture of a sky, looking at the horizon. */
export function skyPreview(id: string): string {
  const key = 's:' + id;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = getRenderer(200, 200);
  const scene = new THREE.Scene();
  const sky = new Sky();
  sky.apply(skyById(id), 14, 3);
  scene.add(sky.mesh);
  const cam = new THREE.PerspectiveCamera(80, 1, 0.1, 1000);
  cam.lookAt(0, 0.18, -1);
  r.render(scene, cam);
  const url = r.domElement.toDataURL();
  cache.set(key, url);
  return url;
}

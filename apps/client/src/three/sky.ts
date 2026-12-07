import * as THREE from 'three';

export interface SkyTheme {
  id: string;
  name: string;
  zenith: string;
  horizon: string;
  below: string;
  cloud: string;
  cloudAmt: number;
  lowCloud: number;
  haze: number;
  stars?: number;
  aurora?: number;
  /** Always looks like night, whatever the clock says. */
  night?: boolean;
}

export const SKIES: SkyTheme[] = [
  { id: 'original', name: 'Original', zenith: '#1f64d8', horizon: '#d4e8ff', below: '#8fb8e8', cloud: '#ffffff', cloudAmt: 0.0, lowCloud: 0.2, haze: 0.55 },
  { id: 'clear', name: 'Clear', zenith: '#8fb8e0', horizon: '#eef4fa', below: '#c8d8ea', cloud: '#ffffff', cloudAmt: 0.06, lowCloud: 0.35, haze: 0.8 },
  { id: 'default', name: 'Default', zenith: '#3a8fd8', horizon: '#a8daf2', below: '#5aaad8', cloud: '#ffffff', cloudAmt: 0.42, lowCloud: 0.6, haze: 0.4 },
  { id: 'golden', name: 'Golden Hour', zenith: '#4a6ab8', horizon: '#ffb070', below: '#e08a6a', cloud: '#ffe2c4', cloudAmt: 0.4, lowCloud: 0.7, haze: 0.5 },
  { id: 'cotton', name: 'Cotton Candy', zenith: '#b48ae8', horizon: '#ffc4e4', below: '#f0a0d0', cloud: '#fff0fa', cloudAmt: 0.55, lowCloud: 0.8, haze: 0.4 },
  { id: 'aurora', name: 'Aurora', zenith: '#04101e', horizon: '#0c2a3a', below: '#06121c', cloud: '#2a3a50', cloudAmt: 0.15, lowCloud: 0.3, haze: 0.3, stars: 1, aurora: 1, night: true },
  { id: 'overcast', name: 'Overcast', zenith: '#8a96a4', horizon: '#c8ced6', below: '#9aa4b0', cloud: '#e6eaef', cloudAmt: 0.8, lowCloud: 0.8, haze: 0.6 },
  { id: 'storm', name: 'Storm', zenith: '#3a4250', horizon: '#6a7480', below: '#3a4048', cloud: '#8a929c', cloudAmt: 0.85, lowCloud: 0.9, haze: 0.5 },
  { id: 'starfield', name: 'Starfield', zenith: '#020410', horizon: '#10183a', below: '#04060f', cloud: '#1a2040', cloudAmt: 0.05, lowCloud: 0.2, haze: 0.3, stars: 1, night: true },
  { id: 'dawn', name: 'Dawn', zenith: '#5a7ad0', horizon: '#ffd0b0', below: '#b0a0d0', cloud: '#fff4ec', cloudAmt: 0.35, lowCloud: 0.6, haze: 0.5 },
  { id: 'lagoon', name: 'Lagoon', zenith: '#1aa0c0', horizon: '#b0f4f0', below: '#3ad0c8', cloud: '#ffffff', cloudAmt: 0.3, lowCloud: 0.5, haze: 0.45 },
  { id: 'void', name: 'Void', zenith: '#14041e', horizon: '#3a1050', below: '#0a0210', cloud: '#5a2a70', cloudAmt: 0.3, lowCloud: 0.5, haze: 0.4, stars: 0.8, aurora: 0.35, night: true },
];

export function skyById(id: string): SkyTheme { return SKIES.find(s => s.id === id) ?? SKIES[2]; }

export interface Lighting {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fog: THREE.Color;
}

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */`
uniform vec3 uZenith, uHorizon, uBelow, uCloud, uSunDir, uSunColor;
uniform float uCloudAmt, uLowCloud, uStars, uAurora, uTime, uHaze;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uZenith, pow(h, 0.55)) : mix(uHorizon, uBelow, pow(min(1.0, -h * 2.5), 0.7));
  col = mix(col, uHorizon * 1.04, uHaze * exp(-abs(h) * 14.0));
  if (uStars > 0.01 && h > 0.0) {
    vec3 q = floor(d * 260.0);
    float s = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float st = step(0.9965, s) * (0.6 + 0.4 * sin(uTime * 2.0 + s * 50.0));
    col += vec3(st) * uStars * smoothstep(0.0, 0.15, h);
  }
  if (uAurora > 0.01 && h > 0.0) {
    float band = fbm(vec2(d.x * 3.0 + uTime * 0.03, d.z * 3.0));
    float a = smoothstep(0.45, 0.75, band) * smoothstep(0.05, 0.3, h) * (1.0 - smoothstep(0.5, 0.85, h));
    float w = sin(d.x * 10.0 + uTime * 0.4 + band * 6.0) * 0.5 + 0.5;
    col += mix(vec3(0.1, 1.0, 0.5), vec3(0.6, 0.2, 1.0), w) * a * uAurora * 0.8;
  }
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.16);
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 0.9 + vec2(uTime * 0.006, uTime * 0.002);
    float n = fbm(uv * 1.4);
    float c = smoothstep(1.0 - uCloudAmt, 1.0 - uCloudAmt + 0.3, n) * smoothstep(0.0, 0.12, h);
    vec3 cc = uCloud * (0.82 + 0.25 * fbm(uv * 3.0));
    col = mix(col, cc, c * 0.92);
  } else {
    vec2 uv = d.xz / (-h + 0.08) * 1.3 + vec2(uTime * 0.004, 0.0);
    float n = fbm(uv);
    float c = smoothstep(0.35, 0.75, n) * uLowCloud * smoothstep(0.0, 0.08, -h);
    col = mix(col, uCloud * 0.95, c * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const NIGHT_Z = new THREE.Color('#081028');
const NIGHT_H = new THREE.Color('#1c2a50');
const NIGHT_B = new THREE.Color('#0a1228');
const WARM = new THREE.Color('#ff9a5a');

export class Sky {
  readonly mesh: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  private tmp = { z: new THREE.Color(), h: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() };

  constructor() {
    this.u = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() },
      uCloud: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
      uCloudAmt: { value: 0.4 }, uLowCloud: { value: 0.5 }, uStars: { value: 0 }, uAurora: { value: 0 }, uTime: { value: 0 }, uHaze: { value: 0.4 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  setTime(t: number) { this.u.uTime.value = t; }

  /** Sets the sky for a theme and time of day (0-24) and returns matching scene lighting. */
  apply(theme: SkyTheme, clock: number, time: number): Lighting {
    const elev0 = Math.sin(((clock - 6) / 12) * Math.PI);
    let day = smooth(-0.15, 0.25, elev0);
    if (theme.night) day = Math.min(day, 0.12);
    const sunset = theme.night ? 0 : Math.exp(-Math.pow(elev0 / 0.2, 2));
    const { z, h, b, c } = this.tmp;
    z.set(theme.zenith); h.set(theme.horizon); b.set(theme.below); c.set(theme.cloud);
    z.lerpColors(NIGHT_Z, z, theme.night ? 1 : day);
    h.lerpColors(NIGHT_H, h, theme.night ? 1 : day).lerp(WARM, sunset * 0.5);
    b.lerpColors(NIGHT_B, b, theme.night ? 1 : day);
    c.multiplyScalar(0.35 + 0.65 * (theme.night ? 1 : day)).lerp(WARM, sunset * 0.35);
    (this.u.uZenith.value as THREE.Color).copy(z);
    (this.u.uHorizon.value as THREE.Color).copy(h);
    (this.u.uBelow.value as THREE.Color).copy(b);
    (this.u.uCloud.value as THREE.Color).copy(c);
    this.u.uCloudAmt.value = theme.cloudAmt;
    this.u.uLowCloud.value = theme.lowCloud;
    this.u.uHaze.value = theme.haze;
    this.u.uStars.value = Math.max(theme.stars ?? 0, 1 - smooth(-0.2, 0.05, elev0));
    this.u.uAurora.value = theme.aurora ?? 0;
    this.u.uTime.value = time;

    const ang = ((clock - 6) / 12) * Math.PI;
    const isDay = elev0 > -0.05;
    const sunDir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.max(0.08, Math.abs(elev0)), -0.45).normalize();
    (this.u.uSunDir.value as THREE.Vector3).copy(isDay ? sunDir : new THREE.Vector3(-sunDir.x, sunDir.y, -sunDir.z));
    const sunColor = isDay ? new THREE.Color('#fff6e4').lerp(WARM, sunset * 0.6) : new THREE.Color('#9ab0ff');
    (this.u.uSunColor.value as THREE.Color).copy(isDay ? sunColor : new THREE.Color('#d8e0ff').multiplyScalar(0.5));
    const lightDay = theme.night ? 0.35 : 0.35 + 0.65 * day;
    return {
      sunDir: isDay ? sunDir : new THREE.Vector3(-sunDir.x, sunDir.y, -sunDir.z),
      sunColor,
      sunIntensity: (isDay ? 2.1 : 0.7) * lightDay,
      hemiSky: new THREE.Color().copy(z).lerp(new THREE.Color('#ffffff'), 0.55),
      hemiGround: new THREE.Color().copy(b).lerp(new THREE.Color('#8a8a8a'), 0.5),
      hemiIntensity: 1.1 * (0.45 + 0.55 * lightDay),
      fog: h.clone(),
    };
  }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

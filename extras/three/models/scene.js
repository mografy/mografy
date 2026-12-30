// A Three.js model as a film of its own, for the editor's Keyframes panel: the film's time is the model's turn
// (30° a second, facing front at 60 s), so its keyframes turn it. It draws on a clear canvas, printed in two inks.
import * as THREE from '../three.module.js';
import riso from './riso.js';
import build, { params as knobs } from 'mografy:model';

export const meta = { width: 960, height: 1200, duration: 120, fps: 60, background: '#ffffff' };
export const params = {};
export function setup(ctx) {
  const canvas = new OffscreenCanvas(meta.width, meta.height);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight('#fff', 2.7), floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: .3 }));
  sun.position.set(-3.5, 7, 6.06); sun.target.position.y = 2; sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5 }); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  const model = build(THREE, Object.fromEntries(Object.entries(knobs).map(([key, knob]) => [key, knob.value])));
  model.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(sun, sun.target, floor, model);
  const camera = new THREE.PerspectiveCamera(24, meta.width / meta.height, 1, 60), tilt = 9 * Math.PI / 180, far = 7.2 / (2 * Math.tan(12 * Math.PI / 180));
  camera.position.set(0, 2.36 + Math.sin(tilt) * far, Math.cos(tilt) * far); camera.lookAt(0, 2.36, 0); camera.updateMatrixWorld();
  const print = riso(THREE, { one: '#2fbf71', two: '#1b3fb5', paper: '#f4f1e6', dots: true, coarse: 1.1, slip: 3 });
  // Drawn once here, at the size of the film: Three.js makes shaders, targets and their (random) ids on the first draw.
  renderer.setSize(meta.width, meta.height, false); print.draw(renderer, scene, camera, model, sun, floor);
  ctx.assets.model = { canvas, renderer, scene, sun, floor, model, camera, print };
}
export function renderFrame({ canvas: target, assets }, time) {
  const ctx = target.canvas.getContext('2d');
  const { canvas, renderer, scene, sun, floor, model, camera, print } = assets.model, m = ctx.getTransform(), k = Math.hypot(m.a, m.b) || 1;
  const w = Math.round(meta.width * k), h = Math.round(meta.height * k), size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
  model.rotation.y = (time - 60) * Math.PI / 6;
  print.draw(renderer, scene, camera, model, sun, floor);
  ctx.clearRect(0, 0, meta.width, meta.height); ctx.drawImage(canvas, 0, 0, meta.width, meta.height);
  // The shadow runs out before the picture ends, instead of being cut off there.
  const fade = ctx.createLinearGradient(0, 0, meta.width, 0); for (const [at, alpha] of [[0, 0], [.12, 1], [.8, 1], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${alpha})`);
  ctx.save(); ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = fade; ctx.fillRect(0, 0, meta.width, meta.height); ctx.restore();
}

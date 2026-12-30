export const name = 'Gift box';
export const params = {
  lid: { label: 'Lid open', value: 0, min: 0, max: 100, unit: '%' },
  loops: { label: 'Bow loops', value: 6, min: 2, max: 10 },
  dots: { label: 'Dots', value: 5, min: 0, max: 9 },
  color: { label: 'Box', value: '#f0402a' },
  ribbon: { label: 'Ribbon', value: '#ffffff' },
};
export default function build(THREE, p) {
  const all = new THREE.Group(), w = 2.5, h = 2.1, o = p.lid / 100;
  const silk = new THREE.MeshPhysicalMaterial({ color: p.ribbon, roughness: 0.35, sheen: 1, side: THREE.DoubleSide });

  // Wrapping paper: a flat colour with dots
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = p.color; g.fillRect(0, 0, 512, 512); g.fillStyle = p.ribbon;
  const step = 512 / Math.max(1, p.dots);
  for (let i = 0; i < p.dots; i++) for (let k = 0; k < p.dots; k++) { g.beginPath(); g.arc((i + (k % 2 ? 0.75 : 0.25)) * step, (k + 0.5) * step, step * 0.11, 0, 7); g.fill(); }
  const print = new THREE.CanvasTexture(c); print.colorSpace = THREE.SRGBColorSpace; print.anisotropy = 8;
  const paper = new THREE.MeshPhysicalMaterial({ map: print, roughness: 0.5, clearcoat: 0.3 });
  const plain = new THREE.MeshPhysicalMaterial({ color: p.color, roughness: 0.5, clearcoat: 0.3 });

  const box = (x, y, z, m) => new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m);
  const put = (parent, mesh, y) => { mesh.position.y = y; parent.add(mesh); return mesh; };
  // Open box: four walls and a floor
  for (let i = 0; i < 4; i++) { const wall = box(w, h, 0.06, paper), a = i * Math.PI / 2; wall.position.set(Math.sin(a) * (w / 2 - 0.03), h / 2, Math.cos(a) * (w / 2 - 0.03)); wall.rotation.y = a; all.add(wall); }
  put(all, box(w, 0.06, w, plain), 0.03);
  for (const a of [0, 1, 2, 3]) { const band = box(0.42, h, 0.02, silk); band.position.set(Math.sin(a * Math.PI / 2) * (w / 2 + 0.01), h / 2, Math.cos(a * Math.PI / 2) * (w / 2 + 0.01)); band.rotation.y = a * Math.PI / 2; all.add(band); }

  // Lid: hinged on the back edge
  const hinge = new THREE.Group(); hinge.position.set(0, h, -w / 2 - 0.08); hinge.rotation.x = -o * 1.75; all.add(hinge);
  const lid = new THREE.Group(); lid.position.z = w / 2 + 0.08; hinge.add(lid);
  put(lid, box(w + 0.18, 0.5, w + 0.18, plain), 0.25);
  put(lid, box(0.44, 0.52, w + 0.2, silk), 0.25); put(lid, box(w + 0.2, 0.52, 0.44, silk), 0.25);

  // Bow: loops of ribbon
  for (let i = 0; i < p.loops; i++) {
    const a = i / p.loops * Math.PI * 2 + 0.4, big = i % 2 ? 0.8 : 1, pts = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24 * Math.PI * 2; pts.push([(1 - Math.cos(t)) * 0.5 * big, Math.sin(t) * 0.34 * big + (1 - Math.cos(t)) * 0.2]); }
    const geo = new THREE.PlaneGeometry(1, 1, 24, 1), at = geo.attributes.position;
    for (let k = 0; k < at.count; k++) { const [x, y] = pts[k % 25], half = 0.05 + x * 0.2; at.setXYZ(k, x, y, k < 25 ? half : -half); }
    geo.computeVertexNormals();
    const loop = new THREE.Mesh(geo, silk); loop.rotation.y = a; loop.position.y = 0.56; lid.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 16), silk); knot.position.y = 0.62; knot.scale.y = 0.75; lid.add(knot);
  return all;
}

export const name = 'Can';
export const params = {
  words: { label: 'Can text', value: 'LIME' },
  tall: { label: 'Height', value: 100, min: 70, max: 125, unit: '%' },
  stripes: { label: 'Stripe count', value: 7, min: 0, max: 14 },
  color: { label: 'Can body', value: '#2050c8' },
  second: { label: 'Stripes', value: '#f0402a' },
};
export default function build(THREE, p) {
  const all = new THREE.Group(), h = 3.9 * p.tall / 100, r = 1.18;
  const metal = new THREE.MeshPhysicalMaterial({ color: '#d9dee2', metalness: 1, roughness: 0.28 });

  // Can artwork: drawn on a canvas, then wrapped around
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
  const g = c.getContext('2d'); g.fillStyle = p.color; g.fillRect(0, 0, 2048, 1024);
  // When stripes and body share an ink, let the paper show instead
  const blank = p.color === '#ffffff', dark = '#101840';
  g.strokeStyle = p.second !== p.color ? p.second : blank ? dark : '#ffffff'; g.lineWidth = 26;
  for (let i = 0; i < p.stripes; i++) {
    g.beginPath();
    for (let x = 0; x <= 2048; x += 8) g.lineTo(x, 1010 - i * 44 + Math.sin(x / 2048 * Math.PI * 8 + i * 0.35) * 26);
    g.stroke();
  }
  g.fillStyle = !blank ? '#ffffff' : p.second === p.color ? dark : p.second; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.min(290, 640 / Math.max(1, [...p.words].length))}px "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  for (const x of [512, 1536]) g.fillText(p.words, x, 330);
  const skin = new THREE.CanvasTexture(c); skin.colorSpace = THREE.SRGBColorSpace; skin.anisotropy = 8;
  skin.wrapS = THREE.RepeatWrapping; skin.offset.x = -0.25;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96, 1, true), new THREE.MeshPhysicalMaterial({ map: skin, metalness: 0.35, roughness: 0.3, clearcoat: 0.6 }));
  body.position.y = 0.32 + h / 2; all.add(body);

  // Top and bottom rims: half an outline, spun around
  const ring = (points, y) => { const m = new THREE.Mesh(new THREE.LatheGeometry(points.map(([a, b]) => new THREE.Vector2(a, b)), 96), metal); m.position.y = y; all.add(m); };
  metal.side = THREE.DoubleSide;
  ring([[0, 0.12], [0.8, 0.1], [0.88, 0], [0.96, 0.02], [1.1, 0.2], [r, 0.33]], 0);
  ring([[r, 0], [1.12, 0.12], [0.98, 0.3], [0.98, 0.36], [1.02, 0.4], [0.98, 0.43], [0.93, 0.38], [0.9, 0.28], [0, 0.28]], 0.31 + h);

  // Pull tab
  const tab = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 12, 36), metal);
  tab.scale.set(0.8, 1.2, 0.6); tab.rotation.x = -Math.PI / 2 + 0.08; tab.position.set(0, h + 0.65, 0.18); all.add(tab);
  const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 24), metal); rivet.position.set(0, h + 0.64, -0.08); all.add(rivet);
  return all;
}

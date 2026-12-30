export const name = 'Phone';
export const params = {
  words: { label: 'Screen text', value: 'HELLO' },
  corner: { label: 'Corner radius', value: 40, min: 0, max: 100, unit: '%' },
  lenses: { label: 'Lenses', value: 3, min: 1, max: 4 },
  color: { label: 'Phone body', value: '#2050c8' },
  screen: { label: 'Screen', value: '#f0402a' },
};
export default function build(THREE, p) {
  const all = new THREE.Group(), w = 2.25, h = 4.6, d = 0.26;
  const plate = (w, h, r) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; };
  const r = 0.08 + p.corner / 100 * 0.5;
  const shell = new THREE.MeshPhysicalMaterial({ color: p.color, metalness: 0.5, roughness: 0.3, clearcoat: 1 });
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(plate(w - 0.1, h - 0.1, r), { depth: d - 0.1, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 6, curveSegments: 24 }), shell);
  body.position.z = -d / 2 + 0.05;

  // Screen: gradient, headline and clock
  const c = document.createElement('canvas'); c.width = 900; c.height = 1900;
  const g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 300, 1900), tint = new THREE.Color(p.screen);
  sky.addColorStop(0, `#${tint.clone().offsetHSL(0, 0, 0.05).getHexString()}`); sky.addColorStop(1, p.screen); g.fillStyle = sky; g.fillRect(0, 0, 900, 1900);
  g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.arc(660, 1420, 520, 0, 7); g.fill(); g.beginPath(); g.arc(180, 1750, 420, 0, 7); g.fill();
  g.fillStyle = p.screen === '#ffffff' ? '#101840' : '#ffffff'; g.textAlign = 'center';
  g.font = '600 84px sans-serif'; g.fillText('8:13', 450, 330);
  g.font = `800 ${Math.min(300, 760 / Math.max(1, [...p.words].length))}px "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif`; g.fillText(p.words, 450, 660);
  g.fillStyle = '#111'; g.beginPath(); g.roundRect(330, 60, 240, 70, 35); g.fill();
  const picture = new THREE.CanvasTexture(c); picture.colorSpace = THREE.SRGBColorSpace; picture.anisotropy = 8;
  const sw = w - 0.16, sh = h - 0.16, face = new THREE.ShapeGeometry(plate(sw, sh, Math.max(0.05, r - 0.03)), 24), uv = face.attributes.uv, at = face.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) / sw + 0.5, at.getY(i) / sh + 0.5);
  const glass = new THREE.Mesh(face, new THREE.MeshBasicMaterial({ map: picture })); glass.position.z = d / 2 + 0.006;

  // Lenses on the back
  const back = new THREE.Group(), black = new THREE.MeshPhysicalMaterial({ color: '#0d1016', roughness: 0.08, clearcoat: 1 });
  for (let i = 0; i < p.lenses; i++) {
    const x = 0.68 - (i % 2) * 0.62, y = 1.78 - Math.floor(i / 2) * 0.62;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.12, 48), shell); rim.rotation.x = Math.PI / 2; rim.position.set(x, y, -d / 2 - 0.05); back.add(rim);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.13, 48), black); lens.rotation.x = Math.PI / 2; lens.position.set(x, y, -d / 2 - 0.06); back.add(lens);
  }
  const whole = new THREE.Group(); whole.add(body, glass, back); whole.position.y = h / 2 + 0.02; whole.rotation.x = -0.04; all.add(whole);
  return all;
}

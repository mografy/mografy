export const name = 'Bottle';
export const params = {
  words: { label: 'Bottle text', value: 'DEW' },
  tall: { label: 'Height', value: 100, min: 70, max: 125, unit: '%' },
  round: { label: 'Shoulder', value: 55, min: 5, max: 100, unit: '%' },
  color: { label: 'Bottle', value: '#f0402a' },
  cap: { label: 'Cap', value: '#ffffff' },
};
export default function build(THREE, p) {
  const all = new THREE.Group(), h = 3 * p.tall / 100, r = 1.05, s = 0.12 + p.round / 100 * 0.75;
  const glass = new THREE.MeshPhysicalMaterial({ color: p.color, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.4, side: THREE.DoubleSide });

  // Body: small round corner at the base, adjustable shoulder
  const edge = new THREE.Path();
  edge.moveTo(0, 0); edge.lineTo(r - 0.14, 0); edge.quadraticCurveTo(r, 0, r, 0.14);
  edge.lineTo(r, h - s); edge.bezierCurveTo(r, h - s * 0.4, r - s * 0.45, h, 0.42, h); edge.lineTo(0.42, h + 0.14);
  all.add(new THREE.Mesh(new THREE.LatheGeometry(edge.getPoints(24), 96), glass));

  // Neck ring and cap
  const gold = new THREE.MeshPhysicalMaterial({ color: '#e2b768', metalness: 1, roughness: 0.25 });
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 64), gold); neck.position.y = h + 0.16; all.add(neck);
  const lid = new THREE.Path(); lid.moveTo(0.56, 0); lid.lineTo(0.56, 1); lid.quadraticCurveTo(0.56, 1.14, 0.42, 1.14); lid.lineTo(0, 1.14);
  const cap = new THREE.Mesh(new THREE.LatheGeometry(lid.getPoints(16), 64), new THREE.MeshPhysicalMaterial({ color: p.cap, roughness: 0.35, clearcoat: 0.5, side: THREE.DoubleSide }));
  cap.position.y = h + 0.24; all.add(cap);

  // Label: a short arc on the front of the body
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#101840'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.min(340, 860 / Math.max(1, [...p.words].length))}px "Songti TC", "LXGW WenKai TC", "Noto Serif TC", serif`; g.fillText(p.words, 512, 470);
  g.fillRect(462, 700, 100, 8);
  const paper = new THREE.CanvasTexture(c); paper.colorSpace = THREE.SRGBColorSpace; paper.anisotropy = 8;
  const wide = 1.35, tall = Math.min(1.45, h - s - 0.35);
  paper.repeat.y = tall / 1.45; paper.offset.y = (1 - paper.repeat.y) / 2;
  const label = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.012, r + 0.012, tall, 48, 1, true, -wide / 2, wide), new THREE.MeshStandardMaterial({ map: paper, roughness: 0.8 }));
  label.position.y = (h - s * 0.6) / 2 + 0.02; all.add(label);
  return all;
}

export const name = 'Bouquet';
export const params = {
  flowers: { label: 'Flower count', value: 9, min: 3, max: 16 },
  petals: { label: 'Petals', value: 12, min: 5, max: 20 },
  open: { label: 'Bloom', value: 60, min: 10, max: 100, unit: '%' },
  color: { label: 'Flowers', value: '#f0402a' },
  vase: { label: 'Vase', value: '#2050c8' },
};
export default function build(THREE, p) {
  const all = new THREE.Group();
  const paint = (color, more) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, side: THREE.DoubleSide, ...more });

  // Vase: draw half the outline, then spin it around
  const side = new THREE.SplineCurve([[0, 0], [0.62, 0.02], [1.08, 0.7], [0.98, 1.3], [0.44, 1.72], [0.42, 1.9], [0.58, 2.02]].map(([x, y]) => new THREE.Vector2(x, y)));
  const glaze = paint(p.vase, { roughness: 0.2, clearcoat: 1 });
  all.add(new THREE.Mesh(new THREE.LatheGeometry(side.getPoints(48), 72), glaze));

  // One petal: a plane that bulges in the middle and curls out at the tip
  const petal = new THREE.PlaneGeometry(1, 1, 8, 12), at = petal.attributes.position, bend = p.open / 100;
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i) * 2, t = at.getY(i) + 0.5, wide = Math.sin(Math.PI * (0.12 + 0.83 * t)) ** 0.7 * 0.27;
    at.setXYZ(i, u * wide, t * 0.86, u * u * 0.09 + t * t * 0.22 * (1 - bend * 2));
  }
  petal.computeVertexNormals();

  const tint = new THREE.Color(p.color), stem = paint('#3c7a3a'), heart = paint('#ffb82e', { roughness: 0.9 });
  const colors = [tint, tint.clone().offsetHSL(0.04, 0, 0.13), new THREE.Color('#fff4e4'), tint.clone().offsetHSL(-0.03, 0, -0.1)].map(c => paint(c));
  for (let i = 0; i < p.flowers; i++) {
    // Golden angle: flowers never crowd, however many there are
    const a = i * 2.39996, r = Math.sqrt((i + 0.4) / p.flowers) * 1.15;
    const top = new THREE.Vector3(Math.cos(a) * r, 4.25 - r * r * 0.75, Math.sin(a) * r);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(top.x * 0.25, 2.7, top.z * 0.25), top);
    all.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.035, 8), stem));
    const flower = new THREE.Group(); flower.position.copy(top);
    flower.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(top.x * 0.75, 1, top.z * 0.75 + 0.35).normalize());
    for (let k = 0; k < p.petals; k++) {
      const leaf = new THREE.Mesh(petal, colors[i % 4]), ring = k % 2;
      leaf.rotation.set((0.25 + bend * 1.15) * (ring ? 0.72 : 1), k / p.petals * Math.PI * 2, 0, 'YXZ');
      leaf.scale.setScalar(ring ? 0.86 : 1); flower.add(leaf);
    }
    const middle = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 12), heart); middle.scale.y = 0.6; middle.position.y = 0.05;
    flower.add(middle); all.add(flower);
  }
  return all;
}

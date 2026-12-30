export const name = 'Star';
export const params = {
  points: { label: 'Points', value: 5, min: 4, max: 12 },
  sharp: { label: 'Sharpness', value: 45, min: 10, max: 80, unit: '%' },
  puffy: { label: 'Puffiness', value: 60, min: 10, max: 100, unit: '%' },
  color: { label: 'Star', value: '#f0402a' },
};
export default function build(THREE, p) {
  const all = new THREE.Group(), R = 1.75, n = 96, m = p.points * 24;
  // Grow rings out from the centre: thick in the middle, thin at the edge, front and back
  const edge = a => { const k = Math.abs(((a * p.points / Math.PI / 2) % 1 + 1) % 1 - 0.5) * 2; return R * (1 - p.sharp / 100 * 0.75 * (1 - k ** 1.15)); };
  const thick = 0.25 + p.puffy / 100 * 0.75, at = [], face = [];
  for (const side of [1, -1]) {
    const from = at.length / 3;
    for (let i = 0; i <= n / 2; i++) for (let k = 0; k <= m; k++) {
      const t = Math.sin(i / (n / 2) * Math.PI / 2), a = k / m * Math.PI * 2, r = edge(a) * t;
      at.push(Math.sin(a) * r, Math.cos(a) * r, side * thick * Math.sqrt(Math.max(0, 1 - t * t)) * (0.62 + 0.38 * edge(a) / R));
    }
    for (let i = 0; i < n / 2; i++) for (let k = 0; k < m; k++) {
      const q = from + i * (m + 1) + k, s = q + m + 1;
      face.push(...(side > 0 ? [q, s, q + 1, s, s + 1, q + 1] : [q, q + 1, s, s, q + 1, s + 1]));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); geo.setIndex(face); geo.computeVertexNormals();
  const star = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: p.color, roughness: 0.22, clearcoat: 1, side: THREE.DoubleSide }));
  star.position.y = 2.2; all.add(star);
  return all;
}

// Risograph print: one plate per ink. The light plate prints the bright areas, the deep plate the dark ones, and the overlap mixes a third colour.
export default function riso(THREE, look) {
  const flat = c => { const n = new THREE.Color(c).getHex(); return new THREE.Vector3(n >> 16, n >> 8 & 255, n & 255).divideScalar(255); };
  const dressed = new WeakMap(), blank = new THREE.Texture(), sun = new THREE.Vector3(), at = new THREE.Vector3(), size = new THREE.Vector4();

  // Plates: no colour yet, only how dense each point is on both plates (red = deep, green = light), plus the part it belongs to
  const plate = own => {
    if (dressed.has(own)) return dressed.get(own);
    own.map?.updateMatrix();
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { sun: { value: sun }, span: { value: new THREE.Vector2() }, id: { value: 0 }, map: { value: own.map ?? blank }, turn: { value: own.map?.matrix ?? new THREE.Matrix3() }, drawn: { value: +!!own.map }, paint: { value: flat(own.color) } },
      vertexShader: `uniform mat3 turn; varying vec3 n, v; varying vec2 u; varying float high;
        void main() { vec4 p = modelViewMatrix * vec4(position, 1.); v = p.xyz; n = normalMatrix * normal; u = (turn * vec3(uv, 1.)).xy; high = (modelMatrix * vec4(position, 1.)).y; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform vec3 sun, paint; uniform vec2 span; uniform float id, drawn; uniform sampler2D map; varying vec3 n, v; varying vec2 u; varying float high;
        void main() {
          vec3 k = normalize(n) * (gl_FrontFacing ? 1. : -1.), c = drawn > .5 ? pow(texture2D(map, u).rgb, vec3(.4545)) : paint;
          float far = clamp((-v.z - span.x) / span.y, 0., 1.), tone = clamp(far * .45 + (.5 - .5 * dot(k, sun)) * 1.1 + (1. - clamp(high / 4.6, 0., 1.)) * .22 - .16, 0., 1.);
          // Cool and dark parts go to the deep plate, warm parts to the light one, near-white lets the paper show
          float bright = dot(c, vec3(.3, .59, .11)), deep = 1. - smoothstep(.25, .42, bright), cold = max(smoothstep(-.02, .12, (c.g + c.b) * .5 - c.r + (c.g > c.r ? .1 : 0.)), deep), white = smoothstep(.8, .9, min(bright, min(c.r, c.g) + .06));
          float dark = mix(smoothstep(.27, .86, tone), .6 + .4 * tone, cold), light = mix(1. - .5 * pow(1. - tone, 3.), smoothstep(.34, .8, tone) * .85, cold);
          gl_FragColor = vec4(mix(max(dark, deep * drawn), mix(smoothstep(.3, .95, tone) * .55, smoothstep(.36, .95, tone) * .6, drawn), white), mix(light, mix(.3 + tone * .4, smoothstep(.2, .8, tone) * .4, drawn), white), 1., id);
        }` });
    own.addEventListener('dispose', () => m.dispose()); dressed.set(own, m); return m;
  };

  // Press: print each plate once, slightly out of register and with uneven ink
  const plates = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });
  const press = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { plates: { value: plates.texture }, px: { value: new THREE.Vector2() }, unit: { value: 1 }, one: { value: null }, two: { value: null }, paper: { value: null }, dots: { value: 0 }, coarse: { value: 1 }, slip: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D plates; uniform vec2 px; uniform float unit, dots, coarse, slip; uniform vec3 one, two, paper;
      float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(chance(i), chance(i + vec2(1, 0)), f.x), mix(chance(i + vec2(0, 1)), chance(i + 1.), f.x), f.y); }
      // Turn density into grain or halftone dots
      float screen(float d, vec2 g, float angle, float seed) {
        if (dots > .5) { vec2 q = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * g / (3.1 * coarse) * 6.2832; float t = .5 + .25 * (cos(q.x) + cos(q.y)), w = .1 / coarse; return smoothstep(-w, w, d * 1.12 - .06 - t); }
        vec2 q = g / coarse; float t = cloud(q * 1.7 + seed) * .5 + chance(floor(q * 2.1) + seed) * .5;
        return smoothstep(-.1, .1, d * 1.28 - .1 - t);
      }
      float print(vec2 p, vec2 g, float angle, float seed, bool deep) {
        vec4 a = texture2D(plates, p / px); float d = deep ? a.r : a.g, edge = 0.;
        for (float i = 0.; i < 8.; i++) { vec4 s = texture2D(plates, (p + vec2(cos(i * .7854), sin(i * .7854)) * .8 * unit) / px); edge += step(.98, s.b) * step(.98, a.b) * step(.006, abs(s.a - a.a)); }
        d *= 1. - smoothstep(1., 4., edge) * .95;
        if (deep) for (float i = 1.; i < 6.; i++) { vec2 c = floor(g), r = vec2(chance(c + i * 17.), chance(c + i * 31.)) - .5; vec4 s = texture2D(plates, (p + r * (.1 + dot(r, r)) * 60. * unit) / px); d += s.a * (1. - s.b) * (1. - a.b) * .13; }
        float uneven = cloud(g * .018 + seed) * .16 + cloud(g * vec2(.012, .16) + seed) * .1 + smoothstep(.74, .95, cloud(g * vec2(.2, .62) + seed * 2.)) * .55;
        return screen(clamp(d, 0., 1.), g, angle, seed) * (1. - uneven);
      }
      void main() {
        vec2 p = gl_FragCoord.xy, g = p / unit, off = vec2(.8, -.55) * slip * unit;
        float a = print(p, g, .26, 11., false), b = print(p + off, g, 1.31, 57., true), body = texture2D(plates, p / px).b;
        vec3 ink = mix(vec3(1.), one, a) * mix(vec3(1.), two, b);
        float solid = max(body, max(a, b));
        gl_FragColor = vec4(paper * ink, 1.) * solid;
      }` });
  const sheet = new THREE.Scene(); sheet.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), press)); sheet.children[0].frustumCulled = false;
  const still = new THREE.Camera();

  return {
    look,
    draw(renderer, scene, camera, model, light, floor, under) {
      renderer.getCurrentViewport(size); const w = size.z, h = size.w, u = press.uniforms, l = this.look;
      if (plates.width !== w || plates.height !== h) plates.setSize(w, h);
      sun.copy(light.position).sub(light.target.position).normalize().transformDirection(camera.matrixWorldInverse);
      const away = at.set(0, 2.2, 0).applyMatrix4(camera.matrixWorldInverse).z, own = []; let id = 0;
      model.traverse(o => {
        if (!o.isMesh) return;
        const m = plate(o.material), k = 0.1 + (++id * 0.618) % 1 * 0.9; own.push([o, o.material]); o.material = m;
        o.onBeforeRender = () => { m.uniforms.id.value = k; m.uniforms.span.value.set(-away - 1.7, 3.4); m.uniformsNeedUpdate = true; };
      });
      const dark = floor.material.opacity, room = scene.environment; floor.material.opacity = 1; scene.environment = null;
      renderer.setRenderTarget(plates); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null);
      floor.material.opacity = dark; scene.environment = room;
      for (const [o, m] of own) { o.material = m; o.onBeforeRender = () => {}; }
      u.px.value.set(w, h); u.unit.value = Math.max(0.8, Math.min(w / 375, h / 675 * 1.6)); u.dots.value = +l.dots; u.coarse.value = l.coarse; u.slip.value = l.slip;
      u.one.value = flat(l.one); u.two.value = flat(l.two); u.paper.value = flat(l.paper);
      const auto = renderer.autoClear; renderer.autoClear = false; renderer.clear(); under?.(); renderer.render(sheet, still); renderer.autoClear = auto;
    },
  };
}

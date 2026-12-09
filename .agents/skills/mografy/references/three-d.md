# 3D layers with Three.js

[three.ts](https://github.com/mografy/mografy/blob/main/extras/three/three.ts) renders a [Three.js](https://threejs.org/) scene as a layer inside a normal Mografy frame: draw 2D backgrounds first, then the 3D layer, then type and overlays. [three-demo.ts](https://github.com/mografy/mografy/blob/main/extras/three/three-demo.ts) is an eight-second tour: a device with a drawn screen orbits into a hero pose among floating shapes.

## When to use it

Use a 3D layer when the brief needs real depth: objects that turn and catch light, product or device models (glTF / GLB), orbiting cameras, depth between layers, reflective or glassy materials. For flat cards, type, UI, flips and parallax, stay in 2D Canvas with the built-in components and `cinema.ts`; they are lighter, sharper for text, and export faster.

## Add to a project

The helper and library are an optional extra, not part of the installed template. If the project already has `scenes/three.ts` and `assets/three.module.js`, read and reuse those local copies. Otherwise add it:

```sh
npx mografy add three projects/<name>
```

`add` keeps any project file you changed (`--force` replaces it); [extras.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/extras.md#adding-one) covers where it copies from. It copies `scenes/three.ts`, the tour `scenes/three-demo.ts`, `assets/three.module.js` and its licence. Without the `mografy` command, download the same files from `https://raw.githubusercontent.com/mografy/mografy/main/extras/three/`.

`three.module.js` is a single minified Three.js r186 bundle (about 0.8 MB, MIT) that also exports `GLTFLoader`, `RoomEnvironment` and `RoundedBoxGeometry`. It lives in `assets/` because scene modules may import only project sources and `@mografy/runtime`; `prepareStage` loads it at runtime from the project. Import the helper locally (`import { prepareStage, stage, orbit } from './three.js'`). `add three` also copies the tour as `scenes/three-demo.ts`; nothing imports it, so delete it unless the user wants the tour.

## Models come from the web, not from you

Never model an object yourself. When a shot needs a real thing (a phone, a plant, a chair, a character, a room), search the web for an existing model and bring it in; primitives (`RoundedBoxGeometry`, spheres, planes) stay for abstract shapes, floors and backdrops only.

1. **Search only clearly licensed free sources**: [Poly Haven](https://polyhaven.com/) (models, textures, HDRIs; CC0), [Kenney](https://kenney.nl/assets) (CC0), [ambientCG](https://ambientcg.com/) (textures; CC0), [Quaternius](https://quaternius.com/) (CC0), and [Sketchfab](https://sketchfab.com/) only for downloadable models marked CC0 or CC-BY. Read the licence on the asset's own page. Skip anything with an unclear licence, NC or ND terms, a game rip, or another brand's product, logo or character.
2. **Prefer a source's glTF / GLB download.** Put each file in `projects/<film>/assets/3d/`, one GLB per model, with a short lowercase name (`assets/3d/desk-lamp.glb`).
3. **Shrink it without compression the loader can't read**: `npx @gltf-transform/cli optimize in.glb assets/3d/name.glb --compress quantize --texture-compress webp --texture-size 2048`. Never leave the default Meshopt or use Draco or KTX2: `loadModel` reads only uncompressed, quantized or WebP-textured files. Keep a model under about 10 MB and use `--texture-size 1024` for small props.
4. **Keep the list** in `assets/3d/CREDITS.md`, one row per file: file, asset name, source URL, author, licence. Every CC-BY asset gets a credit line in the film's end card (`Model "Name" by Author, CC BY 4.0`); ask the person if the film has no end card.
5. **Nothing suitable found**: stop and tell the person what you searched and what was missing; ask them to supply a model or approve a substitute. Do not fall back to building one from primitives.

For environment light, `studioLight` is enough for most films. A Poly Haven HDRI works only as an equirectangular JPG or PNG (there is no HDR loader in the bundle): load it with `THREE.TextureLoader` in `build`, set `mapping = THREE.EquirectangularReflectionMapping`, and assign it to `scene.environment`.

## Contract

The scene contract still holds; Three.js only adds where state lives.

- **Build in `setup`, pose in `renderFrame`.** Create every mesh, geometry, material, light, texture and loaded model inside `prepareStage`'s `build` callback and store the stage in `ctx.assets`. In `renderFrame`, only set properties (positions, rotations, scales, colours, opacity, camera) from `time` and params. Creating Three.js objects in `renderFrame` throws, because their ids use `Math.random`.
- **Set everything you animate, every frame.** The scene graph persists between frames, so a property that is only set in some time ranges keeps a stale value after seeking. Write each animated value from `time` on every call, as with any Mografy pose.
- **No animation mixers, clocks or physics.** Do not use `AnimationMixer.update(delta)`, `Clock` or simulation steps. For a glTF animation clip, set `mixer.setTime(time)` from absolute time.
- **Randomness** comes from `ctx.random()` in setup or `ctx.noise()` per frame, never `Math.random`.

## API

| Helper | Use |
| --- | --- |
| `prepareStage(ctx, build, { fov?, width?, height?, antialias?, toneMapping?, exposure?, library? })` | In `setup`: load Three.js, create the WebGL layer, and call `build({ THREE, scene, camera, renderer, setup })`. Whatever `build` returns becomes `stage.objects`. The camera starts at (0, 0, 10) looking at the origin. Tone mapping defaults to ACES filmic. |
| `stage(ctx, stage, pose, { x?, y?, width?, height?, alpha? })` | In `renderFrame`: `pose({ THREE, scene, camera, objects })` sets this frame, then the layer renders at output resolution and is drawn into the frame (default: covering the canvas). |
| `orbit(camera, yaw, pitch, distance, target?)` | Place the camera on a sphere around a target, in radians. Ease yaw, pitch and distance for camera moves. |
| `studioLight(build, intensity?)` | Soft studio reflections (RoomEnvironment) so metal, glass and clearcoat read well without an HDR file. Add one key and one rim `DirectionalLight` for shape. |
| `loadModel(build, path)` | Load an uncompressed glTF / GLB from `assets/`; returns `{ scene, animations }`. Add `scene` to the stage; for a clip, create an `AnimationMixer` in setup and call `mixer.setTime(time)` in the pose. Draco or Meshopt compressed files are not supported. |
| `canvasTexture(THREE, width, height, draw)` | Draw a 2D canvas once in setup and use it as a texture: screens, labels, posters. It uses the project's registered fonts. |

```ts
export async function setup(ctx: SetupContext) {
  ctx.assets.stage = await prepareStage(ctx, b => {
    const { THREE, scene } = b;
    studioLight(b);
    const cube = new THREE.Mesh(new THREE.RoundedBoxGeometry(2, 2, 2, 6, 0.2), new THREE.MeshPhysicalMaterial({ color: 0x7c5cff, roughness: 0.3, clearcoat: 1 }));
    scene.add(cube);
    return { cube };
  });
}

export function renderFrame(ctx: FrameContext, time: number) {
  const s = ctx.assets.stage as Stage<{ cube: ThreeModule }>;
  stage(ctx, s, ({ camera, objects }) => {
    orbit(camera, 0.3 * Math.sin(time * 0.5), 0.15, 8);
    objects.cube.rotation.y = ease.inOutCubic(pr(time, 0, 2)) * Math.PI;
  });
}
```

## Direction

- Keep one hero object and a motivated camera: a slow orbit, a push-in, or a reveal swing that settles. Key the 3D camera on the film's shot table with `keys` (or read the 2D film camera's `cameraPath` so both move as one), and do not let objects drift during reading holds.
- Put headlines and subtitles in 2D after the 3D layer, not on 3D surfaces; Canvas text is sharper and easier to edit. Use `canvasTexture` for text that belongs to an object, such as a phone screen.
- Leave layout room for type: frame the object with the camera target and distance rather than by moving the object off-centre.
- In portrait (1080 × 1920) the layer follows `ctx.width` / `ctx.height`; pull the camera back or narrow the composition so objects fit the width.

## Rendering and review

- 3D renders with WebGL 2 in the player and in exports, so MP4, WebM, Lottie and SVGA all include it. Exports render each sample on the GPU when Chromium has one; on machines without a GPU, Chromium falls back to software rendering, which is correct but slower.
- Review the camera's extreme poses and the first frames of a reveal, check that objects never clip the frame edge or the type, and seek out of order to confirm every animated property is set from time.

## Cost

- A stage costs a WebGL render plus a copy into the 2D frame on every frame it is drawn. Use one stage per film and reuse it across shots; skip `stage()` entirely while the 3D layer is fully hidden.
- Size the layer to the area it covers (`width`, `height`, `x`, `y`) instead of the full frame when the object is small.
- Keep geometry and materials built in `setup`; per frame, only set transforms and uniforms. Large particle fields belong in one `Points` geometry whose positions a shader or one buffer update moves, not in thousands of meshes.
- **Opening cost** is shader compilation and texture upload, paid once in setup and again whenever the shader set changes:
  - Never toggle a light's `visible`, add or remove lights, or switch `castShadow` during the film: a different light count recompiles every material, a pause of seconds on the first frame of that shot. Fade a light with `intensity` (0 when off) instead; keep `castShadow` fixed.
  - End the `build` callback with `await renderer.compileAsync?.(scene, camera)` (make `build` async) so shaders compile in parallel during setup rather than on the first frames.
  - Create one texture for identical objects and share it; keep repeating textures at the size they are seen (256–512 px for small props). Set `generateMipmaps = false` on canvas textures that are redrawn during the film.
  - Move objects offstage instead of toggling `visible` when they leave for a few shots, if toggling changes what is compiled.
- Bloom and glow around 3D objects go through the runtime's `bloom` on the 2D side, or a single post pass; see [performance.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/performance.md). Run `npx mografy check` after adding the stage and compare the frame cost with and without it.

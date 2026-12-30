import { projectPaths } from '@mografy/render/fs-util';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { modelFilm, projectFile } from '@mografy/render';
import { KEYFRAME_MODELS } from '@mografy/core';
import type { KeyframeModel } from '@mografy/core';
import { installation } from './installation.js';
import { apiPath, PROJECT_HEADER, cancelRenderRequestSchema, exportRequestSchema, keyframesModelSchema, keyframesRequestSchema, keyframesSwitchSchema, gatesRequestSchema, playheadRequestSchema, projectPatchEnvelopeSchema, seekRequestSchema, sheetRequestSchema, sourceRequestSchema, timelineRequestSchema, partRequestSchema } from '@mografy/core';
import { ApiError, Project } from './project.js';
import { body, json, num, rawBody, sendFile } from './http-io.js';
import { sheetPlan } from './sheet-plan.js';
import { clipPeaks, clipThumbs, listVideos, prepareVideoUpload } from './videos.js';
import { addComponentFiles, listAssets } from './rail.js';

/** Building a model takes a moment (Three.js goes into it), and it is the same for every project. */
const models = new Map<KeyframeModel, ReturnType<typeof modelFilm>>();
function keyframeModel(model: KeyframeModel) {
  let film = models.get(model);
  if (!film) { film = modelFilm(join(installation.root, 'extras', 'three', 'models'), model, KEYFRAME_MODELS[model]); models.set(model, film); film.catch(() => models.delete(model)); }
  return film;
}

export async function handleProjectRequest(project: Project, request: IncomingMessage, response: ServerResponse, url: URL, route: string) {
  const expected = request.headers[PROJECT_HEADER];
  if (expected !== undefined) {
    let dir: string;
    try { dir = decodeURIComponent(String(expected)); } catch { throw new ApiError(400, 'INVALID', 'Invalid project header'); }
    if (dir !== project.dir) throw new ApiError(409, 'PROJECT_CHANGED', 'The player switched projects. Reload and try again.');
  }
  const path = url.pathname;
  const scene = /^GET \/scene\/([\da-f]{16})\.js$/.exec(route);
  if (scene) {
    const build = project.build(scene[1]!) ?? { code: await readFile(join(projectPaths(project.dir).builds, `${scene[1]}.js`), 'utf8').catch(() => { throw new ApiError(404, 'NOT_FOUND', 'Unknown version'); }) };
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
    response.end(build.code); return;
  }
  if (route.startsWith('GET /files/') || route.startsWith('HEAD /files/')) {
    const file = await projectFile(project.dir, decodeURIComponent(path.slice(apiPath('files/').length))).catch(error => { throw new ApiError(404, 'NOT_FOUND', String(error.message)); });
    // ?download saves the file under its own name (Unicode names included) instead of opening it.
    if (url.searchParams.has('download')) response.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(basename(file))}`);
    return sendFile(request, response, file);
  }
  switch (route) {
    case 'GET /snapshot': return json(response, 200, project.snapshot());
    case 'POST /assets': {
      // Raw upload into assets/ (music, images, fonts). Returns the project-relative path.
      const name = url.searchParams.get('name') ?? '';
      const path = await project.saveAsset(name, await rawBody(request, 200 * 1024 * 1024)).catch(error => { throw error instanceof ApiError ? error : new ApiError(400, 'INVALID', error instanceof Error ? error.message : String(error)); });
      return json(response, 200, { path });
    }
    case 'POST /thumb': {
      // The player's own picture of the film, 480 px wide, for the project list.
      const png = await rawBody(request, 2 * 1024 * 1024);
      return json(response, 200, { thumbnail: await project.saveThumbnail(png, url.searchParams.get('version') ?? '', url.searchParams.get('revision') ?? '') });
    }
    case 'GET /videos': return json(response, 200, { videos: await listVideos(project.dir) });
    case 'GET /assets/list': return json(response, 200, { assets: await listAssets(project.dir) });
    case 'POST /parts': {
      // A built-in component for the film: its module goes to scenes/parts/; the editor then places it on the timeline.
      const { component } = await body(request, partRequestSchema);
      return json(response, 200, await addComponentFiles(project.dir, component));
    }
    case 'POST /videos': {
      // A video for the timeline's video track: H.264 MP4 is kept as is, anything else is converted first.
      const prepared = await prepareVideoUpload(url.searchParams.get('name') ?? '', await rawBody(request, 1024 * 1024 * 1024));
      const path = await project.saveAsset(prepared.name, prepared.data).catch(error => { throw error instanceof ApiError ? error : new ApiError(400, 'INVALID', error instanceof Error ? error.message : String(error)); });
      return json(response, 200, { path, videos: await listVideos(project.dir) });
    }
    case 'GET /video/peaks': return json(response, 200, await clipPeaks(project.dir, url.searchParams.get('file') ?? ''));
    case 'GET /video/thumbs': {
      const q = url.searchParams;
      const jpg = await clipThumbs(project.dir, q.get('file') ?? '', num(q.get('from') ?? 0, 'from'), num(q.get('to') ?? 1, 'to'), num(q.get('n') ?? 8, 'n'), num(q.get('h') ?? 48, 'h'));
      response.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' }); response.end(jpg); return;
    }
    case 'POST /clips': {
      // A .mografy file for the timeline's clip track, `at` a second of a film `length` long. Returns a clip for each of its Frames.
      const name = url.searchParams.get('name') ?? '';
      const at = Number(url.searchParams.get('at') ?? NaN), length = Number(url.searchParams.get('length') ?? NaN);
      const place = at >= 0 && at <= length && length <= 3600 ? { at, length } : undefined;
      const saved = await project.saveClips(name, await rawBody(request, 50 * 1024 * 1024), place).catch(error => { throw error instanceof ApiError ? error : new ApiError(400, 'INVALID', error instanceof Error ? error.message : String(error)); });
      return json(response, 200, saved);
    }
    case 'PUT /timeline': {
      const { edits, clientId } = await body(request, timelineRequestSchema);
      return json(response, 200, await project.updateTimeline(edits, clientId));
    }
    // The keyframe version of a shot: made from the film's code, saved as it is edited, played or not.
    case 'POST /keyframes': { const { shot, clientId } = await body(request, keyframesRequestSchema); return json(response, 200, await project.makeKeyframes(shot, clientId)); }
    case 'PATCH /keyframes': { const { on, clientId } = await body(request, keyframesSwitchSchema); return json(response, 200, await project.playKeyframes(on, clientId)); }
    case 'POST /keyframes/model': return json(response, 200, await keyframeModel((await body(request, keyframesModelSchema)).model));
    case 'POST /keyframes/save': return json(response, 200, await project.saveKeyframes(url.searchParams.get('shot') ?? '', (await rawBody(request, 60 * 1024 * 1024)).toString('utf8'), url.searchParams.get('client') ?? undefined));
    case 'GET /source': return json(response, 200, await project.readSource());
    case 'POST /source': {
      const { files } = await body(request, sourceRequestSchema);
      return json(response, 200, await project.updateSource(files));
    }
    case 'PATCH /project': {
      const { patch, revision, clientId } = await body(request, projectPatchEnvelopeSchema);
      return json(response, 200, await project.patchProject(patch, revision, clientId));
    }
    case 'PATCH /state': {
      const { playhead, clientId } = await body(request, playheadRequestSchema);
      return json(response, 200, project.setPlayhead(playhead, clientId));
    }
    case 'POST /seek': {
      const { t, clientId } = await body(request, seekRequestSchema);
      return json(response, 200, project.setPlayhead(t, clientId, true));
    }
    case 'GET /still': {
      const kind = url.searchParams.get('kind') === 'output' ? 'output' : 'raw';
      const png = await project.still({ kind, t: num(url.searchParams.get('t') ?? 0, 't') });
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); response.end(png); return;
    }
    case 'POST /sheet': {
      const spec = await body(request, sheetRequestSchema);
      const { project: p, scene: s } = project.current();
      const plan = sheetPlan(spec, p, s);
      const png = await project.still({ kind: 'raw', t: 0 }, plan);
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); response.end(png); return;
    }
    case 'POST /render': {
      const spec = await body(request, exportRequestSchema, 'INVALID_EXPORT');
      return json(response, 202, project.startRender(spec));
    }
    case 'POST /render/cancel': {
      const { id } = await body(request, cancelRenderRequestSchema);
      return json(response, 202, project.cancelRender(id));
    }
    case 'POST /review': return json(response, 200, await project.review());
    case 'POST /deliver': return json(response, 200, await project.deliver());
    case 'POST /check': return json(response, 200, await project.check());
    case 'POST /check/motion': return json(response, 200, await project.motion());
    // The command line asks without a body: the project's own frame rate.
    case 'POST /check/gates': return json(response, 200, await project.gates(request.headers['content-type'] ? (await body(request, gatesRequestSchema)).fps : undefined));
  }
  throw new ApiError(404, 'NOT_FOUND', `Unknown endpoint: ${route}`);
}

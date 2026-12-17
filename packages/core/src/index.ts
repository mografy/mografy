// The public API of @mografy/core. Each area lives in its own module.
export * from './scene-meta.js';
export * from './timeline-schema.js';
export * from './timeline-edit.js';
export * from './export-settings.js';
export * from './project-schema.js';
export * from './scene-checks.js';
export * from './shot-stops.js';
export * from './requests.js';
export * from './parameters.js';
export * from './timing.js';
export * from './source-checks.js';
export * from './api.js';
export * from './extras.js';

export type * from './protocol.js';
export { sceneRuntimeKey } from './scene-inputs.js';
export { GUIDE, SKILL, SKILL_REFERENCES, sharedSkillFiles, obsoleteStoryboardFiles, projectGuide, isLegacyAgentFile } from './guide.js';
export type { Crossing, HoldMotion, MotionFrames, StillText } from './smoothness.js';
export { crossings, deadTime, DEAD_TIME, frameDiffs, holdMotion, smoothness, smoothnessReport, MOTION_LIMITS } from './smoothness.js';
export type { Smoothness, SmoothnessOptions, MotionEvent, MotionEventKind } from './smoothness.js';
export type { GateFailure, GateName, GateReport } from './gates.js';
export { BLUEPRINTS, GATES, gateLines, gateRefusal, launchGates, tableOf, weightGate } from './gates.js';
export type { Join, JoinFault } from './continuity.js';
export { CONTINUITY, joins, joinWarnings } from './continuity.js';
export { BLINK, blinks, blinkNames, blinkWarnings } from './blinks.js';
export type { Blink, SeenThing } from './blinks.js';
export { POINTER, POINTER_FIX, POINTER_LIMIT, pointerProblems, pointerWarnings, within } from './pointer.js';
export type { FrameTrace, PointerFault, PointerProblem, TracedLine, TracedPointer, TracedSpot } from './pointer.js';

// Types of hooks/demo.mjs, generated from its JSDoc with tsc --declaration, for register.tsx and the tests
/** The time of frame k (0 for the first). @param {number} k @param {number} start @param {number} frameMs */
export function frameInstant(k: number, start: number, frameMs?: number): number;
/** The last frame played at `now` (-1 before the first, FRAME_COUNT - 1 after the last). @param {number} now @param {number} start @param {number} frameMs */
export function frameAt(now: number, start: number, frameMs?: number): number;
/**
 * The orchestre-progress/4 document after frame k: frames 0 to k played at their time, following the schema of the contract.
 * @param {number} k @param {number} start @param {number} [frameMs] @returns {Doc}
 */
export function demoDoc(k: number, start: number, frameMs?: number): Doc;
/** What the mod shows after frame k: the document read as a progress.json, marked demo ("DEMO" in the banner). @param {number} k @param {number} start @param {number} [frameMs] @returns {Snapshot} */
export function demoSnapshot(k: number, start: number, frameMs?: number): Snapshot;
/** The legend of frame k: "frame 11/21 · T03 waits for a human", then, on the next line, what to try. @param {number} k */
export function legend(k: number): string;
/** @typedef {import('../types/index.d.ts').Snapshot} Snapshot */
export const DEMO_FRAME_MS: 3000;
export const RETURN_MS: 60000;
export const DEMO_PLAN: "showcase-site";
export const TASKS: {
    id: string;
    title: string;
    phase: number;
    dep: string[];
    model: string;
}[];
export namespace REJECTION {
    let attempt: number;
    let by: string;
    let gaps: string[];
}
export namespace CHANGE {
    let from: string;
    let to: string;
    let reason: string;
}
/** @type {[string, number, Frame][]} */
export const SCENARIO: [string, number, Frame][];
export const FRAME_COUNT: number;
export function demoEnd(start: number, frameMs?: number): number;
export type Snapshot = import("../types/index.d.ts").Snapshot;
export type Doc = Record<string, any>;
export type Frame = (d: Doc, q: string) => void;

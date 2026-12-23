// Types of hooks/usage-model.mjs (0.27.0), for register.tsx
export type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; model?: string }
export type Pending = { t: number; agent: string | null; model: string; input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }
export type Counter = { pending: Pending[]; first: Record<string, number>; ties: Record<string, { task: string; step: string }>; byPrompt: Record<string, true>; who: Record<string, { role: string | null; parent: string | null; effort: string | null; listed: boolean }>; pilotModel: string | null; since: number | null }
export type Sums = { agent: string | null; task: string | null; step: string | null; role?: string | null; parent?: string | null; effort?: string | null; model: string; requests: number; input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }
export type TokensRecord = { kind: 'tokens'; run: number; pilot_model: string | null; sums: Sums[] }
export const WRITE_MS: number
export const GRACE_MS: number
export const COUNTS: string[]
export function newCounter(): Counter
export function tieOf(text: unknown): { task: string; step: string } | null
export function tieOfPrompt(text: unknown): { task: string; step: string } | null
export function noteTie(counter: Counter, agentId: string | null | undefined, text: unknown, prompt?: boolean): boolean
export function count(counter: Counter, request: { t: number; agentId?: string | null; model?: string; usage: object | null | undefined }): boolean
export function runOf(runs: { number: number; start: number | null; end: number | null }[], t: number, agent: string | null, since?: number | null): number | null
export function batches(counter: Counter, runs: { number: number; start: number | null; end: number | null }[], now: number): TokensRecord[]
export function usageCommand(node: string, pluginRoot: string, plan: string, records: object[]): { argv: string[]; stdin: string }
export function knows(counter: Counter, agentId: string | null | undefined): boolean
export function noteWho(counter: Counter, agentId: string | null | undefined, info: { type?: string; parentId?: string; effort?: string | number } | null | undefined, effort?: string | number | null): void

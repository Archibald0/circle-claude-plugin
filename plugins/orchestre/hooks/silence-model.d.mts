// Types of hooks/silence-model.mjs (0.27.0), for register.tsx
export type Activity = { at: Record<string, number>; busy?: Record<string, number> }
export type OpenSilence = { run: number; from: number; step: string | null; agent: string | null; cause: string; alerted: boolean }
export type Limit = { kind: string; percentUsed: number; resetsAt: number | null }
export type SilenceRecord = { kind: 'silence'; run: number; task: string; step: string | null; agent: string | null; from: string; to: string | null; cause: string }
export function newActivity(): Activity
export function begin(act: Activity, agentId: string | null | undefined): void
export function finish(act: Activity, agentId: string | null | undefined): void
export function touch(act: Activity, agentId: string | null | undefined, t: number): void
export function taskActivity(act: Activity, ties: Record<string, { task: string; step: string }>, since: number | null): Record<string, { at: number; agent: string; busy?: true }>
export function limitOf(usage: unknown): Limit | null
export function reconcile(
  open: Record<string, OpenSilence>,
  look: { run: number; tasks: { id: string; step: string | null }[]; activity: Record<string, { at: number; agent: string; busy?: boolean }>; now: number; limited: boolean },
): { records: SilenceRecord[]; alerts: { task: string; step: string | null; minutes: number }[] }

// Types of hooks/guard-model.mjs (V28), for register.tsx
export const DENY_RULES: string[]
export const REFUSALS: { data: string; push: string; merge: string; remote: string }
export function commandsOf(src: unknown, depth?: number): string[][]
export function refusal(command: unknown): string | null
export function dataRefusal(command: unknown, names: unknown): string | null

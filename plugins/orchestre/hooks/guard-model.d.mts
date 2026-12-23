// Types of hooks/guard-model.mjs (V28), for register.tsx
export const DENY_RULES: string[]
export const REFUSALS: { push: string; merge: string; remote: string }
export function commandsOf(src: unknown, depth?: number): string[][]
export function refusal(command: unknown): string | null

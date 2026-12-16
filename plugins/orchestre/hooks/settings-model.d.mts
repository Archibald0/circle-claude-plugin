// Types of hooks/settings-model.mjs (0.28.0), for register.tsx
export type Settings = { sound: boolean; notify: boolean; openPane: boolean }
export const SETTING_DEFAULTS: Settings
export function settingsOf(
  options: Readonly<Record<string, unknown>> | null | undefined,
  stored: { sound?: unknown; notify?: unknown; openPane?: unknown },
): Settings

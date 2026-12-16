// The settings of the mod (0.28.0), declared in the manifest (`userConfig` of plugin.json) and read from `register(on, options)`.
// Where the host gives no `userConfig` (an older Claude Code, a surface that does not carry it), the options hold no value for
// the key, and the mod falls back on what $.store kept. `sound` is the one `/progress sound` writes: what the store holds wins.
//   sound     the sound played with the toast when something waits for you        (default off)
//   notify    a native notification for what waits for you, before the toast      (default on)
//   openPane  the pane opens by itself at the first run started in the session    (default on)

/** What each setting is worth when neither the options nor the store give a boolean. */
export const SETTING_DEFAULTS = { sound: false, notify: true, openPane: true }

/** @param {unknown} v @returns {boolean | null} */
const flag = v => (typeof v === 'boolean' ? v : null)

/**
 * @param {Readonly<Record<string, unknown>> | null | undefined} options what `register` received (the manifest's `userConfig`, defaults filled in)
 * @param {{ sound?: unknown, notify?: unknown, openPane?: unknown }} stored what $.store holds under the same keys (null when nothing is kept)
 * @returns {{ sound: boolean, notify: boolean, openPane: boolean }}
 */
export function settingsOf(options, stored) {
  const o = options && typeof options === 'object' ? options : {}
  const s = stored ?? {}
  return {
    sound: flag(s.sound) ?? flag(o.sound) ?? SETTING_DEFAULTS.sound,
    notify: flag(o.notify) ?? flag(s.notify) ?? SETTING_DEFAULTS.notify,
    openPane: flag(o.openPane) ?? flag(s.openPane) ?? SETTING_DEFAULTS.openPane,
  }
}

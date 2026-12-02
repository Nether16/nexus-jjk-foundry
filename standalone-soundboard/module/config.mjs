export const MODULE_ID = "galact-soundboard";
export const MODULE_TITLE = "Galact's Soundboard";
export const SETTING = "soundboard";
const LEGACY_SCOPES = ["nexus-soundboard", "nexus-jjk"];
const SCOPES = [MODULE_ID, ...LEGACY_SCOPES];

export function isSoundboardPlaylist(playlist) {
  return SCOPES.some(scope => playlist.flags?.[scope]?.soundboardPlaylist === true);
}

export function readSoundboardFlag(document, flag) {
  for (const scope of SCOPES) {
    const value = document.flags?.[scope]?.[flag];
    if (value != null) return value;
  }
}

export function readLegacyConfig() {
  const storage = game.settings.storage.get("world");
  for (const scope of LEGACY_SCOPES) {
    let saved = storage.getSetting(`${scope}.${SETTING}`)?.value;
    if (typeof saved === "string") {
      try { saved = JSON.parse(saved); }
      catch { continue; }
    }
    if (saved?.boards?.length) return saved;
  }
  return null;
}

export async function migrateLegacyConfig() {
  const storage = game.settings.storage.get("world");
  if (storage.getSetting(`${MODULE_ID}.${SETTING}`)) return;
  const legacy = readLegacyConfig();
  if (legacy?.boards?.length) await game.settings.set(MODULE_ID, SETTING, legacy);
}

export async function updateLegacyShortcut() {
  const shortcut = game.macros.find(macro => macro.getFlag("world", "nexusDetachedSoundboard")
    && macro.type === "script" && macro.command === "return game.nexusSoundboard?.open();");
  if (shortcut && ["Mesa de som Nexus", "Galactic Soundboard", "Galact Soundboard", "Galact's"].includes(shortcut.name)) {
    await shortcut.update({ name: MODULE_TITLE });
  }
}

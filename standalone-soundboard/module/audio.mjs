import { MODULE_ID, MODULE_TITLE, isSoundboardPlaylist, readSoundboardFlag } from "./config.mjs";

const PLAYLIST_FLAG = "soundboardPlaylist";
const PLAYLIST_ID = "NexusSoundboard1";
const TRACK_FLAG = "soundboardTrack";
const DEFAULT_VOLUME = 0.5;
const NOOP = () => {};
export const MAX_AUDIO_VOLUME = 2;

function fraction(value, fallback = DEFAULT_VOLUME, maximum = 1) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(0, Math.min(maximum, number)) : fallback;
}

function encodePath(path) {
  const value = String(path ?? "").trim().replaceAll("\\", "/");
  if (/^https?:\/\//i.test(value)) return new URL(value).href;
  return value.split("/").map(part => {
    try {
      return encodeURIComponent(decodeURIComponent(part));
    } catch {
      return encodeURIComponent(part);
    }
  }).join("/");
}

function describeTrack(input) {
  const track = typeof input === "string" ? { path: input } : input ?? {};
  const path = encodePath(track.path);
  const filename = path.split("/").at(-1) || "";
  let basename = filename;
  try {
    basename = decodeURIComponent(filename);
  } catch {
    // An external URL can contain a literal percent sign.
  }
  return { ...track, path, name: track.name || track.label || basename };
}

function timing(value, fallback) {
  const seconds = Number(value ?? fallback);
  return Number.isFinite(seconds) ? Math.max(0.25, seconds) : fallback;
}

function describeLayers(input, gain) {
  const result = new Map();
  for (const layer of input) {
    if (layer.enabled === false || layer.mode === "visual") continue;
    const mode = layer.mode === "random" || layer.mode === "shot" ? "random" : "loop";
    const tracks = new Map();
    for (const entry of layer.tracks ?? layer.paths ?? [layer.path]) {
      const track = describeTrack(entry);
      if (track.path && !tracks.has(track.path)) tracks.set(track.path, track);
    }
    const id = String(layer.id ?? tracks.keys().next().value ?? "");
    if (!tracks.size || !id) continue;
    if (result.has(id)) throw new Error("As camadas precisam ter identificadores diferentes.");

    const low = timing(layer.minDelay ?? layer.min, 15);
    const high = timing(layer.maxDelay ?? layer.max, 35);
    result.set(id, {
      ...layer,
      id,
      mode,
      volume: fraction(layer.volume, DEFAULT_VOLUME, MAX_AUDIO_VOLUME) * gain,
      tracks: [...tracks.values()],
      min: Math.min(low, high),
      max: Math.max(low, high),
    });
  }
  return result;
}

function trackTag(sound) {
  return readSoundboardFlag(sound, TRACK_FLAG);
}

function trackBoost(marker) {
  return Math.max(1, fraction(marker?.boost, 1, MAX_AUDIO_VOLUME));
}

export function registerAudioAmplification() {
  const config = globalThis.CONFIG?.PlaylistSound;
  if (!config?.documentClass) return;
  config.documentClass = class extends config.documentClass {
    #soundboardGain;

    _createSound() {
      const sound = super._createSound();
      this.#soundboardGain = null;
      const marker = trackTag(this);
      if (sound && (marker?.kind === "pad" || isManagedLayer(marker)) && this.parent && isSoundboardPlaylist(this.parent)) {
        // PlaylistSound's stored volume stays within Foundry's 0–1 schema.
        this.#soundboardGain = this.context.createGain();
        this.#soundboardGain.gain.value = trackBoost(marker);
        sound.effects.push(this.#soundboardGain);
      }
      return sound;
    }

    sync() {
      if (this.#soundboardGain) this.#soundboardGain.gain.value = trackBoost(trackTag(this));
      return super.sync();
    }
  };
}

function isManagedLayer(marker) {
  return marker?.kind === "loop" || marker?.kind === "random";
}

function sameSchedule(previous, next) {
  return previous.mode === next.mode && previous.min === next.min && previous.max === next.max
    && previous.tracks.length === next.tracks.length
    && previous.tracks.every((track, index) => track.path === next.tracks[index].path);
}

function requireGM() {
  if (!globalThis.game?.user?.isGM) throw new Error("Apenas o mestre pode controlar o áudio do Soundboard.");
}

/**
 * Uses world Playlist playback to share audio with players. Each logical pad
 * or layer gets its own track for the same path so they can play independently.
 */
export function createAudioEngine({ onChange = NOOP, onEffect = NOOP, onError = console.error } = {}) {
  const layers = new Map();
  const byKey = new Map();
  const hooks = [];
  let playlist = null;
  let operations = Promise.resolve();
  let lastState = "";
  let disposed = false;
  let disposal;

  function enqueue(operation) {
    const result = operations.then(operation);
    operations = result.catch(NOOP);
    return result;
  }

  function currentPlaylist() {
    const collection = globalThis.game?.playlists;
    if (!collection) return null;
    const existing = playlist && collection.get(playlist.id);
    if (existing === playlist && existing) return playlist;
    playlist = collection.find(isSoundboardPlaylist) ?? null;
    byKey.clear();
    return playlist;
  }

  async function ensurePlaylist() {
    const existing = currentPlaylist();
    if (existing) return existing;

    try {
      playlist = await CONFIG.Playlist.documentClass.create({
        _id: PLAYLIST_ID,
        name: `${MODULE_TITLE} · Áudio`,
        description: `Faixas utilizadas pelo ${MODULE_TITLE}.`,
        mode: CONST.PLAYLIST_MODES.DISABLED,
        channel: "environment",
        flags: { [MODULE_ID]: { [PLAYLIST_FLAG]: true } },
      }, { keepId: true });
    } catch (error) {
      playlist = currentPlaylist();
      if (!playlist) throw error;
    }
    if (!playlist) throw new Error("O Foundry não conseguiu criar a playlist do Soundboard.");
    return playlist;
  }

  function getState() {
    const current = currentPlaylist();
    const playingPads = new Set();
    const pausedPads = new Set();
    const activeLayers = new Set(layers.keys());
    for (const sound of current?.sounds ?? []) {
      const marker = trackTag(sound);
      if (marker?.kind === "pad") {
        if (sound.playing) playingPads.add(marker.id);
        else if (Number.isFinite(sound.pausedTime)) pausedPads.add(marker.id);
      } else if (sound.playing && isManagedLayer(marker)) activeLayers.add(marker.id);
    }
    return { playlistId: current?.id ?? null, playingPads: [...playingPads], pausedPads: [...pausedPads], activeLayers: [...activeLayers] };
  }

  function notify() {
    if (disposed) return;
    const state = getState();
    const signature = JSON.stringify(state);
    if (signature === lastState) return;
    lastState = signature;
    onChange(state);
  }

  function publishEffect(effect, context) {
    if (effect) Promise.resolve().then(() => onEffect(effect, context)).catch(onError);
  }

  function listener(document) {
    const current = currentPlaylist();
    if (current && (document.id === current.id || document.parent?.id === current.id)) notify();
  }

  if (globalThis.Hooks?.on) {
    for (const event of ["updatePlaylist", "updatePlaylistSound", "deletePlaylistSound"]) {
      hooks.push([event, Hooks.on(event, listener)]);
    }
    hooks.push(["deletePlaylist", Hooks.on("deletePlaylist", document => {
      if (playlist?.id !== document.id) return;
      playlist = null;
      byKey.clear();
      for (const layer of layers.values()) clearRandom(layer);
      layers.clear();
      notify();
    })]);
  }

  async function getTrack(owner, detail, kind, id, { volume, repeat, fade, channel }) {
    const key = JSON.stringify([kind, id, detail.path]);
    const fadeTime = Number(fade);
    const marker = { key, kind, id };
    if (volume > 1) marker.boost = volume;
    const settings = {
      name: detail.name,
      path: detail.path,
      volume: fraction(volume),
      repeat,
      fade: Number.isFinite(fadeTime) ? Math.round(Math.max(0, fadeTime)) : 0,
      channel,
    };
    let sound = owner.sounds.get(byKey.get(key));
    sound ??= owner.sounds.find(candidate => trackTag(candidate)?.key === key);
    if (!sound) {
      [sound] = await owner.createEmbeddedDocuments("PlaylistSound", [{
        ...settings,
        flags: { [MODULE_ID]: { [TRACK_FLAG]: marker } },
      }]);
      if (!sound) throw new Error("O Foundry não conseguiu registrar o áudio " + detail.name + ".");
    } else {
      const changes = Object.fromEntries(Object.entries(settings).filter(([field, value]) => sound[field] !== value));
      if (trackBoost(trackTag(sound)) !== trackBoost(marker)) {
        changes[`flags.${MODULE_ID}.${TRACK_FLAG}`] = { ...trackTag(sound), ...marker, boost: trackBoost(marker) };
      }
      if (Object.keys(changes).length) await sound.update(changes);
    }
    byKey.set(key, sound.id);
    return sound;
  }

  function padId(pad) {
    if (pad && typeof pad === "object") return String(pad.id ?? encodePath(pad.path));
    return String(pad ?? "");
  }

  function matchingPads(owner, matchesId) {
    return owner?.sounds?.filter(sound => {
      const marker = trackTag(sound);
      return marker?.kind === "pad" && matchesId(marker.id);
    }) ?? [];
  }

  async function stopPads(owner, matchesId) {
    const active = matchingPads(owner, matchesId).filter(sound => sound.playing || Number.isFinite(sound.pausedTime));
    for (const sound of active) await owner.stopSound(sound);
    return active.length > 0;
  }

  async function pausePad(pad) {
    requireGM();
    const owner = currentPlaylist();
    const id = padId(pad);
    const playing = matchingPads(owner, markerId => markerId === id).filter(sound => sound.playing);
    if (!playing.length) return false;
    const ids = new Set(playing.map(sound => sound.id));
    await owner.update({
      playing: owner.sounds.some(sound => sound.playing && !ids.has(sound.id)),
      sounds: playing.map(sound => {
        const time = sound.sound?.currentTime;
        return { _id: sound.id, playing: false, pausedTime: Number.isFinite(time) ? Math.max(0, time) : 0 };
      }),
    });
    return true;
  }

  async function startPad(pad, options, mode) {
    requireGM();
    const track = describeTrack(pad);
    if (!track.path) throw new Error("Selecione um arquivo de áudio para o botão.");
    const id = padId(pad);
    const owner = await ensurePlaylist();
    const matches = matchingPads(owner, markerId => markerId === id);
    const wasPlaying = matches.some(sound => sound.playing);
    if (mode === "resume" && wasPlaying) return true;
    const stopping = mode === "toggle" && wasPlaying;
    for (const sound of matches) {
      const clearPause = Number.isFinite(sound.pausedTime) && (mode === "restart" || stopping || sound.path !== track.path);
      if (sound.playing || clearPause) await owner.stopSound(sound);
    }
    if (stopping) return false;

    for (const sound of owner.sounds) {
      if (sound.playing && trackTag(sound)?.kind === "random" && encodePath(sound.path) === track.path) await owner.stopSound(sound);
    }
    const sound = await getTrack(owner, track, "pad", id, {
      volume: fraction(track.volume, DEFAULT_VOLUME, MAX_AUDIO_VOLUME) * fraction(options.volume, 1),
      repeat: Boolean(track.repeat),
      fade: track.fade ?? 0,
      channel: track.channel ?? "interface",
    });
    const resuming = Number.isFinite(sound.pausedTime);
    await owner.playSound(sound);
    if (!resuming) publishEffect(track.triggerFx ?? track.fx, { kind: "pad", id, path: track.path, name: track.name });
    return true;
  }

  function clearRandom(layer) {
    if (layer.timer != null) clearTimeout(layer.timer);
    layer.timer = null;
  }

  function randomTrack(layer, owner) {
    const playing = new Set(owner.sounds.filter(sound => sound.playing && trackTag(sound)).map(sound => encodePath(sound.path)));
    const available = layer.config.tracks.filter(track => !playing.has(track.path));
    const fresh = available.filter(track => track.path !== layer.previousPath);
    const choices = fresh.length ? fresh : available;
    return choices[Math.floor(Math.random() * choices.length)];
  }

  function scheduleRandom(layer, delay) {
    if (disposed || layers.get(layer.config.id) !== layer) return;
    clearRandom(layer);
    const { min, max } = layer.config;
    const seconds = delay ?? min + Math.random() * (max - min);
    layer.timer = setTimeout(() => {
      layer.timer = null;
      enqueue(async () => {
        if (disposed || layers.get(layer.config.id) !== layer || layer.config.mode !== "random") return;
        requireGM();
        const owner = await ensurePlaylist();
        if (owner.sounds.get(layer.soundId)?.playing) {
          scheduleRandom(layer, 0.5);
          return;
        }
        const track = randomTrack(layer, owner);
        if (track) {
          const sound = await playLayerTrack(owner, layer, track);
          layer.previousPath = track.path;
          layer.soundId = sound.id;
        }
        scheduleRandom(layer);
      }).catch(error => {
        onError(error);
        scheduleRandom(layer);
      });
    }, Math.min(0x7fffffff, seconds * 1000));
  }

  async function playLayerTrack(owner, layer, track) {
    const { id, mode, channel, volume, fade, triggerFx } = layer.config;
    const sound = await getTrack(owner, track, mode, id, {
      volume: volume * fraction(track.volume, 1),
      repeat: mode === "loop",
      fade: fade ?? (mode === "loop" ? 250 : 0),
      channel: track.channel ?? channel ?? "environment",
    });
    if (sound.playing) return sound;
    await owner.playSound(sound);
    publishEffect(track.triggerFx ?? track.fx ?? triggerFx, { kind: mode, id, path: track.path, name: track.name });
    return sound;
  }

  async function reconcileLayers(next) {
    requireGM();
    const owner = next.size ? await ensurePlaylist() : currentPlaylist();
    for (const sound of owner?.sounds ?? []) {
      const marker = trackTag(sound);
      if (!sound.playing || !isManagedLayer(marker)) continue;
      const config = next.get(marker.id);
      const targetPaths = config?.mode === "loop" ? [config.tracks[0]] : config?.tracks;
      if (config?.mode !== marker.kind || !targetPaths?.some(track => track.path === sound.path)) {
        await owner.stopSound(sound);
      }
    }

    for (const [id, layer] of layers) {
      if (next.has(id)) continue;
      clearRandom(layer);
      layers.delete(id);
    }

    const errors = [];
    for (const [id, config] of next) {
      const layer = layers.get(id) ?? { config, timer: null, soundId: null, previousPath: null };
      const reschedule = !sameSchedule(layer.config, config);
      layer.config = config;
      layers.set(id, layer);
      try {
        if (config.mode === "loop") {
          clearRandom(layer);
          layer.soundId = (await playLayerTrack(owner, layer, config.tracks[0])).id;
        } else {
          const playing = owner.sounds.find(sound => {
            if (!sound.playing) return false;
            const marker = trackTag(sound);
            return marker?.id === id && marker.kind === "random";
          });
          if (playing) {
            const track = config.tracks.find(entry => entry.path === playing.path);
            layer.soundId = playing.id;
            if (track) await playLayerTrack(owner, layer, track);
          }
          if (reschedule || layer.timer == null) scheduleRandom(layer);
        }
      } catch (error) {
        clearRandom(layer);
        layers.delete(id);
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, "Algumas camadas de áudio não iniciaram.");
  }

  async function stopOwnedSounds() {
    requireGM();
    for (const layer of layers.values()) clearRandom(layer);
    layers.clear();
    const owner = currentPlaylist();
    const active = owner?.sounds?.filter(sound => {
      const marker = trackTag(sound);
      return marker && (sound.playing || (marker.kind === "pad" && Number.isFinite(sound.pausedTime)));
    });
    if (!active?.length) return;
    await owner.update({
      playing: owner.sounds.some(sound => sound.playing && !trackTag(sound)),
      sounds: active.map(sound => ({ _id: sound.id, playing: false, pausedTime: null })),
    });
  }

  function perform(operation) {
    if (disposed) return Promise.reject(new Error("O controle de áudio do Soundboard foi encerrado."));
    return enqueue(async () => {
      try {
        return await operation();
      } finally {
        notify();
      }
    });
  }

  return {
    getState,
    playPad: (pad, options = {}) => perform(() => startPad(pad, options, "restart")),
    togglePad: (pad, options = {}) => perform(() => startPad(pad, options, "toggle")),
    resumePad: (pad, options = {}) => perform(() => startPad(pad, options, "resume")),
    pausePad: pad => perform(() => pausePad(pad)),
    stopPad: pad => perform(() => {
      requireGM();
      const id = padId(pad);
      return stopPads(currentPlaylist(), markerId => markerId === id);
    }),
    stopBoardPads: boardId => perform(() => {
      requireGM();
      return stopPads(currentPlaylist(), markerId => typeof markerId === "string" && markerId.startsWith(`${boardId}.`));
    }),
    setLayers: (next, { volume = 1 } = {}) => perform(() => reconcileLayers(describeLayers(next ?? [], fraction(volume, 1)))),
    stopLayers: () => perform(() => reconcileLayers(new Map())),
    stopAll: () => perform(stopOwnedSounds),
    destroy({ stop = true } = {}) {
      if (disposal) return disposal;
      disposed = true;
      for (const [event, hook] of hooks) Hooks.off(event, hook);
      disposal = enqueue(async () => {
        for (const layer of layers.values()) clearRandom(layer);
        if (stop && globalThis.game?.user?.isGM) await stopOwnedSounds();
        else layers.clear();
      });
      return disposal;
    },
  };
}

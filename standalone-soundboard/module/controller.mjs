import { createAudioEngine } from "./audio.mjs";
import { createFxEngine } from "./fx.mjs";
import { MODULE_ID, SETTING, isSoundboardPlaylist, readLegacyConfig } from "./config.mjs";
import { createPadLayout } from "./pad-layout.mjs";
import { DIRECT_AUDIO_GROUP, importedBoardTracks } from "./board-transfer.mjs";

const decode = path => {
  try { return decodeURIComponent(path); } catch { return path; }
};

export function trackPath(path) {
  return /^https?:\/\//i.test(path) ? path : decode(path);
}

export function getTrackCatalog() {
  const tracks = new Map();
  for (const sound of game.soundscapeLibrary?.sounds ?? []) {
    if (sound.path && !sound.missing) tracks.set(trackPath(sound.path), { path: trackPath(sound.path), name: sound.name, group: "Biblioteca Soundscape" });
  }
  for (const playlist of game.playlists) {
    if (isSoundboardPlaylist(playlist)) continue;
    for (const sound of playlist.sounds) {
      if (!sound.path) continue;
      const path = trackPath(sound.path);
      const prior = tracks.get(path);
      if (!prior || prior.group === "Biblioteca Soundscape") tracks.set(path, { path, name: sound.name, group: playlist.name });
    }
  }
  const { boards } = worldConfig();
  const addDirect = track => {
    if (!track?.directAudio || !track.path) return;
    const path = trackPath(track.path);
    const existing = tracks.get(path);
    if (existing) existing.directAudio = true;
    else tracks.set(path, { path, name: track.name, group: DIRECT_AUDIO_GROUP, directAudio: true });
  };
  for (const board of boards) {
    for (const pad of board.pads) {
      if (pad.mix && !tracks.has(pad.path)) tracks.set(pad.path, { path: pad.path, name: pad.name, group: "Mixes do Galact’s" });
      addDirect(pad);
      for (const clip of pad.mix?.clips ?? []) addDirect(clip);
    }
    for (const ambience of [...board.moods, ...(board.moodGroups ?? [])]) {
      addDirect(ambience.baseSound);
      for (const layer of ambience.layers ?? []) for (const track of layer.tracks ?? []) addDirect(track);
    }
  }
  for (const track of importedBoardTracks(boards)) {
    if (!tracks.has(track.path)) tracks.set(track.path, track);
  }
  return Array.from(tracks.values()).sort((a, b) => a.group.localeCompare(b.group, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));
}

function emptyBoard(id) {
  return { id, name: "Soundboard", pads: [], moods: [] };
}

function worldConfig() {
  const stored = game.settings.get(MODULE_ID, SETTING);
  if (stored?.boards?.length) return foundry.utils.deepClone(stored);
  const legacy = readLegacyConfig();
  if (legacy?.boards?.length) return foundry.utils.deepClone(legacy);
  return { boards: [emptyBoard("soundboard")] };
}

const identity = (boardId, moodId, layerId) => `${boardId}.${moodId}.${layerId}`;
const groupIdentity = (boardId, groupId) => `${boardId}.group.${groupId}`;
const LEGACY_EFFECT_ID = "legacy";
const fxScene = () => game.scenes.active ?? globalThis.canvas?.scene;
const findById = (items, id) => items.find(item => item.id === id);
const moodGroup = (board, mood) => mood?.group ? board.moodGroups?.find(group => group.name === mood.group) : null;
const onlyLayer = (layers, id) => Object.fromEntries(layers.map(layer => [layer.id, layer.id === id]));
const ambienceKey = (boardId, scope, id) => JSON.stringify([boardId, scope, id]);
const layerEnabled = (layer, overrides) => Boolean(layer) && (Object.hasOwn(overrides ?? {}, layer.id) ? overrides[layer.id] : layer.enabled !== false);

export function getAmbienceEffects(owner) {
  if (Array.isArray(owner?.effects)) return owner.effects.filter(effect => typeof effect?.id === "string" && effect.id);
  return owner?.fx ? [{ ...owner.fx, id: LEGACY_EFFECT_ID }] : [];
}

function ambienceVisuals(boardId, scope, owner, legacyId) {
  return getAmbienceEffects(owner).map(({ id, ...fx }) => ({
    // Keep the old group identity even after its singular effect is saved in the array.
    id: id === LEGACY_EFFECT_ID && legacyId ? legacyId : `ambienceEffect:${JSON.stringify([boardId, scope, owner.id, id])}`,
    fx
  }));
}

export class SoundboardController {
  constructor(onChange, onError) {
    this.onChange = onChange;
    this.onError = onError;
    this.config = worldConfig();
    this.boardId = this.config.boards[0].id;
    this.inspected = new Map();
    this.inspectedGroups = new Map();
    this.ambiences = new Map();
    this.sharedEnabled = new Map();
    this.visualLayers = new Map();
    this.queue = Promise.resolve();
    this.fx = createFxEngine();
    this.audio = createAudioEngine({
      onChange,
      onError,
      onEffect: (effect) => this.fx.trigger(effect, fxScene()).catch(onError)
    });
  }

  get board() { return findById(this.config.boards, this.boardId); }
  get activeAmbiences() {
    const active = [];
    for (const [key, state] of this.ambiences) {
      const board = findById(this.config.boards, state.boardId);
      if (!board) continue;
      const mood = state.moodId ? findById(board.moods, state.moodId) : undefined;
      const group = mood ? moodGroup(board, mood) : findById(board.moodGroups ?? [], state.groupId);
      if (state.moodId ? mood : group) active.push({ key, state, board, mood, group });
    }
    return active;
  }
  get activeBoard() { return this.activeAmbiences.at(-1)?.board ?? null; }
  get activeMood() { const latest = this.activeAmbiences.at(-1); return latest ? latest.mood : null; }
  get activeGroup() { const latest = this.activeAmbiences.at(-1); return latest ? latest.group : null; }
  get current() {
    const latest = this.activeAmbiences.at(-1);
    if (!latest) return null;
    const { boardId, moodId = null, enabled = {} } = latest.state;
    const groupId = latest.group?.id ?? null;
    return { boardId, moodId, groupId, enabled, groupEnabled: this.sharedEnabled.get(ambienceKey(boardId, "group", groupId)) ?? {} };
  }
  get inspectedGroup() { return findById(this.board.moodGroups ?? [], this.inspectedGroups.get(this.boardId)); }
  get visibleMood() {
    if (this.inspectedGroup) return null;
    return findById(this.board.moods, this.inspected.get(this.boardId)) ?? this.board.moods[0] ?? null;
  }
  get visibleGroup() {
    const mood = this.visibleMood;
    return this.inspectedGroup ?? (mood ? moodGroup(this.board, mood) : this.board.moodGroups?.[0]) ?? null;
  }
  enabled(layer, source = "mood") {
    const shared = source === "group";
    const id = (shared ? this.visibleGroup : this.visibleMood)?.id;
    const key = ambienceKey(this.boardId, source, id);
    const overrides = shared ? this.sharedEnabled.get(key) : this.ambiences.get(key)?.enabled;
    return layerEnabled(layer, overrides);
  }

  activate(boardId, scope, ambience, enabled = {}) {
    if (ambience.activationMode !== "stack") this.ambiences.clear();
    const key = ambienceKey(boardId, scope, ambience.id);
    if (scope === "mood") this.ambiences.set(key, { boardId, moodId: ambience.id, enabled });
    else this.ambiences.set(key, { boardId, groupId: ambience.id });
  }

  serialize(task) {
    const next = this.queue.then(task);
    this.queue = next.catch(this.onError);
    return next;
  }

  selectBoard(id) {
    if (!findById(this.config.boards, id)) return;
    this.boardId = id;
    this.onChange();
  }

  inspectMood(id) {
    if (!findById(this.board.moods, id)) return;
    this.inspectedGroups.delete(this.boardId);
    this.inspected.set(this.boardId, id);
    this.onChange();
  }

  inspectGroup(id) {
    if (!findById(this.board.moodGroups ?? [], id)) return;
    this.inspectedGroups.set(this.boardId, id);
    this.onChange();
  }

  save(config, boardId = this.boardId) {
    return this.serialize(() => this.#save(config, boardId));
  }

  addImportedBoard(board) {
    return this.serialize(async () => {
      const config = worldConfig();
      if (findById(config.boards, board.id)) throw new Error("Este painel já foi importado.");
      const names = new Set(config.boards.map(item => item.name.toLocaleLowerCase()));
      const name = board.name;
      for (let number = 1; names.has(board.name.toLocaleLowerCase()); number++) {
        const suffix = ` (importado${number > 1 ? ` ${number}` : ""})`;
        board.name = name.slice(0, 80 - suffix.length).trimEnd() + suffix;
      }
      config.boards.push(board);
      await this.#save(config, board.id);
    });
  }

  addDirectAudioPads(boardId, tracks) {
    return this.serialize(async () => {
      const config = worldConfig();
      const board = findById(config.boards, boardId);
      if (!board) throw new Error("Este painel não está mais disponível.");
      const paths = new Set(board.pads.map(pad => trackPath(pad.path)));
      const origins = new Set(board.pads.map(pad => pad.fileOrigin).filter(Boolean));
      let added = 0;
      for (const track of tracks) {
        const path = trackPath(track.path);
        if (paths.has(path) || (track.fileOrigin && origins.has(track.fileOrigin))) continue;
        board.pads.push({ ...track, path, id: foundry.utils.randomID(), volume: 1, hotkey: "", repeat: false });
        paths.add(path);
        if (track.fileOrigin) origins.add(track.fileOrigin);
        added++;
      }
      if (added) await this.#save(config, this.boardId);
      return added;
    });
  }

  saveMixedPad(boardId, padId, { name, path, mix }, replacing) {
    return this.serialize(async () => {
      const config = worldConfig();
      const board = findById(config.boards, boardId);
      if (!board) throw new Error("Este painel não está mais disponível.");
      const index = board.pads.findIndex(pad => pad.id === padId);
      if (replacing && index < 0) throw new Error("Este pad não está mais disponível.");
      if (!replacing && index >= 0) throw new Error("Este pad já existe.");
      const existing = board.pads[index] ?? { id: padId, volume: 1, hotkey: "", repeat: false };
      const pad = { ...existing, name, path, mix };
      if (replacing) board.pads[index] = pad;
      else board.pads.push(pad);
      await this.#save(config, this.boardId);
    });
  }

  async #save(config, boardId) {
    await game.settings.set(MODULE_ID, SETTING, config);
    this.config = config;
    this.boardId = boardId;
    await this.reconcile();
    this.onChange();
  }

  savePadLayout(boardId, layout) {
    return this.serialize(async () => {
      const config = foundry.utils.deepClone(this.config);
      const board = findById(config.boards, boardId);
      if (!board) throw new Error("Este painel foi excluído.");
      board.padLayout = createPadLayout({ ...board, padLayout: layout });
      await game.settings.set(MODULE_ID, SETTING, config);
      this.config = config;
      this.onChange();
    });
  }

  deleteBoard(id) {
    return this.serialize(async () => {
      const config = foundry.utils.deepClone(this.config);
      const index = config.boards.findIndex(board => board.id === id);
      if (index < 0) return;
      config.boards.splice(index, 1);
      if (!config.boards.length) config.boards.push(emptyBoard(foundry.utils.randomID()));
      const next = this.boardId === id ? config.boards[Math.min(index, config.boards.length - 1)].id : this.boardId;
      try {
        await this.#save(config, next);
      } finally {
        if (!findById(this.config.boards, id)) {
          this.inspected.delete(id);
          this.inspectedGroups.delete(id);
          await this.audio.stopBoardPads(id);
        }
      }
    });
  }

  reloadConfig() {
    this.config = worldConfig();
    if (!this.board) this.boardId = this.config.boards[0].id;
    this.onChange();
  }

  playMood(id) {
    const boardId = this.boardId;
    return this.serialize(async () => {
      const board = findById(this.config.boards, boardId);
      const mood = findById(board?.moods ?? [], id);
      if (!mood) return;
      this.inspectedGroups.delete(boardId);
      this.inspected.set(boardId, id);
      const key = ambienceKey(boardId, "mood", id);
      if (!this.ambiences.delete(key)) this.activate(boardId, "mood", mood);
      this.onChange();
      await this.reconcile();
    });
  }

  playGroup(id) {
    const boardId = this.boardId;
    return this.serialize(async () => {
      const board = findById(this.config.boards, boardId);
      const group = findById(board?.moodGroups ?? [], id);
      if (!group) return;
      this.inspectedGroups.set(boardId, id);
      const key = ambienceKey(boardId, "group", id);
      if (!this.ambiences.delete(key)) this.activate(boardId, "group", group);
      this.onChange();
      await this.reconcile();
    });
  }

  toggleLayer(id, source = "mood") {
    const boardId = this.boardId;
    const shared = source === "group";
    const contextId = (shared ? this.visibleGroup : this.visibleMood)?.id;
    if (!contextId) return;
    return this.serialize(async () => {
      const board = findById(this.config.boards, boardId);
      const context = findById((shared ? board?.moodGroups : board?.moods) ?? [], contextId);
      const layers = context?.layers ?? [];
      const layer = findById(layers, id);
      if (!layer) return;
      const key = ambienceKey(boardId, source, contextId);
      if (shared) {
        const active = this.activeAmbiences.some(entry => entry.board.id === boardId && entry.group?.id === contextId);
        if (active) {
          const prior = this.sharedEnabled.get(key);
          this.sharedEnabled.set(key, { ...prior, [id]: !layerEnabled(layer, prior) });
        } else {
          this.inspectedGroups.set(boardId, contextId);
          this.activate(boardId, "group", context);
          this.sharedEnabled.set(key, onlyLayer(layers, id));
        }
      } else {
        const state = this.ambiences.get(key);
        if (state) state.enabled = { ...state.enabled, [id]: !layerEnabled(layer, state.enabled) };
        else this.activate(boardId, "mood", context, onlyLayer(layers, id));
      }
      this.onChange();
      await this.reconcile();
    });
  }

  async reconcile() {
    const scene = fxScene();
    const active = this.activeAmbiences;
    const keys = new Set(active.map(entry => entry.key));
    for (const key of this.ambiences.keys()) if (!keys.has(key)) this.ambiences.delete(key);
    const layers = [];
    const groupVisuals = [];
    const moodVisuals = [];
    const groups = new Set();
    for (const { board, state, mood, group } of active) {
      if (mood) {
        for (const layer of mood.layers ?? []) {
          if (layerEnabled(layer, state.enabled)) layers.push({ ...layer, enabled: true, id: identity(board.id, mood.id, layer.id) });
        }
        moodVisuals.push(...ambienceVisuals(board.id, "mood", mood));
      }
      if (!group) continue;
      const key = ambienceKey(board.id, "group", group.id);
      if (groups.has(key)) continue;
      groups.add(key);
      const prefix = groupIdentity(board.id, group.id);
      const overrides = this.sharedEnabled.get(key);
      for (const layer of group.layers ?? []) {
        if (layerEnabled(layer, overrides)) layers.push({ ...layer, enabled: true, id: `${prefix}.${layer.id}` });
      }
      groupVisuals.push(...ambienceVisuals(board.id, "group", group, prefix));
    }
    for (const key of this.sharedEnabled.keys()) if (!groups.has(key)) this.sharedEnabled.delete(key);
    await Promise.all([this.audio.setLayers(layers), this.reconcileVisuals([...layers, ...groupVisuals, ...moodVisuals], scene)]);
    this.onChange();
  }

  async reconcileVisuals(layers, scene) {
    const next = new Map(layers.filter(layer => layer.fx).map(layer => [layer.id, layer.fx]));
    const signature = effect => `${scene?.id ?? ""}:${JSON.stringify(effect)}`;
    for (const [id, prior] of this.visualLayers) {
      if (next.has(id) && prior === signature(next.get(id))) continue;
      await this.fx.stopLayer(id);
      this.visualLayers.delete(id);
    }
    if (!scene) return;
    for (const [id, effect] of next) {
      if (this.visualLayers.get(id) === signature(effect)) continue;
      await this.fx.startLayer(id, effect, scene);
      this.visualLayers.set(id, signature(effect));
    }
  }

  playPad(id, { toggle = false, mode } = {}) {
    const pad = findById(this.board.pads, id);
    if (!pad?.path) return;
    const scoped = { ...pad, id: `${this.boardId}.${id}` };
    if (mode === "resume") return this.audio.resumePad(scoped);
    if (mode === "restart") return this.audio.playPad(scoped);
    return toggle || mode === "toggle" || pad.repeat ? this.audio.togglePad(scoped) : this.audio.playPad(scoped);
  }

  pausePad(id) { return this.audio.pausePad(`${this.boardId}.${id}`); }

  stopAmbience() {
    return this.serialize(async () => {
      this.ambiences.clear();
      await this.reconcile();
    });
  }

  stopAll() {
    return this.serialize(async () => {
      this.ambiences.clear();
      this.sharedEnabled.clear();
      await Promise.all([this.audio.stopAll(), this.fx.stopAll?.() ?? this.reconcileVisuals([], fxScene())]);
      this.visualLayers.clear();
      this.onChange();
    });
  }

  sceneChanged() {
    if (this.ambiences.size) void this.serialize(() => this.reconcile()).catch(() => {});
  }
}

function importedSound(sound) {
  return { name: sound.name || "Faixa", path: trackPath(sound.path) };
}

function importLayer(sound, groupType) {
  const random = groupType === 5 || sound.type === 2;
  const members = sound.sounds ?? [sound];
  const sources = members.filter(item => item.path).map(importedSound);
  const chosen = !random && sources.length > 1 ? members.find(item => item.id === sound.current && item.path) : null;
  return {
    id: foundry.utils.randomID(), name: sound.name || "Camada", mode: random ? "random" : "loop",
    tracks: chosen ? [importedSound(chosen)] : random ? sources : sources.slice(0, 1), volume: Number(sound.volume ?? .5),
    min: Number(sound.from ?? sound.interval?.from ?? 20), max: Number(sound.to ?? sound.interval?.to ?? 90),
    enabled: sound.status === "on", fx: null, triggerFx: null
  };
}

export async function importSoundscapes() {
  if (!game.modules.get("soundscape-adventure")?.active) return [];
  const paths = game.settings.get("soundscape-adventure", "soundscapes").split(";").map(path => path.trim()).filter(Boolean);
  const boards = [];
  for (const path of paths) {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Não foi possível abrir ${path}.`);
    const soundscape = await response.json();
    const pads = new Map();
    const moods = [];
    for (const mood of Object.values(soundscape.moods ?? {})) {
      const layers = [];
      for (const sound of mood.sounds ?? []) {
        if (!sound.path) continue;
        if ((sound.type === 1 || sound.type === 2) && !sound.group) layers.push(importLayer(sound));
        else if ([3, 7].includes(sound.type)) {
          const key = trackPath(sound.path);
          if (!pads.has(key)) pads.set(key, { ...importedSound(sound), id: foundry.utils.randomID(), volume: Number(sound.volume ?? .5), hotkey: "", repeat: false, fx: null });
        }
      }
      for (const group of mood.groups ?? []) {
        if ([4, 5].includes(group.type)) {
          const layer = importLayer(group, group.type);
          if (layer.tracks.length) layers.push(layer);
        } else if (group.type === 6) {
          for (const sound of group.sounds ?? []) {
            if (!sound.path) continue;
            const key = trackPath(sound.path);
            if (!pads.has(key)) pads.set(key, { ...importedSound(sound), id: foundry.utils.randomID(), volume: Number(sound.volume ?? .5), hotkey: "", repeat: false, fx: null });
          }
        }
      }
      moods.push({ id: foundry.utils.randomID(), name: mood.name || "Mood", group: "", layers });
    }
    if (moods.length || pads.size) boards.push({ id: foundry.utils.randomID(), source: path, name: soundscape.name || "Soundscape", pads: [...pads.values()], moods });
  }
  return boards;
}

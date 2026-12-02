const MAGIC = "GALACTS1";
const HEADER_SIZE = 12;
const MAX_MANIFEST = 8 * 1024 * 1024;
export const BOARD_FILE_EXTENSION = ".galacts";
export const IMPORT_AUDIO_ROOT = "assets/galacts-soundboard";
const AUDIO_TYPES = { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/opus", webm: "audio/webm", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", mid: "audio/midi" };
export const AUDIO_FILE_ACCEPT = Object.keys(AUDIO_TYPES).map(extension => `.${extension}`).join(",");
export const DIRECT_AUDIO_GROUP = "Arquivos do Soundpad";

function ensure(condition, message = "O arquivo do painel é inválido ou está incompleto.") {
  if (!condition) throw new Error(message);
}

function expectItems(items) {
  ensure(Array.isArray(items));
  const ids = new Set();
  for (const item of items) {
    ensure(item && typeof item.name === "string" && typeof item.id === "string" && item.id && !ids.has(item.id));
    ids.add(item.id);
  }
  return items;
}

function* audioReferences(board) {
  ensure(board && typeof board.name === "string" && board.name.trim());
  for (const pad of expectItems(board.pads)) {
    ensure(typeof pad.path === "string" && pad.path);
    yield [pad, "path", pad.name];
    if (pad.mix) for (const clip of expectItems(pad.mix.clips)) {
      ensure(typeof clip.path === "string" && clip.path);
      yield [clip, "path", clip.name];
    }
  }
  const groups = expectItems(board.moodGroups ?? []);
  for (const group of groups) if (group.baseSound) {
    ensure(typeof group.baseSound.path === "string" && group.baseSound.path);
    yield [group.baseSound, "path", group.baseSound.name ?? group.name];
  }
  for (const ambience of [...expectItems(board.moods), ...groups]) {
    for (const layer of expectItems(ambience.layers)) {
      if (layer.path) yield [layer, "path", layer.name];
      for (const key of ["tracks", "paths"]) {
        const tracks = layer[key] ?? [];
        ensure(Array.isArray(tracks));
        for (const [index, track] of tracks.entries()) {
          if (typeof track === "string" && track) yield [tracks, index, layer.name];
          else {
            ensure(typeof track?.path === "string" && track.path);
            yield [track, "path", track.name ?? layer.name];
          }
        }
      }
    }
  }
}

function cleanWorldLinks(board) {
  let removed = 0;
  function clean(effect) {
    if (!effect || typeof effect !== "object") return null;
    if (effect.regionUuid) {
      removed++;
      return null;
    }
    if (effect.macroUuid || effect.regions?.length) removed++;
    delete effect.macroUuid;
    delete effect.regions;
    for (const property of ["effects", "particles", "filters"]) {
      if (Array.isArray(effect[property])) effect[property] = effect[property].map(clean).filter(Boolean);
    }
    return effect.type || effect.effects?.length || effect.particles?.length || effect.filters?.length ? effect : null;
  }

  const ambiences = [...board.moods, ...(board.moodGroups ?? [])];
  const items = [...board.pads, ...ambiences, ...ambiences.flatMap(item => item.layers)];
  for (const item of items) {
    for (const property of ["fx", "triggerFx"]) if (item[property]) item[property] = clean(item[property]);
    if (Array.isArray(item.effects)) item.effects = item.effects.map(clean).filter(Boolean);
    for (const track of item.tracks ?? []) {
      if (track.fx) track.fx = clean(track.fx);
      if (track.triggerFx) track.triggerFx = clean(track.triggerFx);
    }
  }
  return removed;
}

function isRemote(path) {
  return typeof path === "string" && /^https?:\/\//i.test(path) && URL.canParse(path);
}

function localPath(value) {
  ensure(typeof value === "string" && value, "Há uma faixa sem caminho neste painel.");
  let path = value;
  try { path = decodeURIComponent(path); } catch { /* Literal percent sign in the filename. */ }
  path = path.replaceAll("\\", "/").replace(/^\//, "");
  const parts = path.split("/");
  const extension = parts.at(-1).split(".").at(-1).toLowerCase();
  ensure(!path.includes(":") && parts.every(part => part && part !== "." && part !== "..") && Object.hasOwn(AUDIO_TYPES, extension),
    `Formato de áudio incompatível no painel: ${value}`);
  return { path, extension, url: parts.map(encodeURIComponent).join("/") };
}

export function trackFromAudioPath(value) {
  const remote = isRemote(value);
  const { path, extension } = localPath(remote ? new URL(value).pathname : value);
  const filename = path.split("/").at(-1);
  return { path: remote ? value : path, name: filename.slice(0, -(extension.length + 1)) || filename, group: DIRECT_AUDIO_GROUP, directAudio: true };
}

export async function exportBoard(board, { route, progress = () => {} }) {
  const copy = structuredClone(board);
  const references = [...audioReferences(copy)];
  delete copy.source;
  const removedLinks = cleanWorldLinks(copy);
  const assets = new Map();
  for (const [item, property, name] of references) {
    if (isRemote(item[property])) continue;
    const asset = localPath(item[property]);
    if (!assets.has(asset.path)) assets.set(asset.path, { ...asset, name, index: assets.size });
    item[property] = `@audio/${assets.get(asset.path).index}`;
  }

  const files = [];
  const contents = [];
  for (const { extension, url, path, name } of assets.values()) {
    progress(files.length + 1, assets.size);
    let file;
    try {
      const response = await fetch(route(url));
      if (response.ok && !response.headers.get("Content-Type")?.includes("text/html")) file = await response.blob();
    } catch { /* Report the audio filename below. */ }
    ensure(file?.size, `Não foi possível incluir o áudio ${path}.`);
    files.push({ extension, size: file.size, name: String(name) });
    contents.push(file);
  }

  const manifest = new TextEncoder().encode(JSON.stringify({ board: copy, files, removedLinks }));
  ensure(manifest.byteLength <= MAX_MANIFEST, "A configuração do painel é grande demais para exportar.");
  const header = new Uint8Array(HEADER_SIZE);
  header.set(new TextEncoder().encode(MAGIC));
  new DataView(header.buffer).setUint32(MAGIC.length, manifest.byteLength);
  return { blob: new Blob([header, manifest, ...contents]), removedLinks };
}

function parseManifest(text) {
  return JSON.parse(text, (key, value) => {
    ensure(!["__proto__", "constructor", "prototype"].includes(key));
    return value;
  });
}

export async function readBoardFile(file) {
  const header = await file.slice(0, HEADER_SIZE).arrayBuffer();
  ensure(header.byteLength === HEADER_SIZE && new TextDecoder().decode(header.slice(0, MAGIC.length)) === MAGIC,
    "Escolha um arquivo de painel exportado pelo Galact's Soundboard.");
  const length = new DataView(header).getUint32(MAGIC.length);
  ensure(length > 0 && length <= MAX_MANIFEST && HEADER_SIZE + length <= file.size);
  const { board, files, removedLinks } = parseManifest(await file.slice(HEADER_SIZE, HEADER_SIZE + length).text());
  ensure(Array.isArray(files));
  const references = [...audioReferences(board)];
  const referenced = new Set();
  for (const [item, property] of references) {
    const path = item[property];
    if (isRemote(path)) continue;
    const match = typeof path === "string" && /^@audio\/(0|[1-9]\d*)$/.exec(path);
    ensure(match && Number(match[1]) < files.length);
    referenced.add(Number(match[1]));
  }
  ensure(referenced.size === files.length);

  let offset = HEADER_SIZE + length;
  const media = files.map(({ extension, size, name }) => {
    ensure(Object.hasOwn(AUDIO_TYPES, extension) && Number.isSafeInteger(size) && size > 0 && size <= file.size - offset);
    const blob = file.slice(offset, offset + size, AUDIO_TYPES[extension]);
    offset += size;
    return { extension, name, blob };
  });
  ensure(offset === file.size);
  delete board.source;
  return { board, media, references, removedLinks: cleanWorldLinks(board) + (Number.isSafeInteger(removedLinks) && removedLinks > 0 ? removedLinks : 0) };
}

async function ensureDirectory(picker, directory) {
  try { await picker.createDirectory("data", directory); }
  catch (error) {
    const parent = directory.split("/").slice(0, -1).join("/");
    const present = await picker.browse("data", parent);
    if (!present.dirs.includes(directory)) throw error;
  }
}

async function prepareAudioDirectory(picker, folder) {
  const directory = `${IMPORT_AUDIO_ROOT}/${folder}`;
  for (const path of ["assets", IMPORT_AUDIO_ROOT, directory]) await ensureDirectory(picker, path);
  return directory;
}

async function uploadAudio(picker, directory, file) {
  const result = await picker.upload("data", directory, file, {}, { notify: false });
  const path = result?.path ? localPath(result.path).path : "";
  ensure(path.startsWith(`${directory}/`), `Não foi possível enviar o áudio ${file.name}.`);
  return path;
}

export async function storeMixAudio(picker, blob, id) {
  const directory = await prepareAudioDirectory(picker, "mixes");
  return uploadAudio(picker, directory, new File([blob], `${id}.wav`, { type: "audio/wav" }));
}

export async function storePadAudio(files, { picker, batchId, existingOrigins, progress = () => {} }) {
  ensure(typeof batchId === "string" && /^[a-z0-9-]+$/i.test(batchId));
  const seen = new Set(existingOrigins);
  const tracks = [];
  const failures = [];
  let skipped = 0;
  let directory;
  for (const [index, file] of files.entries()) {
    progress(index + 1, files.length);
    const fileOrigin = JSON.stringify([file.name, file.size, file.lastModified]);
    if (seen.has(fileOrigin)) { skipped++; continue; }
    try {
      const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
      ensure(file.size > 0 && Object.hasOwn(AUDIO_TYPES, extension));
      const name = file.name.slice(0, -(extension.length + 1)) || file.name;
      directory ??= await prepareAudioDirectory(picker, `pads-${batchId}`);
      const filename = `${index + 1}-${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 64) || "audio"}.${extension}`;
      const path = await uploadAudio(picker, directory, new File([file], filename, { type: AUDIO_TYPES[extension] }));
      tracks.push({ name, path, directAudio: true, fileOrigin });
      seen.add(fileOrigin);
    } catch {
      failures.push(file.name);
    }
  }
  return { tracks, failures, skipped };
}

export async function importBoard(file, { picker, boardId, progress = () => {} }) {
  const { board, media, references, removedLinks } = await readBoardFile(file);
  ensure(typeof boardId === "string" && /^[a-z0-9]+$/i.test(boardId));
  board.id = boardId;
  board.imported = true;
  const directory = media.length ? await prepareAudioDirectory(picker, boardId) : "";
  const paths = [];
  for (const [index, { extension, blob, name }] of media.entries()) {
    progress(index + 1, media.length);
    const title = String(name ?? "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 48);
    const filename = `${index + 1}${title ? `-${title}` : ""}.${extension}`;
    paths.push(await uploadAudio(picker, directory, new File([blob], filename, { type: blob.type })));
  }
  for (const [item, property] of references) {
    const path = item[property];
    if (!isRemote(path)) item[property] = paths[Number(path.slice("@audio/".length))];
  }
  return { board, removedLinks };
}

export function importedBoardTracks(boards) {
  return boards.filter(board => board.imported).flatMap(board => [...audioReferences(board)]
    .filter(([item, property]) => typeof item[property] === "string" && item[property].startsWith(`${IMPORT_AUDIO_ROOT}/`))
    .map(([item, property, name]) => ({ path: item[property], name, group: board.name })));
}

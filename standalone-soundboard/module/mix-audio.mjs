export const MIX_MAX_CLIPS = 32;
export const MIX_MAX_DURATION = 120;
export const MIX_MAX_REVERB_DECAY = 6;
export const MIX_DEFAULT_REVERB_DECAY = 1.2;

const SAMPLE_RATE = 44_100;
const CHANNELS = 2;
const WAVEFORM_BINS = 192;
const MAX_SOURCE_BYTES = 64 * 1024 * 1024;
const MAX_DECODED_BYTES = 128 * 1024 * 1024;

function setting(value, fallback, min, max, label) {
  const number = value == null || value === "" ? fallback : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${label} deve estar entre ${min} e ${max}.`);
  }
  return number;
}

function clipSource(clip, index) {
  const label = typeof clip?.name === "string" ? clip.name.trim() : "";
  const name = label || `Faixa ${index + 1}`;
  const path = clip?.path;
  if (typeof path !== "string" || !path) throw new Error(`Escolha um áudio para ${name}.`);
  return { name, path };
}

function validateClip(clip, index) {
  const { name, path } = clipSource(clip, index);
  return {
    name, path,
    start: setting(clip.start, 0, 0, MIX_MAX_DURATION, `${name}: posição`),
    trimStart: setting(clip.trimStart, 0, 0, Number.MAX_SAFE_INTEGER, `${name}: início do recorte`),
    trimEnd: setting(clip.trimEnd, 0, 0, Number.MAX_SAFE_INTEGER, `${name}: fim do recorte`),
    volume: setting(clip.volume, 1, 0, 2, `${name}: volume`),
    fadeIn: setting(clip.fadeIn, 0, 0, MIX_MAX_DURATION, `${name}: entrada gradual`),
    fadeOut: setting(clip.fadeOut, 0, 0, MIX_MAX_DURATION, `${name}: saída gradual`),
    reverb: setting(clip.reverb, 0, 0, 1, `${name}: reverb`)
  };
}

function sourceUrl(path, route) {
  if (/^https?:\/\//i.test(path)) return path;
  if (/^[\w+.-]+:/i.test(path)) throw new Error("Origem de áudio incompatível.");
  const parts = path.replaceAll("\\", "/").replace(/^\/+/, "").split("/");
  const encoded = parts.map(part => {
    try { part = decodeURIComponent(part); } catch { /* Filename containing a literal percent sign. */ }
    if (!part || part === "." || part === ".." || /[/\\]/.test(part)) throw new Error("Caminho de áudio inválido.");
    return encodeURIComponent(part);
  });
  return route(encoded.join("/"));
}

async function fetchSource(clip, decoder, route, signal) {
  let response;
  try {
    response = await fetch(sourceUrl(clip.path, route), { signal });
  } catch {
    signal?.throwIfAborted();
    throw new Error(`Não foi possível carregar ${clip.name}. Áudios externos precisam permitir acesso pelo Foundry.`);
  }
  if (!response.ok || response.headers.get("Content-Type")?.includes("text/html")) {
    throw new Error(`Não foi possível carregar ${clip.name}. Confira se o áudio está disponível.`);
  }
  if (Number(response.headers.get("Content-Length")) > MAX_SOURCE_BYTES) {
    throw new Error(`${clip.name} ultrapassa 64 MB. Use uma versão menor para o mix.`);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_SOURCE_BYTES) throw new Error(`${clip.name} ultrapassa 64 MB. Use uma versão menor para o mix.`);
  try {
    const buffer = await decoder.decodeAudioData(bytes);
    signal?.throwIfAborted();
    return buffer;
  } catch {
    signal?.throwIfAborted();
    throw new Error(`O navegador não conseguiu ler o áudio de ${clip.name}.`);
  }
}

function offlineAudioContext() {
  const OfflineContext = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
  if (!OfflineContext) throw new Error("Este navegador não permite renderizar mixes de áudio.");
  return OfflineContext;
}

function validateClips(clips, validate) {
  if (!Array.isArray(clips) || !clips.length) throw new Error("Adicione pelo menos uma faixa ao mix.");
  if (clips.length > MIX_MAX_CLIPS) throw new Error(`Um mix pode ter até ${MIX_MAX_CLIPS} faixas.`);
  return clips.map(validate);
}

async function loadSources(clips, OfflineContext, { route = path => path, progress = () => {}, signal }, select = buffer => buffer) {
  signal?.throwIfAborted();
  const sources = new Map(clips.map(clip => [clip.path, clip]));
  const decoder = new OfflineContext(CHANNELS, 1, SAMPLE_RATE);
  const loaded = new Map();
  let decodedBytes = 0;
  for (const [path, clip] of sources) {
    progress(loaded.size + 1, sources.size);
    const buffer = await fetchSource(clip, decoder, route, signal);
    decodedBytes += buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
    if (decodedBytes > MAX_DECODED_BYTES) throw new Error("Os áudios de origem ocupam espaço demais para este mix. Use arquivos menores.");
    loaded.set(path, select(buffer));
  }
  return loaded;
}

function summarizeSource(buffer) {
  const count = Math.min(WAVEFORM_BINS, buffer.length);
  const peaks = Array(count).fill(0);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let bin = 0; bin < count; bin++) {
      const start = Math.floor(bin * samples.length / count);
      const end = Math.floor((bin + 1) * samples.length / count);
      let peak = peaks[bin];
      for (let frame = start; frame < end; frame++) {
        const amplitude = Math.abs(samples[frame]);
        if (amplitude > peak) peak = amplitude;
      }
      peaks[bin] = Math.min(1, peak);
    }
  }
  return { duration: buffer.duration, peaks };
}

export async function readMixDurations(clips, options = {}) {
  const durations = await loadSources(validateClips(clips, clipSource), offlineAudioContext(), options, buffer => buffer.duration);
  return Object.fromEntries(durations);
}

export async function readMixSources(clips, options = {}) {
  const summaries = await loadSources(validateClips(clips, clipSource), offlineAudioContext(), options, summarizeSource);
  return Object.fromEntries(summaries);
}

function positionClip(clip, buffer) {
  const sourceEnd = Math.min(clip.trimEnd || buffer.duration, buffer.duration);
  const length = sourceEnd - clip.trimStart;
  if (length < 1 / SAMPLE_RATE) throw new Error(`O fim do recorte de ${clip.name} precisa ficar depois do início.`);
  return { ...clip, buffer, length, end: clip.start + length };
}

function impulse(context, seconds) {
  const buffer = context.createBuffer(CHANNELS, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  let random = 126482;
  for (let channel = 0; channel < CHANNELS; channel++) {
    const values = buffer.getChannelData(channel);
    let diffuse = 0;
    for (let frame = 0; frame < values.length; frame++) {
      random ^= random << 13;
      random ^= random >>> 17;
      random ^= random << 5;
      const noise = (random >>> 0) / 0x80000000 - 1;
      diffuse = diffuse * 0.45 + noise * 0.55;
      const time = frame / SAMPLE_RATE;
      const attack = Math.min(1, time / (0.012 + 0.006 * channel));
      const decay = (1 - frame / values.length) ** 3;
      values[frame] = diffuse * attack * decay;
    }
  }
  return buffer;
}

function scheduleClip(context, clip, reverb) {
  if (!clip.volume) return;
  const source = context.createBufferSource();
  source.buffer = clip.buffer;
  const envelope = context.createGain();
  const fadeScale = Math.min(1, clip.length / (clip.fadeIn + clip.fadeOut));
  const fadeIn = clip.fadeIn * fadeScale;
  const fadeOut = clip.fadeOut * fadeScale;
  envelope.gain.setValueAtTime(fadeIn ? 0 : clip.volume, clip.start);
  if (fadeIn) envelope.gain.linearRampToValueAtTime(clip.volume, clip.start + fadeIn);
  if (fadeOut) {
    envelope.gain.setValueAtTime(clip.volume, clip.end - fadeOut);
    envelope.gain.linearRampToValueAtTime(0, clip.end);
  }
  source.connect(envelope);

  if (!clip.reverb) envelope.connect(context.destination);
  else {
    const angle = clip.reverb * Math.PI / 2;
    const dry = context.createGain();
    const wet = context.createGain();
    dry.gain.value = Math.cos(angle);
    wet.gain.value = Math.sin(angle);
    envelope.connect(dry).connect(context.destination);
    envelope.connect(wet).connect(reverb);
  }
  source.start(clip.start, clip.trimStart, clip.length);
}

function writeWav(buffer) {
  const frameBytes = CHANNELS * 2;
  const pcmSize = buffer.length * frameBytes;
  const wav = new DataView(new ArrayBuffer(44 + pcmSize));
  wav.setUint32(0, 0x52494646); // RIFF
  wav.setUint32(4, 36 + pcmSize, true);
  wav.setUint32(8, 0x57415645); // WAVE
  wav.setUint32(12, 0x666d7420); // fmt followed by a space
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true); // Uncompressed PCM
  wav.setUint16(22, CHANNELS, true);
  wav.setUint32(24, SAMPLE_RATE, true);
  wav.setUint32(28, SAMPLE_RATE * frameBytes, true);
  wav.setUint16(32, frameBytes, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461); // data
  wav.setUint32(40, pcmSize, true);

  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  let peak = 1;
  for (const values of channels) {
    for (const value of values) peak = Math.max(peak, Math.abs(value));
  }
  const scale = 32767 / peak;
  for (let frame = 0; frame < buffer.length; frame++) {
    const offset = 44 + frame * frameBytes;
    wav.setInt16(offset, Math.round(channels[0][frame] * scale), true);
    wav.setInt16(offset + 2, Math.round(channels[1][frame] * scale), true);
  }
  return new Blob([wav.buffer], { type: "audio/wav" });
}

export async function renderMix(mix, options = {}) {
  const OfflineContext = offlineAudioContext();
  const clips = validateClips(mix?.clips, validateClip);
  const decay = setting(mix.reverbDecay, MIX_DEFAULT_REVERB_DECAY, 0.1, MIX_MAX_REVERB_DECAY, "Duração do reverb");
  const buffers = await loadSources(clips, OfflineContext, options);
  const positioned = clips.map(clip => positionClip(clip, buffers.get(clip.path)));
  const hasReverb = clip => clip.volume && clip.reverb;
  const end = Math.max(...positioned.map(clip => clip.end + (hasReverb(clip) ? decay : 0)));
  if (end > MIX_MAX_DURATION + 1 / SAMPLE_RATE) throw new Error(`O mix pode durar até ${MIX_MAX_DURATION} segundos, incluindo a cauda do reverb.`);
  const frames = Math.ceil(Math.min(end, MIX_MAX_DURATION) * SAMPLE_RATE);
  const context = new OfflineContext(CHANNELS, frames, SAMPLE_RATE);
  let reverb;
  if (positioned.some(hasReverb)) {
    reverb = context.createConvolver();
    reverb.buffer = impulse(context, decay);
    reverb.connect(context.destination);
  }
  for (const clip of positioned) scheduleClip(context, clip, reverb);
  const mixed = await context.startRendering();
  options.signal?.throwIfAborted();
  const sources = Object.fromEntries(Array.from(buffers, ([path, buffer]) => [path, summarizeSource(buffer)]));
  const durations = Object.fromEntries(Array.from(buffers, ([path, buffer]) => [path, buffer.duration]));
  return { blob: writeWav(mixed), duration: mixed.duration, durations, sources };
}

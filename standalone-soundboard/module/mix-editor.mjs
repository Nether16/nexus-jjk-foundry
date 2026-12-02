import { MIX_DEFAULT_REVERB_DECAY, MIX_MAX_CLIPS, MIX_MAX_DURATION, MIX_MAX_REVERB_DECAY } from "./mix-audio.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const time = seconds => `${number.format(seconds)} s`;
const bounded = (value, min, max) => Math.max(min, Math.min(Number(value) || 0, max));
const precise = value => Math.round(value * 1000) / 1000;
const sourceType = "application/x-galacts-track";
const stepSizes = [0, .01, .05, .1, .25, .5];
const zoomLevels = [45, 75, 120, 180, 280, 420, 620];
const timings = new Set(["start", "trimStart", "trimEnd", "fadeIn", "fadeOut"]);

function button(action, label, glyph, { id, title, cls = "nx-small", lock = true } = {}) {
  return `<button type="button" class="${cls}" data-nx-action="${action}"${id ? ` data-id="${escape(id)}"` : ""}${lock ? " data-mix-lock" : ""}
    ${title ? `title="${escape(title)}" aria-label="${escape(title)}"` : ""}><i class="fa-solid fa-${glyph}" aria-hidden="true"></i>${label ? `<span>${escape(label)}</span>` : ""}</button>`;
}

export function makeMixClip(path, name, start = 0, lane = 0) {
  return { id: foundry.utils.randomID(), path, name, start, lane, trimStart: 0, trimEnd: 0, volume: 1, fadeIn: 0, fadeOut: 0, reverb: 0 };
}

export function restoreMixClip(clip, index) {
  const { id, path, name, lane } = clip;
  return {
    id, path, name,
    lane: Number.isInteger(lane) && lane >= 0 && lane < MIX_MAX_CLIPS ? lane : Math.min(index, MIX_MAX_CLIPS - 1),
    start: bounded(clip.start, 0, MIX_MAX_DURATION),
    trimStart: bounded(clip.trimStart, 0, Number.MAX_SAFE_INTEGER), trimEnd: bounded(clip.trimEnd, 0, Number.MAX_SAFE_INTEGER),
    fadeIn: bounded(clip.fadeIn, 0, MIX_MAX_DURATION), fadeOut: bounded(clip.fadeOut, 0, MIX_MAX_DURATION),
    volume: bounded(clip.volume ?? 1, 0, 2), reverb: bounded(clip.reverb, 0, 1),
    sourceDuration: bounded(clip.sourceDuration, 0, Number.MAX_SAFE_INTEGER),
    ...(clip.directAudio ? { directAudio: true } : {})
  };
}

export function nextMixLane(draft) {
  const used = new Set(draft.clips.map(clip => clip.lane));
  for (let lane = 0; lane < MIX_MAX_CLIPS; lane++) if (!used.has(lane)) return lane;
  return 0;
}

function sourceDuration(draft, clip) {
  return draft.sources[clip.path]?.duration ?? draft.durations[clip.path] ?? 0;
}

function clipEnd(clip, duration) {
  return clip.trimEnd ? Math.min(clip.trimEnd, duration || clip.trimEnd) : duration;
}

function clipLength(clip, duration) {
  const end = clipEnd(clip, duration);
  return end > 0 ? Math.max(.01, end - clip.trimStart) : .65;
}

function numberField(field, label, value, { max = MIX_MAX_DURATION, min = 0, optional = false } = {}) {
  return `<label class="nx-mix-time">${label}<input data-mix-lock data-mix-field="${field}" type="number" min="${min}" max="${max}" step="any"
    value="${optional && !value ? "" : escape(precise(value ?? 0))}"${optional ? ' placeholder="Até o fim"' : ""}></label>`;
}

function rangeField(field, label, value, max) {
  const percentage = Math.round(value * 100);
  return `<label class="nx-mix-slider"><span>${label} <output>${percentage}%</output></span>
    <input data-mix-lock data-mix-field="${field}" type="range" min="0" max="${max}" value="${percentage}"></label>`;
}

function libraryMarkup(catalog) {
  const groups = Map.groupBy(catalog, track => track.group || "Áudios");
  return [...groups].map(([group, tracks]) => `<div class="nx-mix-library-group" data-mix-library-group="${escape(group)}"><h4>${escape(group)}</h4>
    ${tracks.map(({ path, name }) => `<button class="nx-mix-library-item" type="button" data-mix-lock data-mix-library-path="${escape(path)}" data-mix-library-name="${escape(name)}" draggable="true" title="${escape(name)} · clique ou arraste para uma trilha">
      <i class="fa-solid fa-wave-square" aria-hidden="true"></i><span>${escape(name)}</span><i class="fa-solid fa-plus" aria-hidden="true"></i></button>`).join("")}</div>`).join("");
}

function inspectorMarkup(draft, clip) {
  if (!clip) return `<div class="nx-mix-inspector-head"><h3>Clipe</h3><small>Selecione um áudio na linha do tempo.</small></div>`;
  const index = draft.clips.indexOf(clip);
  return `<div data-mix-clip="${escape(clip.id)}"><div class="nx-mix-inspector-head"><h3 title="${escape(clip.name)}">${escape(clip.name)}</h3>
    ${index > 0 ? button("mix-chain", "Após a anterior", "forward-step", { id: clip.id }) : ""}
    ${button("mix-duplicate", "", "copy", { id: clip.id, title: "Duplicar clipe", cls: "nx-icon" })}
    ${button("mix-remove", "", "trash", { id: clip.id, title: "Remover clipe", cls: "nx-icon nx-mix-remove" })}</div>
    <div class="nx-mix-inspector-fields">
      ${numberField("start", "Posição (s)", clip.start)}
      ${numberField("trimStart", "Corte inicial (s)", clip.trimStart, { max: Number.MAX_SAFE_INTEGER })}
      ${numberField("trimEnd", "Corte final (s)", clip.trimEnd, { optional: true, max: Number.MAX_SAFE_INTEGER })}
      ${numberField("fadeIn", "Fade de entrada (s)", clip.fadeIn)}
      ${numberField("fadeOut", "Fade de saída (s)", clip.fadeOut)}
      ${rangeField("volume", "Volume", clip.volume ?? 1, 200)}
      ${rangeField("reverb", "Reverb", clip.reverb ?? 0, 100)}
    </div></div>`;
}

function waveform(clip, info) {
  if (!info?.peaks.length) return "";
  const first = Math.floor(clip.trimStart / info.duration * info.peaks.length);
  const last = Math.ceil(clipEnd(clip, info.duration) / info.duration * info.peaks.length);
  const bands = info.peaks.slice(first, last);
  const stride = Math.max(1, Math.ceil(bands.length / 72));
  const bars = [];
  for (let index = 0; index < bands.length; index += stride) {
    const peak = Math.max(...bands.slice(index, index + stride));
    bars.push(`<span style="--nx-mix-peak:${Math.max(3, Math.round(peak * 100))}%"></span>`);
  }
  return `<span class="nx-mix-waveform" aria-hidden="true">${bars.join("")}</span>`;
}

function gridMetrics(draft) {
  const pixelsPerSecond = zoomLevels[draft.zoom];
  const step = pixelsPerSecond >= 400 ? .25 : pixelsPerSecond >= 150 ? .5 : pixelsPerSecond >= 55 ? 1 : 2;
  const end = Math.max(draft.result?.duration ?? 0, ...draft.clips.map(clip => {
    const tail = clip.reverb && clip.volume ? draft.reverbDecay : 0;
    return clip.start + clipLength(clip, sourceDuration(draft, clip)) + tail;
  }));
  const range = Math.min(MIX_MAX_DURATION, Math.ceil(Math.max(720 / pixelsPerSecond, end + step, draft.cursor + step) / step) * step);
  const laneCount = Math.min(MIX_MAX_CLIPS, Math.max(4, ...draft.clips.map(clip => clip.lane + 2)));
  return { range, step, pixels: Math.ceil(range * pixelsPerSecond), laneCount };
}

function gridMarkup(draft, { range, step, laneCount }) {
  const head = '<span class="nx-mix-playhead" aria-hidden="true"></span>';
  const ticks = [];
  for (let current = 0; current < range; current += step) {
    ticks.push(`<span class="nx-mix-tick" style="left:${100 * current / range}%">${time(current)}</span>`);
  }
  const lanes = Map.groupBy(draft.clips, clip => clip.lane);
  const rows = Array.from({ length: laneCount }, (_, lane) => {
    const track = (lanes.get(lane) ?? []).map(clip => {
      const duration = sourceDuration(draft, clip);
      const length = clipLength(clip, duration);
      const classes = `nx-mix-block${duration ? "" : " nx-mix-block-pending"}`;
      return `<div class="${classes}" role="slider" tabindex="0" aria-label="${escape(clip.name)}" aria-valuemin="0" aria-valuemax="${MIX_MAX_DURATION}" aria-valuenow="${clip.start}"
        aria-valuetext="${time(clip.start)}" title="${escape(clip.name)} · ${time(clip.start)}" data-mix-block="${escape(clip.id)}" aria-selected="false"
        style="--nx-mix-start:${100 * clip.start / range}%;--nx-mix-width:${100 * length / range}%;--nx-mix-color:var(--nx-mix-color-${lane % 4})">
        <span class="nx-mix-clip-title">${escape(clip.name)}</span>${waveform(clip, draft.sources[clip.path])}
        ${duration ? '<span class="nx-mix-trim" data-mix-trim="left" title="Arraste para recortar o início"></span><span class="nx-mix-trim" data-mix-trim="right" title="Arraste para recortar o fim"></span>' : ""}
      </div>`;
    });
    const empty = lane === 0 && !draft.clips.length ? '<small class="nx-mix-empty">Arraste um áudio da biblioteca para uma trilha.</small>' : "";
    return `<div class="nx-mix-track-label" style="--nx-mix-color:var(--nx-mix-color-${lane % 4})">Trilha ${lane + 1}</div>
      <div class="nx-mix-lane" data-mix-lane="${lane}">${track.join("")}${empty}${head}</div>`;
  });
  return `<div class="nx-mix-track-label nx-mix-track-header">Trilhas</div><div class="nx-mix-ruler" data-mix-ruler data-mix-range="${range}" tabindex="0" aria-label="Régua de tempo">${ticks.join("")}${head}</div>${rows.join("")}`;
}

export function renderMixEditor(draft, catalog) {
  const title = draft.padId ? "Editar mix" : "Criar mix";
  return `<div class="nx-edit-backdrop"><div class="nx-editor nx-mix-editor" data-mix-editor role="dialog" aria-modal="true" aria-labelledby="nx-mix-title">
    <header class="nx-mix-header"><h2 id="nx-mix-title">${title}</h2>
      <label class="nx-mix-name">Nome do pad<input name="name" data-mix-lock data-mix-field="name" value="${escape(draft.name)}" maxlength="80" autocomplete="off"></label>
      <div class="nx-mix-transport">${button("mix-preview", "Ouvir", "play", { title: "Ouvir prévia a partir do cursor" })}${button("mix-stop", "Parar", "stop", { lock: false })}
        <output data-mix-time aria-label="Posição do cursor">0 s</output></div>
      ${button("close-editor", "", "xmark", { cls: "nx-icon", title: "Fechar editor de mix" })}
    </header>
    <div class="nx-mix-workspace">
      <aside class="nx-mix-library" aria-label="Biblioteca"><div class="nx-mix-library-head"><div class="nx-mix-library-title"><h3>Biblioteca</h3>
        ${button("browse-audio-file", "Arquivos", "folder-open", { title: "Procurar arquivo no Foundry" })}</div>
        <input aria-label="Buscar na biblioteca" type="search" data-mix-field="trackSearch" placeholder="Buscar áudio" value="${escape(draft.trackSearch)}"></div>
        <div class="nx-mix-library-list"><div data-mix-library-tracks data-count="${catalog.length}">${libraryMarkup(catalog)}</div><small data-mix-empty-library hidden>Nenhum áudio encontrado.</small></div></aside>
      <section class="nx-mix-arrangement" aria-label="Arranjo"><div class="nx-mix-arrangement-tools"><h3>Arranjo</h3>
        ${button("mix-zoom-out", "", "magnifying-glass-minus", { cls: "nx-icon", title: "Diminuir zoom", lock: false })}
        ${button("mix-zoom-in", "", "magnifying-glass-plus", { cls: "nx-icon", title: "Aumentar zoom", lock: false })}
        <label>Encaixe<select data-mix-field="snap">${stepSizes.map(step => `<option value="${step}"${step === draft.snap ? " selected" : ""}>${step ? time(step) : "Livre"}</option>`).join("")}</select></label>
      </div><div class="nx-mix-timeline" data-mix-timeline><div class="nx-mix-timeline-grid"></div></div></section>
    </div>
    <div class="nx-mix-inspector" data-mix-inspector></div>
    <footer class="nx-mix-footer"><small data-mix-status role="status" hidden></small>
      ${numberField("reverbDecay", "Cauda do reverb (s)", draft.reverbDecay ?? MIX_DEFAULT_REVERB_DECAY, { min: .1, max: MIX_MAX_REVERB_DECAY })}
      ${button("mix-save", draft.padId ? "Salvar mix" : "Salvar como pad", "check", { cls: "nx-primary" })}</footer>
  </div></div>`;
}

export function updateMixDraft(draft, field) {
  const key = field.dataset.mixField;
  if (["name", "trackSearch"].includes(key)) draft[key] = field.value;
  if (key === "snap") draft.snap = Number(field.value);
  if (key === "reverbDecay") draft.reverbDecay = Number(field.value) || MIX_DEFAULT_REVERB_DECAY;
  const clip = draft.clips.find(item => item.id === field.closest("[data-mix-clip]")?.dataset.mixClip);
  if (!clip) return;
  if (timings.has(key)) clip[key] = bounded(field.value, 0, Number(field.max));
  if (key === "volume" || key === "reverb") {
    clip[key] = Number(field.value) / 100;
    field.parentElement.querySelector("output").value = `${field.value}%`;
  }
}

function filterLibrary(root, query, catalog) {
  const library = root.querySelector(".nx-mix-library-list");
  const items = library.querySelector("[data-mix-library-tracks]");
  if (catalog && items.dataset.count !== String(catalog.length)) {
    items.innerHTML = libraryMarkup(catalog);
    items.dataset.count = catalog.length;
    delete library.dataset.search;
  }
  const search = query?.trim().toLocaleLowerCase() || "";
  if (library.dataset.search === search) return;
  library.dataset.search = search;
  let visible = false;
  for (const group of library.querySelectorAll("[data-mix-library-group]")) {
    let match = false;
    for (const item of group.querySelectorAll("[data-mix-library-path]")) {
      item.hidden = !`${group.dataset.mixLibraryGroup} ${item.dataset.mixLibraryName}`.toLocaleLowerCase().includes(search);
      match ||= !item.hidden;
    }
    group.hidden = !match;
    visible ||= match;
  }
  library.querySelector("[data-mix-empty-library]").hidden = visible;
}

export function syncMixPlayhead(container, position) {
  const grid = container.querySelector(".nx-mix-timeline-grid");
  const range = Number(grid?.dataset.range);
  if (range > 0) grid.style.setProperty("--nx-mix-playhead", `${bounded(position / range, 0, 1) * 100}%`);
  const clock = container.querySelector("[data-mix-time]");
  const label = time(position);
  if (clock && clock.textContent !== label) clock.textContent = label;
}

export function syncMixEditor(container, draft) {
  const root = container.querySelector("[data-mix-editor]");
  if (!root) return;
  const timeline = root.querySelector("[data-mix-timeline]");
  const grid = timeline.firstElementChild;
  const metrics = gridMetrics(draft);
  const { range, step, pixels } = metrics;
  const state = JSON.stringify([metrics, draft.waveVersion, ...draft.clips.map(clip => [clip.id, clip.lane, clip.start, clip.trimStart, clip.trimEnd])]);
  if (grid.dataset.state !== state && !timeline.dataset.mixDragging) {
    const focused = grid.ownerDocument.activeElement;
    const focusedClip = focused?.dataset.mixBlock;
    const focusedRuler = focused?.matches("[data-mix-ruler]") && grid.contains(focused);
    grid.dataset.state = state;
    grid.dataset.range = range;
    grid.style.setProperty("--nx-mix-pixels", `${pixels}px`);
    grid.style.setProperty("--nx-mix-steps", range / step);
    grid.innerHTML = gridMarkup(draft, metrics);
    if (focusedClip) [...grid.querySelectorAll("[data-mix-block]")].find(block => block.dataset.mixBlock === focusedClip)?.focus({ preventScroll: true });
    if (focusedRuler) grid.querySelector("[data-mix-ruler]").focus({ preventScroll: true });
  }
  for (const block of grid.querySelectorAll("[data-mix-block]")) block.setAttribute("aria-selected", String(block.dataset.mixBlock === draft.selected));
  syncMixPlayhead(root, draft.playhead ?? draft.cursor);
  filterLibrary(root, draft.trackSearch, draft.catalog);

  const clip = draft.clips.find(item => item.id === draft.selected);
  const inspector = root.querySelector("[data-mix-inspector]");
  const inspectorState = `${clip?.id ?? ""}:${draft.clips.indexOf(clip) > 0}`;
  if (inspector.dataset.selection !== inspectorState) {
    inspector.innerHTML = inspectorMarkup(draft, clip);
    inspector.dataset.selection = inspectorState;
  }
  if (clip) for (const field of inspector.querySelectorAll('[data-mix-field][type="number"]')) {
    if (field !== field.ownerDocument.activeElement) {
      const key = field.dataset.mixField;
      field.value = key === "trimEnd" && !clip[key] ? "" : precise(clip[key] ?? 0);
    }
  }
  const action = key => root.querySelector(`[data-nx-action="${key}"]`);
  for (const item of root.querySelectorAll("[data-mix-lock]")) item.disabled = Boolean(draft.busy);
  for (const item of root.querySelectorAll("[data-mix-library-path], [data-nx-action=mix-duplicate], [data-nx-action=browse-audio-file]")) item.disabled ||= draft.clips.length >= MIX_MAX_CLIPS;
  action("mix-preview").disabled ||= !draft.clips.length;
  action("mix-preview").hidden = Boolean(draft.previewing);
  action("mix-stop").hidden = !draft.previewing;
  action("mix-save").disabled ||= !draft.clips.length;
  action("mix-zoom-in").disabled = draft.zoom >= zoomLevels.length - 1;
  action("mix-zoom-out").disabled = draft.zoom === 0;
  const status = root.querySelector("[data-mix-status]");
  if (status.textContent !== (draft.status || "")) status.textContent = draft.status || "";
  status.hidden = !draft.status;
  status.classList.toggle("nx-mix-error", Boolean(draft.error));
}

export function zoomMix(draft, direction) {
  draft.zoom = bounded(draft.zoom + direction, 0, zoomLevels.length - 1);
}

function snapped(draft, position) {
  const step = draft.snap;
  return precise(bounded(step ? Math.round(position / step) * step : position, 0, MIX_MAX_DURATION));
}

export function bindMixTimeline(container, draft, { onEdit, onSelect, onSeek, onAdd }) {
  const root = container.querySelector("[data-mix-editor]");
  const timeline = root.querySelector("[data-mix-timeline]");
  const grid = timeline.firstElementChild;
  const range = () => Number(grid.dataset.range);
  const focus = id => [...grid.querySelectorAll("[data-mix-block]")].find(block => block.dataset.mixBlock === id)?.focus({ preventScroll: true });
  const positionAt = (element, x) => {
    const bounds = element.getBoundingClientRect();
    return (x - bounds.left) * range() / bounds.width;
  };
  let drag;
  let target;
  function markTarget(lane) {
    if (target === lane) return;
    target?.classList.remove("is-drop-target");
    target = lane;
    target?.classList.add("is-drop-target");
  }

  root.querySelector(".nx-mix-library").addEventListener("dragstart", event => {
    const item = event.target.closest("[data-mix-library-path]");
    if (!item || item.disabled) return event.preventDefault();
    event.dataTransfer.setData(sourceType, item.dataset.mixLibraryPath);
    event.dataTransfer.effectAllowed = "copy";
  });
  root.querySelector(".nx-mix-library").addEventListener("click", event => {
    const item = event.target.closest("[data-mix-library-path]");
    if (item && !item.disabled) onAdd(item.dataset.mixLibraryPath, draft.cursor, nextMixLane(draft));
  });
  timeline.addEventListener("dragover", event => {
    const lane = event.target.closest("[data-mix-lane]");
    if (!lane || draft.busy || draft.clips.length >= MIX_MAX_CLIPS || !event.dataTransfer.types.includes(sourceType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    markTarget(lane);
  });
  timeline.addEventListener("dragleave", event => { if (!timeline.contains(event.relatedTarget)) markTarget(null); });
  timeline.addEventListener("drop", event => {
    const lane = event.target.closest("[data-mix-lane]");
    const path = event.dataTransfer.getData(sourceType);
    markTarget(null);
    if (!lane || !path || draft.busy) return;
    event.preventDefault();
    onAdd(path, snapped(draft, positionAt(lane, event.clientX)), Number(lane.dataset.mixLane));
  });
  root.addEventListener("dragend", () => markTarget(null));

  timeline.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag || draft.busy) return;
    const block = event.target.closest("[data-mix-block]");
    const clip = draft.clips.find(item => item.id === block?.dataset.mixBlock);
    if (!clip) return;
    event.preventDefault();
    timeline.setPointerCapture(event.pointerId);
    timeline.dataset.mixDragging = "true";
    onSelect(clip.id);
    focus(clip.id);
    drag = { block, clip, id: event.pointerId, x: event.clientX, scroll: timeline.scrollLeft,
      edge: event.target.closest("[data-mix-trim]")?.dataset.mixTrim, width: block.parentElement.clientWidth, range: range() };
  });
  timeline.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId || !drag.width) return;
    const { clip, edge, block } = drag;
    const delta = (event.clientX - drag.x + timeline.scrollLeft - drag.scroll) * drag.range / drag.width;
    const duration = sourceDuration(draft, clip);
    const end = clipEnd(clip, duration);
    let start = clip.start, trimStart = clip.trimStart, trimEnd = clip.trimEnd, lane = clip.lane;
    if (edge === "left") {
      const shift = bounded(snapped(draft, start + delta) - start, Math.max(-start, -trimStart), end - trimStart - .01);
      start = precise(start + shift);
      trimStart = precise(trimStart + shift);
    } else if (edge === "right") {
      trimEnd = precise(bounded(snapped(draft, start + end - trimStart + delta) - start + trimStart, trimStart + .01, duration));
    } else {
      const destination = root.ownerDocument.elementFromPoint(event.clientX, event.clientY)?.closest("[data-mix-lane]");
      if (destination && timeline.contains(destination)) lane = Number(destination.dataset.mixLane);
      markTarget(destination && timeline.contains(destination) ? destination : null);
      start = snapped(draft, start + delta);
    }
    if (!drag.moved && Math.abs(event.clientX - drag.x) < 3 && lane === clip.lane) return;
    drag.moved = true;
    drag.updated = { start, trimStart, trimEnd, lane };
    block.style.setProperty("--nx-mix-start", `${100 * start / drag.range}%`);
    block.style.setProperty("--nx-mix-width", `${100 * clipLength({ ...clip, trimStart, trimEnd }, duration) / drag.range}%`);
    block.classList.toggle("is-ghost", lane !== clip.lane);
  });
  const finish = (event, cancel = false) => {
    if (drag?.id !== event.pointerId) return;
    const { clip, block, updated } = drag;
    const changed = !cancel && updated && Object.keys(updated).some(key => clip[key] !== updated[key]);
    drag = null;
    delete timeline.dataset.mixDragging;
    markTarget(null);
    if (changed) { Object.assign(clip, updated); onEdit(); }
    else {
      block.style.setProperty("--nx-mix-start", `${100 * clip.start / range()}%`);
      block.style.setProperty("--nx-mix-width", `${100 * clipLength(clip, sourceDuration(draft, clip)) / range()}%`);
      block.classList.remove("is-ghost");
      onSelect(clip.id);
    }
    focus(clip.id);
  };
  timeline.addEventListener("pointerup", event => finish(event));
  timeline.addEventListener("pointercancel", event => finish(event, true));
  timeline.addEventListener("lostpointercapture", event => finish(event, true));
  timeline.addEventListener("click", event => {
    if (event.target === timeline || event.target === grid) return;
    const block = event.target.closest("[data-mix-block]");
    if (block) return onSelect(block.dataset.mixBlock);
    const lane = event.target.closest("[data-mix-ruler], [data-mix-lane]");
    if (lane && !draft.busy) onSeek(precise(bounded(positionAt(lane, event.clientX), 0, MIX_MAX_DURATION)));
  });
  timeline.addEventListener("keydown", event => {
    if (draft.busy || drag) return;
    const block = event.target.closest("[data-mix-block]");
    const clip = draft.clips.find(item => item.id === block?.dataset.mixBlock);
    const step = event.shiftKey ? .25 : draft.snap || .01;
    const key = event.key;
    if (!clip && event.target.matches("[data-mix-ruler]") && ["ArrowLeft", "ArrowRight", "Home"].includes(key)) {
      event.preventDefault();
      onSeek(key === "Home" ? 0 : precise(bounded(draft.cursor + (key === "ArrowLeft" ? -step : step), 0, MIX_MAX_DURATION)));
      grid.querySelector("[data-mix-ruler]")?.focus({ preventScroll: true });
      return;
    }
    if (!clip || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " "].includes(key)) return;
    event.preventDefault();
    onSelect(clip.id);
    const previous = [clip.start, clip.lane];
    if (key === "ArrowUp" || key === "ArrowDown") clip.lane = bounded(clip.lane + (key === "ArrowUp" ? -1 : 1), 0, MIX_MAX_CLIPS - 1);
    else if (key === "Home") clip.start = 0;
    else if (key === "End") clip.start = snapped(draft, range() - clipLength(clip, sourceDuration(draft, clip)));
    else if (key === "ArrowLeft" || key === "ArrowRight") clip.start = precise(bounded(clip.start + (key === "ArrowLeft" ? -step : step), 0, MIX_MAX_DURATION));
    if (clip.start !== previous[0] || clip.lane !== previous[1]) onEdit();
    focus(clip.id);
  });
}

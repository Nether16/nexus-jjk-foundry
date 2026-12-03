import { getAmbienceEffects, getTrackCatalog, importSoundscapes } from "./controller.mjs";
import { fxFields, readFx, wireFxEditor } from "./fx-editor.mjs";
import { MODULE_ID, MODULE_TITLE } from "./config.mjs";
import { addLayoutGroup, changeLayoutColumns, createPadLayout, findOpenPadSlot, layoutRowCount, MAX_COLUMNS, normalizeGroupColor } from "./pad-layout.mjs";
import { bindLayoutGestures } from "./pad-layout-gestures.mjs";
import { MAX_AUDIO_VOLUME } from "./audio.mjs";
import { AUDIO_FILE_ACCEPT, BOARD_FILE_EXTENSION, DIRECT_AUDIO_GROUP, exportBoard, importBoard, storeMixAudio, storePadAudio, trackFromAudioPath } from "./board-transfer.mjs";
import { MIX_DEFAULT_REVERB_DECAY, MIX_MAX_CLIPS, MIX_MAX_REVERB_DECAY, readMixSources, renderMix } from "./mix-audio.mjs";
import { bindMixTimeline, makeMixClip, nextMixLane, renderMixEditor, restoreMixClip, syncMixEditor, syncMixPlayhead, updateMixDraft, zoomMix } from "./mix-editor.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const text = escape;
const id = () => foundry.utils.randomID();
const selected = condition => condition ? " selected" : "";
const checked = condition => condition ? " checked" : "";
const pct = value => Math.round(100 * Number(value ?? .5));
const find = (items, key) => items.find(item => item.id === key);
const opt = (value, label, current) => `<option value="${text(value)}"${selected(current === value)}>${text(label)}</option>`;
const groupNameKey = name => name?.trim().toLocaleLowerCase();
const PAD_HOTKEY_MODES = {
  default: "Padrão do pad", toggle: "Tocar / parar", restart: "Reiniciar a cada toque", "double-pause": "Reiniciar / dois toques pausam"
};
const HOTKEY_MODIFIERS = { Ctrl: "ctrlKey", Alt: "altKey", Shift: "shiftKey", Meta: "metaKey" };
const MODIFIER_CODE = /^(Alt|Control|Shift|Meta)(Left|Right)$/;
const KEYPAD_NAVIGATION = new Map([
  ["Insert", "Numpad0"], ["End", "Numpad1"], ["ArrowDown", "Numpad2"], ["PageDown", "Numpad3"],
  ["ArrowLeft", "Numpad4"], ["Clear", "Numpad5"], ["ArrowRight", "Numpad6"], ["Home", "Numpad7"],
  ["ArrowUp", "Numpad8"], ["PageUp", "Numpad9"], ["Delete", "NumpadDecimal"]
]);
const numberKeys = Array.from({ length: 10 }, (_, digit) => digit);
const HOTKEY_CODES = {
  Letras: [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(letter => `Key${letter}`),
  Números: numberKeys.map(digit => `Digit${digit}`),
  "Teclado numérico": [
    ...numberKeys.map(digit => `Numpad${digit}`),
    "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter"
  ],
  Função: Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
  Outras: ["Space", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert"]
};
const HOTKEY_LABELS = new Map([
  ["NumpadAdd", "Num +"], ["NumpadSubtract", "Num −"], ["NumpadMultiply", "Num ×"],
  ["NumpadDivide", "Num ÷"], ["NumpadDecimal", "Num decimal"], ["NumpadEnter", "Num Enter"],
  ["Space", "Espaço"], ["ArrowUp", "↑"], ["ArrowDown", "↓"], ["ArrowLeft", "←"], ["ArrowRight", "→"]
]);
const DOUBLE_TAP_MS = 270;
const padHotkeyMode = value => Object.hasOwn(PAD_HOTKEY_MODES, value) ? value : "default";
const savedTrack = ({ name, path, directAudio }) => ({ name, path, ...(directAudio ? { directAudio: true } : {}) });
const MAX_VOLUME_PERCENT = MAX_AUDIO_VOLUME * 100;

function readVolume(value) {
  const volume = Number(value) / 100;
  if (!Number.isFinite(volume) || volume < 0 || volume > MAX_AUDIO_VOLUME) throw new Error(`Escolha um volume entre 0% e ${MAX_VOLUME_PERCENT}%.`);
  return volume;
}

function moodCopyName(name, moods) {
  const used = new Set(moods.map(mood => groupNameKey(mood.name)));
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? " (cópia)" : ` (cópia ${number})`;
    const base = name.slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
    const candidate = base + suffix;
    if (!used.has(groupNameKey(candidate))) return candidate;
  }
}

function icon(name) { return `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`; }

function button(action, label, { glyph, key, cls = "", title, active } = {}) {
  return `<button type="button" class="${text(cls)}" data-nx-action="${action}"${key ? ` data-id="${text(key)}"` : ""}${title ? ` title="${text(title)}" aria-label="${text(title)}"` : ""}${active === undefined ? "" : ` aria-pressed="${active}"`}>${glyph ? icon(glyph) : ""}${label ? `<span>${text(label)}</span>` : ""}</button>`;
}

const isAmbienceEditor = type => type === "mood" || type === "mood-group";
const ambienceFxPrefix = index => index === 0 ? "held" : `held-${index}`;

function ambienceEffectRow(prefix, effect) {
  return `<div class="nx-ambience-effect" data-ambience-effect="${text(effect?.id)}">
    ${fxFields(prefix, "Efeito visual", effect)}
    ${button("remove-ambience-fx", "", { key: prefix, glyph: "trash", cls: "nx-icon", title: "Remover efeito visual" })}
    </div>`;
}

function ambienceEffectFields(item) {
  const effects = getAmbienceEffects(item);
  const rows = effects.length ? effects : [null];
  return `<section class="nx-ambience-effects" aria-label="Efeitos visuais ao ativar">
    <div class="nx-ambience-effects-head"><h3>Efeitos visuais ao ativar</h3>
      ${button("add-ambience-fx", "Adicionar efeito", { glyph: "plus", cls: "nx-small" })}</div>
    <div data-ambience-effects data-next-effect="${rows.length}">${rows.map((effect, index) => ambienceEffectRow(ambienceFxPrefix(index), effect)).join("")}</div>
    </section>`;
}

function readAmbienceEffects(form) {
  const effects = [];
  for (const row of form.querySelectorAll("[data-ambience-effect]")) {
    const effect = readFx(row, row.querySelector("[data-vfx]").dataset.vfx);
    if (effect) effects.push({ ...effect, id: row.dataset.ambienceEffect || id() });
  }
  return effects;
}

function keyName(value) {
  return (value ?? "").split("+").map(key => HOTKEY_LABELS.get(key)
    ?? key.replace(/^Key(?=[A-Z]$)|^Digit(?=\d$)/, "").replace(/^Numpad/, "Num ")).join(" + ");
}

function getHotkeyModifiers(event, keypadShift = false) {
  return Object.keys(HOTKEY_MODIFIERS).filter(name => event[HOTKEY_MODIFIERS[name]] || (name === "Shift" && keypadShift));
}

function getKey(event) {
  const navigationCode = KEYPAD_NAVIGATION.get(event.key);
  const code = event.location === 3 && !event.code.startsWith("Numpad") ? navigationCode ?? event.code : event.code;
  if (!code || code === "Unidentified" || MODIFIER_CODE.test(code)) return "";
  // Windows can report a keypad navigation key with Shift released while Num Lock is on.
  const keypadShift = code === navigationCode && event.getModifierState("NumLock");
  return [...getHotkeyModifiers(event, keypadShift), code].join("+");
}

function hotkeyPicker(hotkey) {
  const keys = (hotkey ?? "").split("+");
  const code = keys.pop();
  const custom = code && !Object.values(HOTKEY_CODES).some(codes => codes.includes(code)) ? opt(code, keyName(code), code) : "";
  const groups = Object.entries(HOTKEY_CODES).map(([name, codes]) =>
    `<optgroup label="${name}">${codes.map(key => opt(key, keyName(key), code)).join("")}</optgroup>`).join("");
  const modifiers = Object.keys(HOTKEY_MODIFIERS).map(name =>
    `<label class="nx-check"><input type="checkbox" data-hotkey-modifier="${name}"${checked(keys.includes(name))}> ${name}</label>`).join("");
  return `<details class="nx-hotkey-picker" data-hotkey-picker><summary>Escolher teclas do atalho</summary>
    <div class="nx-hotkey-options"><label>Tecla<select data-hotkey-code>${opt("", "Sem atalho", code)}${custom}${groups}</select></label>
    <div class="nx-hotkey-modifiers" role="group" aria-label="Modificadores do atalho">${modifiers}</div></div></details>`;
}

function previewHotkey(input, modifiers = []) {
  const holdingModifiers = modifiers.length > 0;
  input.toggleAttribute("data-hotkey-preview", holdingModifiers);
  input.value = keyName(holdingModifiers ? modifiers.join("+") : input.dataset.value);
}

function showHotkey(input, value) {
  input.dataset.value = value;
  previewHotkey(input);
}

function clearHotkeyPreviewOnBlur(event) {
  const input = event.target === event.currentTarget ? event.currentTarget.document.activeElement : event.target;
  if (input?.matches?.("[data-key-input][data-hotkey-preview]")) previewHotkey(input);
}

function captureHotkey(input, value) {
  const keys = value.split("+");
  const code = keys.pop();
  const picker = input.form.querySelector("[data-hotkey-code]");
  if (code && ![...picker.options].some(option => option.value === code)) {
    const option = picker.ownerDocument.createElement("option");
    option.value = code;
    option.textContent = keyName(code);
    picker.options[0].after(option);
  }
  picker.value = code;
  for (const modifier of input.form.querySelectorAll("[data-hotkey-modifier]")) {
    modifier.checked = keys.includes(modifier.dataset.hotkeyModifier);
  }
  showHotkey(input, value);
}

function trackPicker(tracks, chosen, multiple, { layer = false, visual = false, base = false } = {}) {
  const groups = new Map();
  for (const item of tracks) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  }
  const label = base ? "Faixa do som-base" : layer ? multiple ? "Faixas da camada" : "Faixa da camada" : "Faixa do pad";
  const help = base ? "Entra como uma camada em loop nos novos ambientes do grupo." : multiple ? "Ctrl ou Shift para selecionar várias faixas aleatórias." : "Selecione um áudio da biblioteca.";
  return `<div class="nx-track-picker"><label>Buscar na biblioteca<input type="search" data-track-search placeholder="Nome do áudio ou da playlist"></label>
    <label><span data-track-label>${label}</span><select name="${base ? "baseTrack" : "track"}" size="${base ? 5 : 7}"${multiple ? " multiple" : ""}${visual ? " disabled" : base ? "" : " required"} aria-describedby="nx-track-help">
      ${base ? opt("", "Sem som-base", chosen[0] ?? "") : ""}
      ${[...groups].map(([name, sounds]) => `<optgroup label="${text(name)}">${sounds.map(sound => `<option value="${text(sound.path)}"${selected(chosen.includes(sound.path))}>${text(sound.name)}</option>`).join("")}</optgroup>`).join("")}
    </select></label><small id="nx-track-help" data-track-help>${help}</small>
    ${button("browse-audio-file", "Procurar arquivo no Foundry", { glyph: "folder-open", cls: "nx-small" })}
    <small data-audio-file-status role="status" hidden></small></div>`;
}

function placement({ x, y, w = 1, h = 1, color }) {
  const outline = color ? `;--nx-group-color:${normalizeGroupColor(color)}` : "";
  return ` style="grid-column:${x + 1} / span ${w};grid-row:${y + 1} / span ${h}${outline}"`;
}

function layoutHandle(type, item, gesture) {
  const resize = gesture === "resize";
  const label = `${resize ? "Redimensionar" : "Mover"} ${item.name}`;
  return `<button type="button" class="${resize ? "nx-layout-grip" : "nx-layout-handle"}" data-layout-type="${type}"
    data-layout-id="${text(item.id)}" data-layout-gesture="${gesture}" aria-label="${text(label)}"
    title="${text(label)} · arraste ou use as setas">${icon(resize ? "up-right-and-down-left-from-center" : "arrows-up-down-left-right")}</button>`;
}

function padCard(pad, layout, organizing) {
  const position = layout?.pads[pad.id];
  const groupTop = position && layout.groups.some(group => position.y === group.y
    && position.x >= group.x && position.x + position.w <= group.x + group.w);
  const play = organizing ? layoutHandle("pad", pad, "move")
    : button("pad", "", { key: pad.id, glyph: "play", cls: "nx-pad-play", title: `Reproduzir ${pad.name}` });
  const edit = organizing ? layoutHandle("pad", pad, "resize")
    : button("edit-pad", "", { key: pad.id, glyph: "gear", title: `Editar ${pad.name}`, cls: "nx-icon" });
  return `<article class="nx-pad${groupTop ? " nx-pad-group-top" : ""}" data-layout-pad="${text(pad.id)}"${position ? placement(position) : ""}>
    <div class="nx-pad-top">${play}<div class="nx-pad-label"><span class="nx-pad-name" title="${text(pad.name)}">${text(pad.name)}</span></div></div>
    <div class="nx-pad-foot"><span>${pad.hotkey ? `<kbd title="Atalho · ${text(keyName(pad.hotkey))}">${text(keyName(pad.hotkey))}</kbd>` : '<small class="nx-pad-shortcut">Sem atalho</small>'}${pad.fx ? '<i class="fa-solid fa-wand-sparkles" title="Com efeito visual"></i>' : ""}</span>
    ${!organizing && pad.mix ? `<div class="nx-pad-tools">${button("edit-mix", "", { key: pad.id, glyph: "wave-square", cls: "nx-icon nx-mix-pad-icon", title: `Editar mix de ${pad.name}` })}${edit}</div>` : edit}</div></article>`;
}

function padCards(board, layout, organizing) {
  const cards = board.pads.map(pad => padCard(pad, layout, organizing)).join("");
  const groups = (layout?.groups ?? []).map(group => {
    const title = `<span class="nx-layout-group-title" title="${text(group.name)}">${text(group.name)}</span>`;
    return `<section class="nx-layout-group" aria-label="${text(group.name)}"${placement(group)}>
      ${organizing ? `<div class="nx-layout-group-tools">${layoutHandle("group", group, "move")}${title}
        ${button("edit-layout-group", "", { key: group.id, glyph: "gear", cls: "nx-icon", title: `Editar grupo ${group.name}` })}</div>
        ${layoutHandle("group", group, "resize")}` : title}</section>`;
  }).join("");
  if (organizing) {
    const cells = Array.from({ length: (layoutRowCount(layout) + 2) * layout.columns }, (_, index) =>
      `<div class="nx-layout-cell" aria-hidden="true"${placement({ x: index % layout.columns, y: Math.floor(index / layout.columns) })}></div>`).join("");
    return `${cells}${groups}${cards}<div class="nx-layout-preview" data-layout-preview aria-hidden="true" hidden></div>`;
  }
  const add = button("new-pad", "Adicionar som", { glyph: "plus", cls: "nx-empty" });
  const open = layout && findOpenPadSlot(layout);
  return `${groups}${cards}${open ? `<div class="nx-layout-add"${placement(open)}>${add}</div>` : add}`;
}

function layoutGroupForm(group) {
  return `<form class="nx-layout-group-form" data-layout-group-form>
    <label>Nome do grupo<input name="groupName" value="${text(group.name)}" maxlength="48" required></label>
    <label class="nx-layout-group-color">Contorno<input type="color" name="groupColor" value="${normalizeGroupColor(group.color)}"></label>
    <button type="submit" class="nx-small nx-primary">${group.id ? "Salvar grupo" : "Criar grupo"}</button>
    ${group.id ? button("remove-layout-group", "Remover grupo", { glyph: "trash", cls: "nx-small nx-delete" }) : ""}
    ${button("cancel-layout-group", "Voltar", { cls: "nx-small" })}
    </form>`;
}

function moodButtons(board) {
  const groups = new Map((board.moodGroups ?? []).map(group => [group.name, { group, moods: [] }]));
  for (const mood of board.moods) {
    const name = mood.group || "";
    if (!groups.has(name)) groups.set(name, { group: null, moods: [] });
    groups.get(name).moods.push(mood);
  }
  return [...groups].map(([name, { group, moods }]) => `<div class="nx-mood-set"${group ? ` data-mood-group="${text(group.id)}"` : ""}>
    ${name ? `<div class="nx-mood-group-head">
      ${group ? button("mood-group", "", { key: group.id, glyph: "play", title: `Ativar grupo ${name}`, cls: "nx-icon", active: false }) : ""}
      <span class="nx-group-name">${text(name)}</span>${group && getAmbienceEffects(group).length ? '<i class="fa-solid fa-wand-sparkles" role="img" aria-label="Efeitos visuais do grupo" title="Efeitos visuais do grupo"></i>' : ""}
      ${group ? button("inspect-group", "", { key: group.id, glyph: "sliders", title: `Ver camadas do grupo ${name}`, cls: "nx-icon", active: false }) : ""}
      ${button("edit-mood-group", "", { key: group?.id ?? name, glyph: "gear", title: `Configurar grupo ${name}`, cls: "nx-icon" })}
      ${button("new-mood", "", { key: name, glyph: "plus", title: `Novo mood em ${name}`, cls: "nx-icon" })}
    </div>` : ""}<div class="nx-moods">${moods.map(mood => `<div class="nx-mood">
    ${button("mood", mood.name, { key: mood.id, glyph: "play", active: false })}
    ${getAmbienceEffects(mood).length ? '<i class="fa-solid fa-wand-sparkles nx-mood-fx" role="img" aria-label="Efeitos visuais do mood" title="Efeitos visuais do mood"></i>' : ""}
    ${button("inspect-mood", "", { key: mood.id, glyph: "sliders", title: `Ver camadas de ${mood.name}`, cls: "nx-icon", active: false })}
    ${button("edit-mood", "", { key: mood.id, glyph: "gear", title: `Editar ${mood.name}`, cls: "nx-icon" })}</div>`).join("")}</div></div>`).join("")
    || "<p class='nx-muted'>Crie um mood ou importe do Soundscape.</p>";
}

function layerRows(layers = [], scope = "mood") {
  const action = scope === "group" ? "group-layer" : "layer";
  return layers.map(layer => {
    const noAudio = !layer.tracks?.length;
    const mode = noAudio ? "Só efeito visual" : layer.mode === "random" ? `${layer.min}–${layer.max} s` : "Loop";
    const meta = [mode, !noAudio && (layer.fx || layer.triggerFx) ? "VFX" : "", layer.enabled === false ? "Começa desligada" : ""].filter(Boolean).join(" · ");
    return `<div class="nx-layer"><button type="button" class="nx-toggle" data-nx-action="${action}" data-id="${text(layer.id)}" aria-label="${text(layer.name)}" aria-pressed="false"><span></span></button>
      <div><strong>${text(layer.name)}</strong><small>${text(meta)}</small></div>
      ${button(`edit-${action}`, "", { key: layer.id, glyph: "gear", title: `Editar ${layer.name}`, cls: "nx-icon" })}</div>`;
  }).join("") || (scope === "group" ? "<p class='nx-muted'>As camadas adicionadas aqui ficam disponíveis em todos os moods do grupo.</p>" : "<p class='nx-muted'>Adicione áudio ou um efeito visual.</p>");
}

function pressed(control, on) {
  if (control.getAttribute("aria-pressed") !== String(on)) control.setAttribute("aria-pressed", String(on));
}

function playbackGlyph(control, playing) {
  const glyph = control.querySelector("i");
  glyph.classList.toggle("fa-play", !playing);
  glyph.classList.toggle("fa-stop", playing);
}

function fitPadNames(slots) {
  let measuring = slots.filter(slot => slot.clientWidth && slot.clientHeight).map(slot => ({ slot, name: slot.firstElementChild }));
  for (const { name } of measuring) name.classList.add("is-measuring");
  for (const size of [13, 12.5, 12, 11.5, 11]) {
    // Write all sizes before reading the wrapped text dimensions.
    for (const { name } of measuring) name.style.setProperty("--nx-pad-font-size", `${size}px`);
    const remaining = [];
    const fitted = [];
    for (const { slot, name } of measuring) {
      const lineHeight = parseFloat(name.ownerDocument.defaultView.getComputedStyle(name).lineHeight);
      const lines = Math.max(1, Math.min(2, Math.floor((slot.clientHeight + 0.5) / lineHeight)));
      const fits = name.scrollHeight <= Math.round(lines * lineHeight) && name.scrollWidth <= slot.clientWidth;
      if (fits || size === 11) fitted.push({ name, lines });
      else remaining.push({ slot, name });
    }
    for (const { name, lines } of fitted) {
      name.style.setProperty("--nx-pad-lines", lines);
      name.classList.remove("is-measuring");
    }
    measuring = remaining;
    if (!measuring.length) break;
  }
}

export function makeSoundboardApplication(controller, onError) {
  const Application = foundry.applications.api.ApplicationV2;
  return new class extends Application {
    static DEFAULT_OPTIONS = {
      id: MODULE_ID, classes: ["nexus-soundboard"],
      window: { title: MODULE_TITLE, icon: "fa-solid fa-sliders", resizable: true },
      position: { width: 1120, height: 760 }
    };

    editor = null;
    layoutDraft = null;
    savedLayouts = new WeakMap();
    eventListeners = null;
    keyWindows = new Set();
    pendingPadKeys = new Map();
    shortcutBoardId = controller.boardId;
    transferringBoard = false;
    uploadingAudio = false;

    constructor() { super(); this.handleKey = this.handleKey.bind(this); }

    refresh() {
      const dom = this.element?.querySelector(".nx-console");
      if (!dom) return;
      this.updateEntries(dom);
      this.updatePlayback(dom);
      if (this.mountedEditor !== this.editor) {
        const slot = dom.querySelector(".nx-editor-slot");
        slot.innerHTML = this.editor ? this.renderEditor() : "";
        this.mountedEditor = this.editor;
        if (this.editor?.type === "mix") {
          const draft = this.editor;
          syncMixEditor(slot, draft);
          bindMixTimeline(slot, draft, {
            onEdit: () => { this.invalidateMix(draft); this.syncMix(draft); },
            onSelect: clipId => { draft.selected = clipId; this.syncMix(draft); },
            onAdd: (path, start, lane) => this.addMixClip(draft, path, start, lane),
            onSeek: position => this.seekMix(draft, position)
          });
        }
        else if (this.editor) {
          const { item, type } = this.editor;
          const effects = isAmbienceEditor(type) ? Object.fromEntries(getAmbienceEffects(item).map((effect, index) => [ambienceFxPrefix(index), effect]))
            : type === "pad" ? { shot: item.fx } : { held: item.fx, shot: item.triggerFx };
          const form = slot.querySelector("form");
          wireFxEditor(form, effects);
          this.updateBaseSoundOption(form);
        }
      }
    }

    updateEntries(dom) {
      const { board, visibleMood, visibleGroup } = controller;
      if (this.shortcutBoardId !== board.id) {
        this.clearPadHotkeys();
        this.shortcutBoardId = board.id;
      }
      const scroller = dom.querySelector(".nx-main");
      const { scrollTop, scrollLeft } = scroller;
      const focused = dom.ownerDocument.activeElement;
      this.slotMarkup ??= new WeakMap();
      if (this.layoutDraft && this.layoutDraft.boardId !== board.id) this.clearLayoutDraft();
      const draft = this.layoutDraft;
      if (draft && draft.board !== board) {
        draft.layout = createPadLayout({ ...board, padLayout: draft.layout });
        draft.board = board;
      }
      if (board.padLayout && !this.savedLayouts.has(board)) this.savedLayouts.set(board, createPadLayout(board));
      const layout = draft?.layout ?? this.savedLayouts.get(board);
      const pads = dom.querySelector(".nx-pads");
      const gridScroll = pads.parentElement.scrollLeft;
      const columns = layout ? `repeat(${layout.columns}, minmax(104px, 1fr))` : "";
      if (pads.style.gridTemplateColumns !== columns) pads.style.gridTemplateColumns = columns;
      pads.classList.toggle("nx-pads-custom", Boolean(layout));
      pads.classList.toggle("is-organizing", Boolean(draft));
      dom.querySelector(".nx-layout-tools").hidden = !draft;
      const notice = dom.querySelector(".nx-layout-notice");
      if (notice.textContent !== (draft?.notice ?? "")) notice.textContent = draft?.notice ?? "";
      notice.hidden = !draft?.notice;
      const padsMarkup = padCards(board, layout, Boolean(draft));
      const watchPadNames = this.slotMarkup.get(pads) !== padsMarkup || this.padNameDocument !== pads.ownerDocument;

      // Compare structural markup without touching the DOM on audio state changes.
      for (const [selector, markup] of [
        ["[data-board-select]", controller.config.boards.map(item => opt(item.id, item.name)).join("")],
        [".nx-pads", padsMarkup], [".nx-mood-list", moodButtons(board)], [".nx-layers", layerRows(visibleMood?.layers)],
        [".nx-group-layers", layerRows(visibleGroup?.layers, "group")],
        [".nx-layout-group-slot", draft?.groupEditor ? layoutGroupForm(draft.groupEditor) : ""]
      ]) {
        const slot = dom.querySelector(selector);
        if (this.slotMarkup.get(slot) === markup) continue;
        slot.innerHTML = markup;
        this.slotMarkup.set(slot, markup);
      }

      const select = dom.querySelector("[data-board-select]");
      if (select.value !== board.id) select.value = board.id;
      const transferring = this.transferringBoard || this.uploadingAudio;
      select.disabled = Boolean(draft) || transferring;
      for (const control of dom.querySelectorAll('[data-nx-action="new-board"], [data-nx-action="edit-board"], [data-nx-action="import"], [data-nx-action="import-board"], [data-nx-action="export-board"], [data-nx-action="organize-layout"]')) {
        control.disabled = Boolean(draft) || transferring;
      }
      for (const control of dom.querySelectorAll('[data-nx-action="import-audio"], [data-nx-action="new-pad"], [data-nx-action="new-mix"], [data-nx-action="edit-pad"], [data-nx-action="edit-mix"]')) {
        control.disabled = this.uploadingAudio || (control.dataset.nxAction === "import-audio" && this.transferringBoard);
      }
      for (const control of dom.querySelectorAll('[data-layout-mode], [data-layout-normal]')) {
        control.hidden = control.hasAttribute("data-layout-mode") ? !draft : Boolean(draft);
      }
      const columnSelect = dom.querySelector("[data-layout-columns]");
      if (layout && columnSelect.value !== String(layout.columns)) columnSelect.value = String(layout.columns);
      const editingGroup = Boolean(draft?.groupEditor);
      for (const control of dom.querySelectorAll('[data-nx-action="save-layout"], [data-nx-action="cancel-layout"], .nx-layout-tools button, [data-layout-columns], [data-layout-gesture]')) {
        control.disabled = Boolean(draft?.saving) || (editingGroup && control.matches('[data-nx-action="save-layout"]'));
      }
      const layerSection = dom.querySelector(".nx-layer-section");
      layerSection.hidden = !visibleMood;
      if (visibleMood) {
        const heading = `Camadas · ${visibleMood.name}`;
        const title = layerSection.querySelector("h3");
        if (title.textContent !== heading) title.textContent = heading;
      }
      const groupSection = dom.querySelector(".nx-group-layer-section");
      groupSection.hidden = !visibleGroup;
      if (visibleGroup) {
        const heading = `Camadas do grupo · ${visibleGroup.name}`;
        const title = groupSection.querySelector("h3");
        if (title.textContent !== heading) title.textContent = heading;
      }
      if (focused?.dataset.nxAction && !focused.isConnected) this.focusControl(focused.dataset.nxAction, focused.dataset.id);
      if (scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop;
      if (scroller.scrollLeft !== scrollLeft) scroller.scrollLeft = scrollLeft;
      if (pads.parentElement.scrollLeft !== gridScroll) pads.parentElement.scrollLeft = gridScroll;
      if (watchPadNames) this.watchPadNames(pads);
    }

    watchPadNames(pads) {
      this.padNameObserver?.disconnect();
      const document = this.padNameDocument = pads.ownerDocument;
      const slots = [...pads.querySelectorAll(".nx-pad-label")];
      if (!slots.length) return;
      fitPadNames(slots);
      const observer = new document.defaultView.ResizeObserver(entries => fitPadNames(entries.map(entry => entry.target)));
      this.padNameObserver = observer;
      for (const slot of slots) observer.observe(slot);
      if (document.fonts?.status === "loading") document.fonts.ready.then(() => {
        if (this.padNameObserver === observer) fitPadNames(slots);
      });
    }

    updatePlayback(dom) {
      const { board, activeAmbiences, visibleMood, visibleGroup } = controller;
      const local = activeAmbiences.filter(entry => entry.board.id === board.id);
      const activeMoods = new Set(local.map(entry => entry.mood?.id).filter(Boolean));
      const activeGroups = new Set(local.map(entry => entry.group?.id).filter(Boolean));
      const standaloneGroups = new Set(local.filter(entry => !entry.mood).map(entry => entry.group.id));
      const { playingPads, pausedPads } = controller.audio.getState();
      const playing = new Set(playingPads);
      const paused = new Set(pausedPads);
      for (const card of dom.querySelectorAll("[data-layout-pad]")) {
        const id = `${board.id}.${card.dataset.layoutPad}`;
        const on = playing.has(id);
        const isPaused = !on && paused.has(id);
        card.classList.toggle("is-playing", on);
        card.classList.toggle("is-paused", isPaused);
        const control = card.querySelector('[data-nx-action="pad"]');
        if (!control) continue;
        playbackGlyph(control, on);
        const label = `${on ? "Parar" : isPaused ? "Retomar" : "Reproduzir"} ${card.querySelector(".nx-pad-name").textContent}`;
        if (control.title !== label) {
          control.title = label;
          control.setAttribute("aria-label", label);
        }
      }
      for (const control of dom.querySelectorAll('[data-nx-action="mood"]')) {
        const on = activeMoods.has(control.dataset.id);
        pressed(control, on);
        playbackGlyph(control, on);
      }
      for (const control of dom.querySelectorAll('[data-nx-action="inspect-mood"]')) pressed(control, visibleMood?.id === control.dataset.id);
      for (const set of dom.querySelectorAll("[data-mood-group]")) {
        const standalone = standaloneGroups.has(set.dataset.moodGroup);
        set.classList.toggle("is-active", activeGroups.has(set.dataset.moodGroup));
        const control = set.querySelector('[data-nx-action="mood-group"]');
        pressed(control, standalone);
        playbackGlyph(control, standalone);
        const name = set.querySelector(".nx-group-name").textContent;
        const label = `${standalone ? "Parar" : "Ativar"} grupo ${name}`;
        if (control.title !== label) {
          control.title = label;
          control.setAttribute("aria-label", label);
        }
        pressed(set.querySelector('[data-nx-action="inspect-group"]'), !visibleMood && visibleGroup?.id === set.dataset.moodGroup);
      }

      const layers = new Map((visibleMood?.layers ?? []).map(layer => [layer.id, layer]));
      for (const control of dom.querySelectorAll('[data-nx-action="layer"]')) {
        const on = activeMoods.has(visibleMood?.id) && controller.enabled(layers.get(control.dataset.id));
        pressed(control, on);
      }
      const groupLayers = new Map((visibleGroup?.layers ?? []).map(layer => [layer.id, layer]));
      for (const control of dom.querySelectorAll('[data-nx-action="group-layer"]')) {
        const on = activeGroups.has(visibleGroup?.id) && controller.enabled(groupLayers.get(control.dataset.id), "group");
        pressed(control, on);
      }
      const running = activeAmbiences.length > 0;
      const status = running ? activeAmbiences.map(({ mood, group }) => (mood ?? group).name).join(" + ") : "Ambiente parado";
      const statusLabel = dom.querySelector(".nx-status-label");
      if (statusLabel.textContent !== status) {
        statusLabel.textContent = status;
        statusLabel.title = running ? status : "";
      }
      dom.querySelector(".nx-status-dot").classList.toggle("on", running);
      const stop = dom.querySelector('[data-nx-action="stop-mood"]');
      if (stop.hidden !== !running) {
        const hadFocus = stop === dom.ownerDocument.activeElement;
        stop.hidden = !running;
        if (stop.hidden && hadFocus) this.focusControl("stop-all");
      }
    }

    focusControl(action, id) {
      const target = Array.from(this.element.querySelectorAll("[data-nx-action]")).find(control =>
        control.dataset.nxAction === action && control.dataset.id === id && !control.hidden);
      target?.focus({ preventScroll: true });
      return target;
    }

    closeEditor(removed = false) {
      if (!this.editor) return;
      const { action, key, type } = this.editor;
      if (this.editor.filePicker?.rendered) void this.editor.filePicker.close().catch(onError);
      if (type === "mix") {
        this.editor.operation?.abort();
        this.editor.sourceController.abort();
        this.stopMixPreview();
      }
      this.editor = null;
      this.refresh();
      this.focusControl(removed ? `new-${type}` : action, removed ? undefined : key);
    }

    updateBaseSoundOption(form) {
      const row = form.querySelector("[data-base-sound-option]");
      if (!row) return;
      const input = form.elements.includeBaseSound;
      const group = (controller.board.moodGroups ?? []).find(entry => groupNameKey(entry.name) === groupNameKey(form.elements.group.value));
      const sound = group?.baseSound;
      const source = sound?.path ? group.id : "";
      if (row.dataset.source !== source) input.checked = Boolean(source);
      row.dataset.source = source;
      row.hidden = input.disabled = !source;
      row.querySelector("[data-base-sound-name]").textContent = sound?.name ?? "";
    }

    prepareDetachedWindow(document) {
      document.title = MODULE_TITLE;
      document.body.classList.add("nexus-soundboard-host");
      this.bindKeys(document.defaultView);
    }

    _onDetach(_from, to) {
      this.prepareDetachedWindow(to);
      this.stopMixPreview();
      this.refresh();
    }

    _onAttach() { this.stopMixPreview(); this.refresh(); }

    _onClose() {
      this.clearPadHotkeys();
      this.editor?.operation?.abort();
      this.editor?.sourceController?.abort();
      if (this.editor?.filePicker?.rendered) void this.editor.filePicker.close().catch(onError);
      this.stopMixPreview();
      this.clearLayoutDraft();
      this.eventListeners?.abort();
      this.padNameObserver?.disconnect();
      this.padNameObserver = null;
      this.padNameDocument = null;
      this.boundConsole = null;
      this.mountedEditor = null;
      for (const target of this.keyWindows) {
        if (target === globalThis.window) continue;
        if (!target.closed) {
          target.removeEventListener("keydown", this.handleKey, true);
          target.removeEventListener("blur", clearHotkeyPreviewOnBlur, true);
        }
        this.keyWindows.delete(target);
      }
      this.editor = null;
    }

    bindKeys(target) {
      if (!target || this.keyWindows.has(target)) return;
      this.keyWindows.add(target);
      target.addEventListener("keydown", this.handleKey, true);
      target.addEventListener("blur", clearHotkeyPreviewOnBlur, true);
    }

    clearPadHotkeys() {
      for (const timer of this.pendingPadKeys.values()) clearTimeout(timer);
      this.pendingPadKeys.clear();
    }

    runPadHotkey(pad) {
      const mode = padHotkeyMode(pad.hotkeyMode);
      const pending = this.pendingPadKeys.get(pad.id);
      if (pending != null) {
        clearTimeout(pending);
        this.pendingPadKeys.delete(pad.id);
        if (mode === "double-pause") return controller.pausePad(pad.id);
      }
      if (mode !== "double-pause") return controller.playPad(pad.id, { mode });

      const { boardId } = controller;
      const playing = controller.audio.getState().playingPads?.includes(`${boardId}.${pad.id}`);
      const timer = setTimeout(() => {
        this.pendingPadKeys.delete(pad.id);
        const current = controller.board.pads.find(item => item.id === pad.id);
        if (playing && controller.boardId === boardId && current?.hotkeyMode === mode && current.hotkey === pad.hotkey && current.path === pad.path) {
          Promise.resolve(controller.playPad(pad.id, { mode: "restart" })).catch(onError);
        }
      }, DOUBLE_TAP_MS);
      this.pendingPadKeys.set(pad.id, timer);
      if (!playing) return controller.playPad(pad.id, { mode: "resume" });
    }

    handleKey(event) {
      const keyInput = event.target?.closest?.("[data-key-input]");
      if (keyInput) {
        if (event.isComposing || event.key === "Tab" || event.key === "Escape") return;
        if (MODIFIER_CODE.test(event.code)) {
          event.preventDefault();
          if (!event.repeat) previewHotkey(keyInput, getHotkeyModifiers(event));
          return;
        }
        const key = getKey(event);
        if (!key) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) captureHotkey(keyInput, key === "Backspace" || key === "Delete" ? "" : key);
        return;
      }
      if (event.isComposing || event.defaultPrevented || event.target?.isContentEditable
        || event.target?.closest?.("input, select, textarea, [data-layout-gesture], [data-hotkey-picker]")) return;
      if (this.editor?.type === "mix" && event.currentTarget === this.element?.ownerDocument.defaultView) {
        if (!event.repeat && event.code === "Space" && !this.editor.busy && this.editor.clips.length && event.target?.closest?.("[data-mix-timeline]")) {
          event.preventDefault();
          event.stopImmediatePropagation();
          void this.mixAction(this.mixPreview ? "mix-stop" : "mix-preview").catch(onError);
        }
        return;
      }
      const key = getKey(event);
      const pad = key && controller.board.pads.find(item => item.hotkey === key);
      if (!pad) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) Promise.resolve(this.runPadHotkey(pad)).catch(onError);
    }

    async _renderHTML() {
      return `<div class="nx-console">
        <header class="nx-command"><div class="nx-bank">
          ${button("new-board", "Novo painel", { glyph: "plus", cls: "nx-small" })}${button("edit-board", "Editar painel", { glyph: "gear", cls: "nx-small" })}
          <select data-board-select aria-label="Escolher painel"></select></div>
          <div class="nx-transport">
            ${button("export-board", "Exportar painel", { glyph: "file-export", cls: "nx-small" })}${button("import-board", "Importar painel", { glyph: "file-import", cls: "nx-small" })}
            ${button("import", "Importar Soundscape", { cls: "nx-small" })}${button("stop-all", "Parar tudo", { glyph: "stop", cls: "nx-stop" })}
            <input type="file" data-board-file accept="${BOARD_FILE_EXTENSION}" hidden>
          </div><small class="nx-board-transfer-status" data-board-transfer-status role="status" hidden></small></header>
        <div class="nx-main">
          <section class="nx-section nx-pad-section" aria-label="Soundpad"><div class="nx-section-bar"><h2>Soundpad</h2><div class="nx-pad-actions">
            <div data-layout-normal>${button("organize-layout", "Organizar", { glyph: "table-cells", cls: "nx-small" })}${button("new-pad", "Novo pad", { glyph: "plus", cls: "nx-small" })}${button("import-audio", "Importar áudios", { glyph: "file-arrow-up", cls: "nx-small" })}${button("new-mix", "Novo mix", { glyph: "wave-square", cls: "nx-small" })}
              <input type="file" data-audio-files accept="${AUDIO_FILE_ACCEPT}" multiple hidden></div>
            <div data-layout-mode hidden>${button("cancel-layout", "Cancelar", { cls: "nx-small" })}${button("save-layout", "Salvar layout", { glyph: "check", cls: "nx-small nx-primary" })}</div>
          </div></div>
            <div class="nx-layout-tools" hidden><label>Colunas<select data-layout-columns>${Array.from({ length: MAX_COLUMNS }, (_, index) => opt(index + 1, index + 1)).join("")}</select></label>
              ${button("new-layout-group", "Novo grupo", { glyph: "plus", cls: "nx-small" })}
              <p class="nx-layout-help">Arraste pelas alças para mover ou redimensionar. Use as setas com a alça em foco.</p>
              <p class="nx-layout-notice" role="status" hidden></p><div class="nx-layout-group-slot"></div>
            </div>
            <div class="nx-pad-grid-scroll"><div class="nx-pads"></div></div></section>
          <section class="nx-section nx-mood-section" aria-label="Ambientes"><div class="nx-section-bar"><h2>Ambientes</h2><div class="nx-mood-actions">
            ${button("new-mood-group", "Novo grupo", { glyph: "folder-plus", cls: "nx-small" })}${button("new-mood", "Novo mood", { glyph: "plus", cls: "nx-small" })}</div></div>
            <div class="nx-playing"><span class="nx-status-dot"></span><span class="nx-status-label"></span>${button("stop-mood", "Parar ambientes", { glyph: "stop", cls: "nx-small" })}</div>
            <div class="nx-mood-list"></div>
            <div class="nx-group-layer-section" hidden><div class="nx-section-bar nx-layer-head"><h3></h3>${button("new-group-layer", "Nova camada", { glyph: "plus", cls: "nx-small" })}</div><div class="nx-group-layers"></div></div>
            <div class="nx-layer-section" hidden><div class="nx-section-bar nx-layer-head"><h3></h3>${button("new-layer", "Nova camada", { glyph: "plus", cls: "nx-small" })}</div><div class="nx-layers"></div></div></section>
        </div><div class="nx-editor-slot"></div></div>`;
    }

    _replaceHTML(result, content) {
      if (!content.querySelector(".nx-console")) content.innerHTML = result;
    }

    _onRender() {
      const dom = this.element.querySelector(".nx-console");
      if (this.boundConsole === dom) return this.refresh();
      this.boundConsole = dom;
      this.mountedEditor = dom.querySelector("[data-nx-editor]") ? this.editor : null;
      this.eventListeners?.abort();
      this.eventListeners = new AbortController();
      const options = { signal: this.eventListeners.signal };
      this.bindKeys(globalThis.window);
      this.bindKeys(dom.ownerDocument.defaultView);
      dom.addEventListener("keyup", event => {
        if (MODIFIER_CODE.test(event.code) && event.target.matches?.("[data-key-input][data-hotkey-preview]")) {
          previewHotkey(event.target, getHotkeyModifiers(event));
        }
      }, options);
      this.cancelLayoutGesture = bindLayoutGestures(dom.querySelector(".nx-pads"), {
        getLayout: () => this.layoutDraft?.saving ? null : this.layoutDraft?.layout ?? null,
        commit: (layout, type, id, gesture) => {
          this.updateLayoutDraft(layout);
          [...dom.querySelectorAll("[data-layout-gesture]")].find(handle =>
            handle.dataset.layoutType === type && handle.dataset.layoutId === id && handle.dataset.layoutGesture === gesture)?.focus({ preventScroll: true });
        }
      }, options);
      dom.addEventListener("click", event => {
        const target = event.target.closest("[data-nx-action]");
        if (target) void Promise.resolve(this.action(target.dataset.nxAction, target.dataset.id)).catch(onError);
      }, options);
      dom.addEventListener("submit", event => {
        if (event.target.matches("[data-layout-group-form]")) {
          event.preventDefault();
          const { groupName, groupColor } = event.target.elements;
          this.saveLayoutGroup(groupName.value, groupColor.value);
          return;
        }
        if (!event.target.matches("[data-nx-editor]")) return;
        event.preventDefault();
        const save = event.target.querySelector('[type="submit"]');
        if (save.disabled) return;
        save.disabled = true;
        void this.saveEditor(event.target).catch(onError).finally(() => { save.disabled = false; });
      }, options);
      dom.addEventListener("input", event => {
        const input = event.target;
        if (input.matches("[data-mix-field]")) this.changeMixField(input);
        if (input.matches('[name="group"]')) this.updateBaseSoundOption(input.form);
        if (!input.matches("[data-track-search]")) return;
        const query = input.value.toLocaleLowerCase();
        const picker = input.closest(".nx-track-picker");
        for (const group of picker.querySelectorAll("select optgroup")) {
          for (const option of group.children) option.hidden = !option.selected && !`${option.text} ${group.label}`.toLocaleLowerCase().includes(query);
          group.hidden = [...group.children].every(option => option.hidden);
        }
      }, options);
      dom.addEventListener("change", event => {
        const target = event.target;
        if (target.matches("[data-hotkey-code], [data-hotkey-modifier]")) {
          const form = target.form;
          const code = form.querySelector("[data-hotkey-code]").value;
          const modifiers = [...form.querySelectorAll("[data-hotkey-modifier]:checked")].map(input => input.dataset.hotkeyModifier);
          showHotkey(form.querySelector("[data-key-input]"), code ? [...modifiers, code].join("+") : "");
          return;
        }
        if (target.matches("[data-mix-field]") && target.tagName === "SELECT") this.changeMixField(target);
        if (target.matches("[data-board-file]")) {
          const file = target.files[0];
          target.value = "";
          if (file) void this.transferBoard(file).catch(onError);
          return;
        }
        if (target.matches("[data-audio-files]")) {
          const files = [...target.files];
          target.value = "";
          if (files.length) void this.importAudio(files).catch(onError);
          return;
        }
        if (target.matches('[name="group"]')) this.updateBaseSoundOption(target.form);
        if (target.matches("[data-board-select]")) controller.selectBoard(target.value);
        if (target.matches("[data-layout-columns]") && this.layoutDraft && !this.layoutDraft.saving) {
          const layout = changeLayoutColumns(this.layoutDraft.layout, Number(target.value));
          if (layout) this.updateLayoutDraft(layout);
          else this.updateLayoutDraft(this.layoutDraft.layout, "Mova ou reduza os itens à direita antes de remover colunas.");
        }
        if (target.name === "mode") {
          const random = target.value === "random";
          const visual = target.value === "visual";
          const form = target.form;
          form.querySelector("[data-random]").hidden = !random;
          form.querySelector("[data-layer-audio]").hidden = visual;
          const track = form.querySelector("select[name=track]");
          track.multiple = random;
          track.required = !visual;
          track.disabled = visual;
          form.querySelector("[data-track-label]").textContent = random ? "Faixas da camada" : "Faixa da camada";
          form.querySelector("[data-track-help]").textContent = random ? "Ctrl ou Shift para selecionar várias faixas aleatórias." : "Selecione uma faixa que toca em loop.";
        }
      }, options);
      this.refresh();
    }

    startLayout() {
      if (this.layoutDraft) return;
      const board = controller.board;
      const pads = this.element.querySelector(".nx-pads");
      const tracks = pads.ownerDocument.defaultView.getComputedStyle(pads).gridTemplateColumns;
      const columns = tracks === "none" ? 5 : Math.max(1, Math.min(MAX_COLUMNS, tracks.trim().split(/\s+/).length));
      this.layoutDraft = { boardId: board.id, board, layout: createPadLayout(board, columns), groupEditor: null, saving: false };
      this.refresh();
      this.element.querySelector("[data-layout-columns]").focus({ preventScroll: true });
    }

    clearLayoutDraft() {
      this.cancelLayoutGesture?.();
      this.layoutDraft = null;
    }

    updateLayoutDraft(layout, notice = "") {
      if (!this.layoutDraft || this.layoutDraft.saving) return;
      this.layoutDraft.layout = layout;
      this.layoutDraft.notice = notice;
      this.refresh();
    }

    async saveLayout() {
      const draft = this.layoutDraft;
      if (!draft || draft.saving || draft.groupEditor) return;
      this.cancelLayoutGesture?.();
      draft.saving = true;
      this.refresh();
      try {
        await controller.savePadLayout(draft.boardId, draft.layout);
        if (this.layoutDraft === draft) this.clearLayoutDraft();
      } catch (error) {
        draft.notice = error.message || String(error);
      } finally {
        draft.saving = false;
        this.refresh();
        this.focusControl(this.layoutDraft === draft ? "save-layout" : "organize-layout");
      }
    }

    editLayoutGroup(key) {
      const draft = this.layoutDraft;
      if (!draft || draft.saving) return;
      const group = key ? find(draft.layout.groups, key) : { name: "" };
      if (!group) return;
      draft.groupEditor = group;
      draft.notice = "";
      this.refresh();
      const field = this.element.querySelector('[name="groupName"]');
      field.form.scrollIntoView({ block: "nearest", inline: "nearest" });
      field.focus({ preventScroll: true });
    }

    saveLayoutGroup(value, color) {
      const draft = this.layoutDraft;
      if (!draft?.groupEditor || draft.saving) return;
      const name = value.trim();
      if (!name) return this.updateLayoutDraft(draft.layout, "Informe um nome para o grupo.");
      const { id: groupId } = draft.groupEditor;
      const key = groupId ?? id();
      const changes = { name, color: normalizeGroupColor(color) };
      const layout = groupId ? { ...draft.layout, groups: draft.layout.groups.map(group => group.id === groupId ? { ...group, ...changes } : group) }
        : addLayoutGroup(draft.layout, { id: key, ...changes });
      if (!layout) return this.updateLayoutDraft(draft.layout, "Libere espaço na grade para criar outro grupo.");
      draft.groupEditor = null;
      this.updateLayoutDraft(layout);
      this.focusControl("edit-layout-group", key)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    closeLayoutGroup(remove = false) {
      const draft = this.layoutDraft;
      if (!draft?.groupEditor || draft.saving) return;
      const { id: groupId } = draft.groupEditor;
      const layout = remove ? { ...draft.layout, groups: draft.layout.groups.filter(group => group.id !== groupId) } : draft.layout;
      draft.groupEditor = null;
      this.updateLayoutDraft(layout);
      if (groupId && !remove) this.focusControl("edit-layout-group", groupId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      else this.focusControl("new-layout-group");
    }

    renderEditor() {
      const { type, item, fresh, scope, groupNames, duplicateOf } = this.editor;
      if (type === "mix") return renderMixEditor(this.editor, this.editor.catalog);
      const kind = { board: "painel", pad: "pad", mood: "mood", layer: "camada", "group-layer": "camada do grupo", "mood-group": "grupo de ambientes" }[type];
      const title = duplicateOf ? "Duplicar ambiente" : `${fresh ? "Criar" : "Editar"} ${kind}`;
      const isLayer = type === "layer" || type === "group-layer";
      const flag = (name, label, on) => `<label class="nx-check"><input type="checkbox" name="${name}"${checked(on)}> ${label}</label>`;
      const volume = `<label>Volume (%)<input type="number" name="volume" min="0" max="${MAX_VOLUME_PERCENT}" value="${pct(item.volume)}" required></label>`;
      const paths = item.tracks?.map(track => track.path) ?? (item.path ? [item.path] : []);
      const picker = (mode = "") => trackPicker(this.editor.catalog, paths, mode === "random", { layer: isLayer, visual: mode === "visual" });
      let extra = "";
      if (type === "mood") extra = `<label>Grupo (opcional)<input name="group" list="nx-mood-group-names" value="${text(item.group)}" maxlength="48">
        <datalist id="nx-mood-group-names">${groupNames.map(name => opt(name, name)).join("")}</datalist></label>
        ${fresh && !duplicateOf ? `<div class="nx-base-sound-option" data-base-sound-option hidden>${flag("includeBaseSound", "Adicionar som-base ao ambiente", false)}
          <small data-base-sound-name></small></div>` : ""}`;
      if (type === "mood-group") extra += `<fieldset class="nx-vfx nx-base-sound"><legend>Som-base dos novos ambientes</legend>
        ${trackPicker(this.editor.catalog, item.baseSound?.path ? [item.baseSound.path] : [], false, { base: true })}
        <label>Volume do som-base (%)<input type="number" name="baseVolume" min="0" max="${MAX_VOLUME_PERCENT}" value="${pct(item.baseSound?.volume ?? .35)}" required></label></fieldset>`;
      if (isAmbienceEditor(type)) {
        const mode = item.activationMode === "stack" ? "stack" : "replace";
        extra = `<label>Ao ativar<select name="activationMode">${opt("replace", "Substituir ambientes ativos", mode)}${opt("stack", "Tocar junto com os outros", mode)}</select></label>${extra}`;
        extra += ambienceEffectFields(item);
      }
      if (type === "pad") extra = `<div class="nx-edit-grid nx-pad-config-row">${volume}<div class="nx-hotkey-field"><label>Atalho<input data-key-input data-value="${text(item.hotkey)}" value="${text(keyName(item.hotkey))}" readonly placeholder="Pressione as teclas" aria-describedby="nx-pad-key-help"></label><small id="nx-pad-key-help">Clique no campo e aperte as teclas juntas. Backspace limpa.</small></div></div>
        ${hotkeyPicker(item.hotkey)}
        <label>Modo do atalho<select name="hotkeyMode">${Object.entries(PAD_HOTKEY_MODES).map(([value, label]) => opt(value, label, padHotkeyMode(item.hotkeyMode))).join("")}</select></label>
        ${flag("repeat", "Repetir até clicar de novo", item.repeat)}${item.mix ? `<small>Mix de ${item.mix.clips.length} faixas</small>` : picker()}${fxFields("shot", "VFX ao disparar", item.fx, { shot: true })}`;
      if (isLayer) {
        const mode = !paths.length && item.fx ? "visual" : item.mode;
        extra = `<label>Reprodução<select name="mode">${opt("loop", "Loop contínuo", mode)}${opt("random", "Sons aleatórios", mode)}${opt("visual", "Só efeito visual", mode)}</select></label>
          ${flag("enabled", scope === "group" ? "Ligar automaticamente ao ativar o grupo" : "Ligar automaticamente ao ativar este mood", item.enabled !== false)}
          <div data-layer-audio${mode === "visual" ? " hidden" : ""}>${volume}${picker(mode)}</div>${fxFields("held", "VFX enquanto a camada estiver ligada", item.fx)}
          <div data-random${mode === "random" ? "" : " hidden"}><div class="nx-edit-grid"><label>Mínimo (s)<input name="min" type="number" min="1" max="3600" value="${text(item.min ?? 20)}"></label><label>Máximo (s)<input name="max" type="number" min="1" max="3600" value="${text(item.max ?? 65)}"></label></div>
          ${fxFields("shot", "VFX a cada som aleatório", item.triggerFx, { shot: true })}</div>`;
      }
      const deletingBoard = !fresh && type === "board";
      const confirmationKind = deletingBoard ? "board" : !fresh && type === "mood-group" ? "mood-group" : "";
      const remove = confirmationKind
        ? button(`ask-delete-${confirmationKind}`, deletingBoard ? "Excluir painel" : "Excluir grupo", { glyph: "trash", cls: "nx-delete" })
        : !fresh ? button("remove", "Remover", { glyph: "trash", cls: "nx-delete" }) : "";
      const duplicate = !fresh && type === "mood" ? button("duplicate-mood", "Duplicar ambiente", { glyph: "copy", cls: "nx-small" }) : "";
      const confirmation = confirmationKind ? `<footer data-${confirmationKind}-delete class="nx-board-delete" hidden>
        <p>${deletingBoard ? "Excluir este painel e todos os seus pads e moods?" : "Excluir as camadas compartilhadas, o som-base e os efeitos deste grupo? Os moods ficarão disponíveis individualmente."}</p>
        ${button(`cancel-delete-${confirmationKind}`, "Voltar", { cls: "nx-small" })}${button(`delete-${confirmationKind}`, "Confirmar exclusão", { cls: "nx-stop" })}
        </footer>` : "";
      return `<div class="nx-edit-backdrop"><form data-nx-editor class="nx-editor" aria-label="${title}">
        <header><h2>${title}</h2>${button("cancel", "", { glyph: "xmark", title: "Fechar edição", cls: "nx-icon" })}</header>
        <div class="nx-editor-body"><label class="nx-editor-name">Nome<input name="name" value="${text(item.name)}" maxlength="${type === "mood-group" ? 48 : 80}" required></label>${extra}</div>
        <footer data-editor-actions>${remove}${duplicate}
          ${button("cancel", "Cancelar", { cls: "nx-small" })}<button type="submit" class="nx-primary">${duplicateOf ? "Salvar cópia" : "Salvar"}</button></footer>${confirmation}</form></div>`;
    }

    showDelete(kind, show) {
      const confirmation = this.element.querySelector(`[data-${kind}-delete]`);
      if (!confirmation) return;
      const footer = this.element.querySelector("[data-editor-actions]");
      const save = footer.querySelector('[type="submit"]');
      if (show && save.disabled) return;
      footer.hidden = show;
      save.disabled = show;
      confirmation.hidden = !show;
      this.focusControl(`${show ? "cancel" : "ask"}-delete-${kind}`);
    }

    openMix(action, key) {
      if (this.layoutDraft || this.transferringBoard || this.editor) return;
      const board = controller.board;
      const pad = key ? find(board.pads, key) : null;
      if (key && !pad?.mix) return;
      const catalog = new Map(getTrackCatalog().map(track => [track.path, track]));
      const clips = (pad?.mix.clips ?? []).map(restoreMixClip);
      for (const track of [...board.pads, ...clips]) {
        if (track.path && !catalog.has(track.path)) catalog.set(track.path, { path: track.path, name: track.name, group: "Faixas deste painel" });
      }
      this.editor = {
        type: "mix", action, key, boardId: board.id, padId: pad?.id, newPadId: pad ? null : id(),
        name: pad?.name ?? "", clips,
        reverbDecay: Math.max(.1, Math.min(Number(pad?.mix.reverbDecay) || MIX_DEFAULT_REVERB_DECAY, MIX_MAX_REVERB_DECAY)),
        durations: Object.fromEntries(clips.filter(clip => clip.sourceDuration > 0).map(clip => [clip.path, clip.sourceDuration])),
        sources: Object.create(null), sourceController: new AbortController(), sourceQueue: Promise.resolve(), requested: new Set(), waveVersion: 0,
        cursor: 0, zoom: 2, snap: .05, selected: clips[0]?.id, catalog: [...catalog.values()]
      };
      this.refresh();
      this.loadMixSources(this.editor, clips);
      this.element.querySelector("[data-mix-editor] [name=name]")?.focus({ preventScroll: true });
    }

    syncMix(draft = this.editor) {
      if (draft?.type === "mix" && this.editor === draft && this.element) syncMixEditor(this.element, draft);
    }

    addMixClip(draft, path, position, lane) {
      if (this.editor !== draft || draft.busy || draft.clips.length >= MIX_MAX_CLIPS) return;
      const track = draft.catalog.find(item => item.path === path);
      if (!track) return;
      this.invalidateMix(draft);
      const clip = makeMixClip(track.path, track.name, position, lane);
      if (track.directAudio) clip.directAudio = true;
      draft.clips.push(clip);
      draft.selected = clip.id;
      this.syncMix(draft);
      this.loadMixSources(draft, [clip]);
    }

    loadMixSources(draft, clips) {
      const { signal } = draft.sourceController;
      for (const clip of clips) {
        if (draft.requested.has(clip.path)) continue;
        draft.requested.add(clip.path);
        draft.sourceQueue = draft.sourceQueue.then(async () => {
          if (signal.aborted || draft.sources[clip.path]) return;
          try {
            const sources = await readMixSources([clip], { route: path => foundry.utils.getRoute(path), signal });
            this.setMixSources(draft, sources);
            this.syncMix(draft);
          } catch { /* Preview reports unavailable sources when needed. */ }
        });
      }
    }

    setMixSources(draft, sources) {
      for (const [path, source] of Object.entries(sources)) {
        draft.sources[path] = source;
        draft.durations[path] = source.duration;
      }
      draft.waveVersion++;
    }

    seekMix(draft, position) {
      const preview = this.mixPreview;
      if (preview?.draft === draft) {
        position = Math.min(position, Math.max(0, preview.duration - .001));
        preview.audio.currentTime = position;
        draft.playhead = position;
      }
      draft.cursor = position;
      this.syncMix(draft);
    }

    changeMixField(field) {
      const draft = this.editor;
      if (draft?.type !== "mix" || draft.busy) return;
      updateMixDraft(draft, field);
      if (field.closest("[data-mix-clip]") || field.dataset.mixField === "reverbDecay") this.invalidateMix(draft);
      this.syncMix(draft);
    }

    invalidateMix(draft) {
      this.stopMixPreview();
      draft.result = null;
      draft.upload = null;
      draft.status = "";
      draft.error = false;
    }

    stopMixPreview() {
      const preview = this.mixPreview;
      if (!preview) return;
      this.mixPreview = null;
      const { audio, url, draft, owner, frame } = preview;
      if (frame != null && !owner.closed) owner.cancelAnimationFrame(frame);
      audio.pause();
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      draft.previewing = false;
      draft.playhead = null;
      this.syncMix(draft);
    }

    async previewMix(draft, result) {
      if (draft.cursor >= result.duration) throw new Error("Coloque o cursor antes do fim do mix para ouvir a prévia.");
      const owner = this.element.ownerDocument.defaultView;
      const url = URL.createObjectURL(result.blob);
      const audio = new owner.Audio(url);
      const preview = this.mixPreview = { audio, url, draft, owner, duration: result.duration };
      draft.previewing = true;
      draft.playhead = draft.cursor;
      audio.currentTime = draft.cursor;
      audio.addEventListener("ended", () => { if (this.mixPreview === preview) this.stopMixPreview(); }, { once: true });
      try {
        await audio.play();
        const tick = () => {
          if (this.mixPreview !== preview || !this.element) return;
          draft.playhead = Math.min(result.duration, audio.currentTime);
          syncMixPlayhead(this.element, draft.playhead);
          preview.frame = owner.requestAnimationFrame(tick);
        };
        tick();
      }
      catch (error) {
        if (this.mixPreview !== preview) return;
        this.stopMixPreview();
        throw new Error("A prévia não tocou. Clique em Ouvir prévia para tentar de novo.", { cause: error });
      }
    }

    async mixAction(action, key) {
      const draft = this.editor;
      if (draft?.type !== "mix") return;
      if (action === "mix-stop") return this.stopMixPreview();
      if (action === "mix-zoom-in" || action === "mix-zoom-out") {
        const timeline = this.element.querySelector("[data-mix-timeline]");
        const ruler = timeline.querySelector("[data-mix-ruler]");
        const previousLeft = timeline.scrollLeft * Number(ruler.dataset.mixRange) / ruler.clientWidth;
        zoomMix(draft, action === "mix-zoom-in" ? 1 : -1);
        this.syncMix(draft);
        const updated = timeline.querySelector("[data-mix-ruler]");
        timeline.scrollLeft = previousLeft * updated.clientWidth / Number(updated.dataset.mixRange);
        return;
      }
      if (draft.busy) return;
      if (action === "mix-duplicate" && draft.clips.length < MIX_MAX_CLIPS) {
        const clip = find(draft.clips, key);
        if (!clip) return;
        this.invalidateMix(draft);
        const duplicate = { ...clip, id: id(), lane: nextMixLane(draft) };
        draft.clips.splice(draft.clips.indexOf(clip) + 1, 0, duplicate);
        draft.selected = duplicate.id;
        return this.syncMix(draft);
      }
      if (action === "mix-remove") {
        const index = draft.clips.findIndex(clip => clip.id === key);
        if (index < 0) return;
        this.invalidateMix(draft);
        draft.clips.splice(index, 1);
        draft.selected = (draft.clips[index] ?? draft.clips.at(-1))?.id;
        return this.syncMix(draft);
      }
      const previous = action === "mix-chain" ? draft.clips[draft.clips.findIndex(clip => clip.id === key) - 1] : null;
      if (!previous && !["mix-preview", "mix-save"].includes(action)) return;
      const name = draft.name.trim();
      if (action === "mix-save" && !name) {
        draft.status = "Informe o nome do pad.";
        draft.error = true;
        this.syncMix(draft);
        return this.element.querySelector("[data-mix-editor] [name=name]")?.focus();
      }

      this.stopMixPreview();
      const operation = draft.operation = new AbortController();
      draft.busy = true;
      draft.status = previous ? "Medindo a faixa anterior…" : "Preparando a mixagem…";
      draft.error = false;
      this.syncMix(draft);
      const options = {
        route: path => foundry.utils.getRoute(path), signal: operation.signal,
        progress: (current, total) => {
          draft.status = `Lendo áudio ${current} de ${total}…`;
          this.syncMix(draft);
        }
      };
      try {
        if (previous) {
          if (!draft.durations[previous.path]) this.setMixSources(draft, await readMixSources([previous], options));
          operation.signal.throwIfAborted();
          const end = Math.min(draft.durations[previous.path], previous.trimEnd || Infinity);
          const length = end - (Number(previous.trimStart) || 0);
          if (length <= 0) throw new Error("Ajuste o recorte da faixa anterior para encadear os sons.");
          const clip = find(draft.clips, key);
          clip.start = Math.round(((Number(previous.start) || 0) + length) * 1000) / 1000;
          this.invalidateMix(draft);
          this.syncMix(draft);
          return;
        }
        const result = draft.result ??= await renderMix(draft, options);
        operation.signal.throwIfAborted();
        this.setMixSources(draft, result.sources);
        if (action === "mix-preview") {
          await this.previewMix(draft, result);
          draft.status = `${result.duration.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} s de áudio`;
          return;
        }
        const picker = foundry.applications.apps.FilePicker.implementation;
        draft.status = "Salvando o WAV no Foundry…";
        this.syncMix(draft);
        const path = draft.upload ??= await storeMixAudio(picker, result.blob, id());
        const clips = draft.clips.map(clip => ({ ...clip, sourceDuration: draft.durations[clip.path] }));
        await controller.saveMixedPad(draft.boardId, draft.padId || draft.newPadId, { name, path, mix: { clips, reverbDecay: draft.reverbDecay } }, Boolean(draft.padId));
        if (this.editor === draft) {
          this.closeEditor();
          this.focusControl("edit-mix", draft.padId || draft.newPadId);
        }
        ui.notifications.info(`Mix salvo. ${name} está no Soundpad.`);
      } catch (error) {
        if (!operation.signal.aborted) {
          draft.status = error.message;
          draft.error = true;
        }
      } finally {
        draft.busy = false;
        draft.operation = null;
        this.syncMix(draft);
      }
    }

    async transferBoard(file) {
      if (this.transferringBoard || this.uploadingAudio || this.layoutDraft) return;
      this.transferringBoard = true;
      const status = this.element.querySelector("[data-board-transfer-status]");
      const showStatus = message => { status.textContent = message; status.hidden = !message; };
      const progress = (index, total) => showStatus(`${file ? "Importando" : "Exportando"} áudio ${index} de ${total}…`);
      showStatus(file ? "Lendo o painel…" : "Preparando a exportação…");
      this.refresh();
      try {
        if (file) {
          const picker = foundry.applications.apps.FilePicker.implementation;
          const { board, removedLinks } = await importBoard(file, { picker, boardId: id(), progress });
          showStatus("Salvando o painel…");
          await controller.addImportedBoard(board);
          ui.notifications.info(`Painel importado: ${board.name}`);
          if (removedLinks) ui.notifications.warn("Reconfigure os efeitos que usavam macros ou regiões da mesa original.");
        } else {
          const board = controller.board;
          const { blob, removedLinks } = await exportBoard(board, { route: path => foundry.utils.getRoute(path), progress });
          const name = board.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Painel";
          // Foundry handles attached anchors as external links, even when they have download set.
          foundry.utils.saveDataToFile(blob, "application/octet-stream", `${name}${BOARD_FILE_EXTENSION}`);
          if (removedLinks) ui.notifications.warn("Os efeitos que usam macros ou regiões devem ser reconfigurados na mesa de destino.");
        }
        showStatus("");
      } catch (error) {
        showStatus(error.message);
      } finally {
        this.transferringBoard = false;
        this.refresh();
      }
    }

    async importAudio(files) {
      if (this.uploadingAudio || this.transferringBoard || this.layoutDraft || this.editor) return;
      const { board } = controller;
      this.uploadingAudio = true;
      const status = this.element.querySelector("[data-board-transfer-status]");
      const showStatus = message => { status.textContent = message; status.hidden = !message; };
      this.refresh();
      try {
        const { tracks, skipped, failures } = await storePadAudio(files, {
          picker: foundry.applications.apps.FilePicker.implementation, batchId: id(),
          existingOrigins: board.pads.map(pad => pad.fileOrigin).filter(Boolean),
          progress: (current, total) => showStatus(`Importando áudio ${current} de ${total}…`)
        });
        const added = await controller.addDirectAudioPads(board.id, tracks);
        const messages = [];
        if (added) messages.push(added === 1 ? "1 pad adicionado." : `${added} pads adicionados.`);
        const repeats = skipped + tracks.length - added;
        if (repeats) messages.push(repeats === 1 ? "1 arquivo já estava no painel." : `${repeats} arquivos já estavam no painel.`);
        if (failures.length) messages.push(`Não foi possível importar ${failures.join(", ")}.`);
        showStatus(messages.join(" "));
      } catch (error) {
        showStatus(error.message);
      } finally {
        this.uploadingAudio = false;
        this.refresh();
      }
    }

    async browseAudioFile() {
      const editor = this.editor;
      if (!editor) return;
      const mix = editor.type === "mix";
      const select = this.element.querySelector("[data-nx-editor] .nx-track-picker select");
      if (mix ? editor.busy || editor.clips.length >= MIX_MAX_CLIPS : !select || select.disabled) return;
      if (editor.openingFilePicker) return;
      if (editor.filePicker?.rendered) return editor.filePicker.bringToFront();
      const status = this.element.querySelector("[data-audio-file-status]");
      const showStatus = (message, error = false) => {
        if (this.editor !== editor) return;
        if (mix) {
          editor.status = message;
          editor.error = error;
          this.syncMix(editor);
        } else {
          status.textContent = message;
          status.hidden = !message;
          status.classList.toggle("nx-audio-file-error", error);
        }
      };
      const reportError = error => {
        showStatus(error?.message || String(error), true);
        onError(error);
      };
      editor.openingFilePicker = true;
      showStatus("Carregando arquivos…");
      try {
        if (game.user?.can?.("FILES_BROWSE") === false) throw new Error("Seu usuário no Foundry não tem permissão para procurar arquivos.");
        const Picker = foundry.applications.apps.FilePicker.implementation;
        const picker = editor.filePicker = new Picker({
          type: "audio", current: editor.lastAudioFile ?? select?.value ?? "",
          callback: path => {
            if (this.editor !== editor || (mix ? editor.busy || editor.clips.length >= MIX_MAX_CLIPS : !select.isConnected || select.disabled)) return;
            try {
              const track = trackFromAudioPath(path);
              const existing = editor.catalog.find(item => item.path === track.path);
              if (existing) existing.directAudio = true;
              else editor.catalog.push(track);
              editor.lastAudioFile = track.path;
              if (mix) this.addMixClip(editor, track.path, editor.cursor, nextMixLane(editor));
              else this.selectAudioFile(select, track, editor.type === "pad");
            } catch (error) { reportError(error); }
          }
        });
        // The first FilePicker render calls browse and drops the detached-window options.
        await picker.browse(undefined, { render: false });
        if (this.editor !== editor) return;
        await this.renderChild(picker);
        if (this.editor !== editor) {
          if (picker.rendered) await picker.close({ animate: false });
          return;
        }
        if (!picker.rendered) throw new Error("O seletor de arquivos não abriu.");
        picker.bringToFront();
        showStatus("");
      } catch (error) { reportError(error); }
      finally { editor.openingFilePicker = false; }
    }

    selectAudioFile(select, track, namePad) {
      const { ownerDocument, form } = select;
      let option = [...select.options].find(item => item.value === track.path);
      if (!option) {
        let group = [...select.querySelectorAll("optgroup")].find(item => item.label === DIRECT_AUDIO_GROUP);
        if (!group) {
          group = ownerDocument.createElement("optgroup");
          group.label = DIRECT_AUDIO_GROUP;
          select.append(group);
        }
        option = ownerDocument.createElement("option");
        option.value = track.path;
        option.textContent = track.name;
        group.append(option);
      }
      option.selected = true;
      if (namePad && !form.elements.name.value.trim()) form.elements.name.value = track.name;
      const search = select.closest(".nx-track-picker").querySelector("[data-track-search]");
      search.value = "";
      search.dispatchEvent(new ownerDocument.defaultView.Event("input", { bubbles: true }));
    }

    editAmbienceEffects(action, prefix) {
      if (!isAmbienceEditor(this.editor?.type)) return;
      const form = this.element.querySelector("[data-nx-editor]");
      if (form.querySelector('[type="submit"]').disabled) return;
      const list = form.querySelector("[data-ambience-effects]");
      if (action === "add-ambience-fx") {
        const next = Number(list.dataset.nextEffect);
        list.dataset.nextEffect = String(next + 1);
        list.insertAdjacentHTML("beforeend", ambienceEffectRow(ambienceFxPrefix(next)));
        const row = list.lastElementChild;
        wireFxEditor(row, {});
        row.querySelector("[data-fx-type]").focus();
        return;
      }
      const row = [...list.children].find(row => row.querySelector("[data-vfx]").dataset.vfx === prefix);
      if (!row) return;
      const neighbour = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      (neighbour?.querySelector("[data-fx-type]") ?? form.querySelector('[data-nx-action="add-ambience-fx"]')).focus();
    }

    duplicateMood() {
      const editor = this.editor;
      if (editor?.type !== "mood" || editor.fresh) return;
      const form = this.element.querySelector("[data-nx-editor]");
      if (form.querySelector('[type="submit"]').disabled) return;
      const board = find(controller.config.boards, editor.boardId);
      if (!board) throw new Error("Este painel não está mais disponível.");
      const item = foundry.utils.deepClone(editor.item);
      item.id = id();
      item.name = moodCopyName(form.elements.name.value.trim() || item.name, board.moods);
      item.group = form.elements.group.value.trim();
      for (const layer of item.layers ?? []) layer.id = id();
      item.effects = readAmbienceEffects(form).map(effect => ({ ...effect, id: id() }));
      delete item.fx;
      this.editor = { ...editor, item, fresh: true, duplicateOf: editor.item.id };
      this.refresh();
      const name = this.element.querySelector("[data-nx-editor] input[name=name]");
      name.focus({ preventScroll: true });
      name.select();
    }

    async action(action, key) {
      if (action === "import-audio") return this.element.querySelector("[data-audio-files]").click();
      if (action === "browse-audio-file") return this.browseAudioFile();
      if (action === "new-mix" || action === "edit-mix") return this.openMix(action, key);
      if (action === "close-editor" && this.editor?.type === "mix") return this.closeEditor();
      if (action.startsWith("mix-")) return this.mixAction(action, key);
      if (action === "export-board") return this.transferBoard();
      if (action === "import-board") return this.element.querySelector("[data-board-file]").click();
      if (action === "add-ambience-fx" || action === "remove-ambience-fx") return this.editAmbienceEffects(action, key);
      if (action === "organize-layout") return this.startLayout();
      if (action === "save-layout") return this.saveLayout();
      if (action === "cancel-layout") {
        if (this.layoutDraft?.saving) return;
        this.clearLayoutDraft();
        this.refresh();
        return this.focusControl("organize-layout");
      }
      if (action === "new-layout-group" || action === "edit-layout-group") return this.editLayoutGroup(key);
      if (action === "cancel-layout-group" || action === "remove-layout-group") return this.closeLayoutGroup(action === "remove-layout-group");
      if (action === "pad") {
        clearTimeout(this.pendingPadKeys.get(key));
        this.pendingPadKeys.delete(key);
        return controller.playPad(key, { toggle: true });
      }
      if (action === "mood") return controller.playMood(key);
      if (action === "inspect-mood") return controller.inspectMood(key);
      if (action === "mood-group") return controller.playGroup(key);
      if (action === "inspect-group") return controller.inspectGroup(key);
      if (action === "layer") return controller.toggleLayer(key);
      if (action === "group-layer") return controller.toggleLayer(key, "group");
      if (action === "stop-all") { this.clearPadHotkeys(); this.stopMixPreview(); return controller.stopAll(); }
      if (action === "stop-mood") return controller.stopAmbience();
      if (action === "cancel") return this.closeEditor();
      if (action === "duplicate-mood") return this.duplicateMood();
      const confirmationAction = /^(ask|cancel)-delete-(board|mood-group)$/.exec(action);
      if (confirmationAction) return this.showDelete(confirmationAction[2], confirmationAction[1] === "ask");
      if (action === "delete-board" || action === "delete-mood-group") {
        const editor = this.editor;
        const kind = action.slice("delete-".length);
        const confirmation = this.element.querySelector(`[data-${kind}-delete]`);
        if (editor?.type !== kind || !confirmation || confirmation.hidden) return;
        const controls = [...confirmation.querySelectorAll("button"), confirmation.closest("form").querySelector("header button")];
        controls.forEach(control => { control.disabled = true; });
        try {
          if (kind === "board") await controller.deleteBoard(editor.boardId);
          else await this.removeEditorItem();
        } finally {
          if (kind === "board" && this.editor === editor && !find(controller.config.boards, editor.boardId)) this.closeEditor(true);
          controls.forEach(control => { control.disabled = false; });
        }
        return;
      }
      if (action === "remove") return this.removeEditorItem();
      if (action === "import") {
        const boards = await importSoundscapes();
        if (!boards.length) return ui.notifications.warn("O Soundscape não tem moods ou pads cadastrados para importar.");
        const config = foundry.utils.deepClone(controller.config);
        const existing = new Set(config.boards.map(board => board.source));
        const additions = boards.filter(board => !existing.has(board.source));
        if (!additions.length) return ui.notifications.info("Esses painéis do Soundscape já foram importados.");
        config.boards.push(...additions);
        return controller.save(config, additions[0].id);
      }
      const [, operation, type] = /^(new|edit)-(.+)$/.exec(action) ?? [];
      if (!["new", "edit"].includes(operation)) return;
      const { board, visibleMood, visibleGroup } = controller;
      const groupNames = [...new Set([...(board.moodGroups ?? []).map(group => group.name), ...board.moods.map(mood => mood.group)].filter(Boolean))];
      const group = type === "mood-group" ? find(board.moodGroups ?? [], key) : visibleGroup;
      const existingGroupName = type === "mood-group" && groupNames.find(name => name === key);
      const fresh = operation === "new" || (existingGroupName && !group);
      const layer = { mode: "loop", tracks: [], volume: .35, enabled: true };
      const defaults = { board: { pads: [], moods: [] }, pad: { volume: .45, hotkey: "", repeat: false }, mood: { layers: [] }, layer,
        "mood-group": { layers: [], fx: null }, "group-layer": layer };
      const original = { board, pad: find(board.pads, key), mood: find(board.moods, key), layer: find(visibleMood?.layers ?? [], key),
        "mood-group": group, "group-layer": find(visibleGroup?.layers ?? [], key) }[type];
      if (!Object.hasOwn(defaults, type) || (type === "layer" && !visibleMood) || (type === "group-layer" && !visibleGroup)) return;
      if (!fresh && !original) return;
      const item = fresh ? { id: id(), name: existingGroupName || "", ...defaults[type] } : foundry.utils.deepClone(original);
      if (fresh && type === "mood" && groupNames.includes(key)) item.group = key;
      const catalog = ["pad", "layer", "group-layer", "mood-group"].includes(type) ? getTrackCatalog() : [];
      const existing = item.tracks ?? (item.path ? [item] : item.baseSound?.path ? [item.baseSound] : []);
      for (const track of existing) if (!catalog.some(row => row.path === track.path)) catalog.push({ ...track, group: "Faixas deste painel" });
      this.editor = { type, item, fresh, catalog, boardId: board.id, moodId: visibleMood?.id, groupId: group?.id, scope: type === "group-layer" ? "group" : "mood",
        groupNames, existingGroupName, action, key };
      this.refresh();
      this.element.querySelector("[data-nx-editor] input[name=name]")?.focus({ preventScroll: true });
    }

    async saveEditor(form) {
      const data = new FormData(form);
      const editor = this.editor;
      const { type, fresh, boardId, moodId, groupId, groupNames, existingGroupName, catalog, duplicateOf } = editor;
      const item = { ...editor.item, name: data.get("name").trim() };
      if (!item.name) throw new Error("Informe um nome.");
      const config = foundry.utils.deepClone(controller.config);
      const board = find(config.boards, boardId);
      if (!board) throw new Error("Este painel não está mais disponível.");
      if (isAmbienceEditor(type)) {
        item.activationMode = data.get("activationMode") === "stack" ? "stack" : "replace";
        item.effects = readAmbienceEffects(form);
        delete item.fx;
      }
      if (type === "mood") {
        const name = data.get("group").trim();
        item.group = groupNames.find(group => groupNameKey(group) === groupNameKey(name)) ?? name;
        const baseSound = (board.moodGroups ?? []).find(group => group.name === item.group)?.baseSound;
        if (fresh && baseSound?.path && data.has("includeBaseSound")) {
          const { name, volume } = baseSound;
          item.layers.push({ id: id(), name, mode: "loop", tracks: [savedTrack(baseSound)], volume, enabled: true });
        }
      }
      if (type === "mood-group") {
        board.moodGroups ??= [];
        const basePath = data.get("baseTrack");
        const track = basePath && catalog.find(track => track.path === basePath);
        if (basePath && !track) throw new Error("Escolha uma faixa válida para o som-base.");
        if (track) item.baseSound = { ...savedTrack(track), volume: readVolume(data.get("baseVolume")) };
        else delete item.baseSound;
        if (board.moodGroups.some(group => group.id !== item.id && group.name.toLocaleLowerCase() === item.name.toLocaleLowerCase())) {
          throw new Error("Já existe um grupo com esse nome neste painel.");
        }
        const previous = existingGroupName || (fresh ? null : editor.item.name);
        const matching = groupNames.find(name => name.toLocaleLowerCase() === item.name.toLocaleLowerCase());
        if (fresh && !existingGroupName && matching) item.name = matching;
        if (previous) for (const mood of board.moods) if (mood.group === previous) mood.group = item.name;
      }
      if (["pad", "layer", "group-layer"].includes(type)) {
        const chosen = data.getAll("track").map(path => catalog.find(track => track.path === path)).filter(Boolean);
        item.volume = readVolume(data.get("volume"));
        if (type === "pad") {
          if (!item.mix && !chosen.length) throw new Error("Escolha uma faixa para o pad.");
          if (!item.mix) {
            const track = chosen[0];
            if (item.path !== track.path) {
              delete item.fileOrigin;
              delete item.directAudio;
            }
            item.path = track.path;
            if (track.directAudio) item.directAudio = true;
          }
          item.hotkey = form.querySelector("[data-key-input]").dataset.value;
          item.hotkeyMode = padHotkeyMode(data.get("hotkeyMode"));
          if (item.hotkey && board.pads.some(pad => pad.id !== item.id && pad.hotkey === item.hotkey)) throw new Error("Esse atalho já está em uso neste painel.");
          item.repeat = data.has("repeat");
          item.fx = readFx(form, "shot");
        } else {
          const mode = data.get("mode");
          const visual = mode === "visual";
          item.mode = mode;
          item.enabled = data.has("enabled");
          item.tracks = (visual ? [] : item.mode === "random" ? chosen : chosen.slice(0, 1)).map(savedTrack);
          item.min = Number(data.get("min")) || 20;
          item.max = Number(data.get("max")) || 65;
          if (item.mode === "random" && item.max < item.min) throw new Error("O intervalo máximo deve ser igual ou maior que o mínimo.");
          item.fx = readFx(form, "held");
          item.triggerFx = item.mode === "random" ? readFx(form, "shot") : null;
          if (visual ? !item.fx : !item.tracks.length) throw new Error(visual ? "Escolha um efeito visual." : "Escolha uma faixa para a camada.");
        }
      }
      const list = {
        board: config.boards, pad: board.pads, mood: board.moods, "mood-group": board.moodGroups,
        layer: find(board.moods, moodId)?.layers, "group-layer": find(board.moodGroups ?? [], groupId)?.layers
      }[type];
      if (!list || (!fresh && !find(list, item.id))) throw new Error("Este item não está mais disponível.");
      const sourceIndex = duplicateOf ? list.findIndex(mood => mood.id === duplicateOf) : -1;
      if (sourceIndex >= 0) list.splice(sourceIndex + 1, 0, item);
      else if (fresh) list.push(item);
      else list[list.findIndex(row => row.id === item.id)] = item;
      await controller.save(config, type === "board" ? item.id : boardId);
      if (this.editor === editor) {
        this.closeEditor();
        if (duplicateOf) {
          controller.inspectMood(item.id);
          this.focusControl("edit-mood", item.id);
        } else if (fresh && type === "mood-group") {
          controller.inspectGroup(item.id);
          this.focusControl("new-group-layer");
        }
      }
    }

    async removeEditorItem() {
      const editor = this.editor;
      const { type, item, boardId, moodId, groupId } = editor;
      const config = foundry.utils.deepClone(controller.config);
      const board = find(config.boards, boardId);
      if (type === "pad") {
        await controller.audio.stopPad(`${boardId}.${item.id}`);
        board.pads = board.pads.filter(row => row.id !== item.id);
      }
      if (type === "mood") board.moods = board.moods.filter(row => row.id !== item.id);
      if (type === "mood-group") {
        const group = find(board.moodGroups ?? [], item.id);
        if (!group) return;
        board.moodGroups = board.moodGroups.filter(row => row.id !== group.id);
        for (const mood of board.moods) if (mood.group === group.name) mood.group = "";
      }
      if (type === "layer" || type === "group-layer") {
        const source = type === "layer" ? find(board.moods, moodId) : find(board.moodGroups ?? [], groupId);
        if (!source) return;
        source.layers = source.layers.filter(row => row.id !== item.id);
      }
      await controller.save(config);
      if (this.editor === editor) this.closeEditor(true);
    }
  }();
}

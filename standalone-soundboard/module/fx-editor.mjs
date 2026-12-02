const KINDS = { particle: "Partículas", filter: "Filtros" };
const PLACEMENT = ["belowTokens", "belowTiles", "belowForeground"];
const ALL_LEVELS = "__fxmaster_all_levels__";
const NATIVE_TYPES = new Set([
  "checkbox", "range", "range-dual", "select", "number", "number-infinity", "multi-select", "scene-levels"
]);

const text = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const label = (value, fallback) => game.i18n?.localize(value ?? fallback) ?? value ?? fallback;
const state = new WeakMap();

function fxMaster() {
  return game.modules.get("fxmaster")?.active ? globalThis.CONFIG?.fxmaster : null;
}

function catalog() {
  const master = fxMaster();
  const choices = new Map();
  for (const kind of Object.keys(KINDS)) {
    for (const [type, definition] of Object.entries(master?.[`${kind}Effects`] ?? {})) {
      choices.set(`${kind}:${type}`, { kind, type, definition, name: label(definition.label, type) });
    }
  }
  return choices;
}

function sceneChoices(choices) {
  const scene = game.scenes?.active ?? globalThis.canvas?.scene;
  const copies = new Map();
  if (!fxMaster() || !scene) return copies;
  for (const [flag, kind] of [["effects", "particle"], ["filters", "filter"]]) {
    for (const [key, row] of Object.entries(scene.getFlag("fxmaster", flag) ?? {})) {
      if (!row?.type || row.enabled === false || key.startsWith("apiMacro_nexusSoundboard")) continue;
      const effect = choices.get(`${kind}:${row.type}`);
      if (!effect) continue;
      const { startedAt, expiresAt, ...options } = row.options ?? {};
      copies.set(`scene:${kind}:${key}`, { ...effect, options, name: `${KINDS[kind]} · ${effect.name}${row.name ? ` · ${row.name}` : ""}` });
    }
  }
  return copies;
}

function timing(type, effect) {
  if (Number.isFinite(effect?.durationMs)) return effect.durationMs / 1000;
  if (type === "screenShake") return Number(effect?.options?.duration ?? 1.5);
  return type === "color" ? .20 : .95;
}

function option(key, name, current) {
  return `<option value="${text(key)}"${key === current ? " selected" : ""}>${text(name)}</option>`;
}

function group(name, rows, current) {
  if (!rows.length) return "";
  return `<optgroup label="${text(name)}">${rows.map(([key, item]) => option(key, item.name, current)).join("")}</optgroup>`;
}

export function fxFields(prefix, caption, effect, { shot = false } = {}) {
  const choices = catalog();
  const current = effect?.macroUuid ? `macro:${effect.macroUuid}` : effect?.kind && effect?.type ? `${effect.kind}:${effect.type}` : effect ? "saved" : "";
  const copies = sceneChoices(choices);
  const macros = shot && fxMaster() ? game.macros.filter(macro => macro.type === "script" && /fxmaster/i.test(macro.command ?? ""))
    .map(macro => [`macro:${macro.uuid}`, { name: macro.name }]) : [];
  const groups = Object.entries(KINDS).map(([kind, name]) => group(name, [...choices].filter(([, item]) => item.kind === kind)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, game.i18n?.lang)), current));
  const unavailable = current && !choices.has(current) && !macros.some(([key]) => key === current);
  return `<fieldset class="nx-vfx" data-vfx="${prefix}"${shot ? " data-fx-shot" : ""}>
    <legend>${text(caption)}</legend>
    <label>Efeito<select data-fx-type>${option("", "Sem efeito", current)}
      ${groups.join("")}${group("Copiar da cena atual", [...copies], current)}${group("Macros do Gambit’s FXMaster", macros, current)}
      ${unavailable ? option(current, effect?.type ?? "Configuração salva", current) : ""}
    </select></label>
    ${!fxMaster() ? '<small class="nx-fx-unavailable">Ative o Gambit’s FXMaster para configurar os efeitos visuais.</small>' : ""}
    <div class="nx-fx-draft" data-fx-draft></div>
  </fieldset>`;
}

function definitionFor(item, includeLevels) {
  const params = Object.fromEntries(Object.entries(item.definition.parameters ?? {}).filter(([, parameter]) =>
    !parameter.managementOnly && !parameter.regionOnly && !parameter.type?.endsWith("-actions") && (includeLevels || !parameter.sceneOnly)));
  return { label: item.definition.label, default: item.definition.default, parameters: params };
}

function colorControl(name, initial, title) {
  const value = initial && typeof initial === "object" ? initial : { value: initial };
  const hex = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(value.value ?? "");
  const color = hex ? `#${hex[1]}`.toLowerCase() : "#000000";
  return `<div class="nx-fx-color"><label class="nx-fx-color-enable">
      <input type="checkbox" name="${text(name)}_apply"${value.apply ? " checked" : ""}> Aplicar cor
    </label><input type="color" data-fx-color name="${text(name)}" value="${color}" aria-label="${text(title)}">
    <output class="nx-fx-color-value">${color}</output></div>`;
}

function multiControl(document, html, name, title, parameter) {
  const template = document.createElement("template");
  template.innerHTML = String(html);
  const options = Array.from(template.content.querySelectorAll("option")).filter(choice => choice.value);
  if (!options.length) return "";
  const hasSelection = options.some(choice => choice.defaultSelected);
  const defaults = parameter.allowEmpty || parameter.type === "scene-levels" ? [] : [parameter.value].flat().map(String);
  const selected = choice => choice.defaultSelected || (!hasSelection && defaults.includes(choice.value));
  // Retain a native form value for FXMaster's gatherer while giving each choice a visible checkbox.
  const select = `<select hidden multiple name="${text(name)}">${options.map(choice =>
    `<option value="${text(choice.value)}"${selected(choice) ? " selected" : ""}></option>`).join("")}</select>`;
  const checkboxes = options.map(choice => `<label class="nx-fx-multi-option">
    <input type="checkbox" data-fx-choice${defaults.includes(choice.value) ? " data-fx-default" : ""} value="${text(choice.value)}"${selected(choice) ? " checked" : ""}${choice.disabled ? " disabled" : ""}>
    <span>${text(choice.textContent)}</span></label>`).join("");
  return `<div class="nx-fx-multi" data-fx-multi role="group" aria-label="${text(title)}">${checkboxes}${select}</div>`;
}

function syncMulti(control) {
  const group = control.closest("[data-fx-multi]");
  const choices = Array.from(group.querySelectorAll("[data-fx-choice]"));
  const all = choices.find(choice => choice.value === ALL_LEVELS);
  if (all) {
    if (control === all && all.checked) choices.forEach(choice => { choice.checked = choice === all; });
    else all.checked = !choices.some(choice => choice !== all && choice.checked);
  } else if (!choices.some(choice => choice.checked)) {
    for (const choice of choices) choice.checked = choice.hasAttribute("data-fx-default");
  }
  const selected = new Set(choices.filter(choice => choice.checked).map(choice => choice.value));
  for (const option of group.querySelector("select").options) option.selected = selected.has(option.value);
}

function controls(document, definition, item, options) {
  const helpers = globalThis.Handlebars?.helpers;
  const fields = { placement: [], settings: [] };
  for (const [key, parameter] of Object.entries(definition.parameters)) {
    const visible = helpers.fxmasterShouldRenderParam?.(item.kind, item.type, key) ?? true;
    const value = options[key] ?? definition.default?.[key] ?? parameter.value;
    if (!visible) continue;
    const title = label(parameter.label, key);
    const name = `${definition.label}_${key}`;
    let input;
    if (parameter.type === "color") input = colorControl(name, value, title);
    else if (NATIVE_TYPES.has(parameter.type)) {
      input = helpers.fxmasterParameter(item.definition, parameter, key, options, item.kind, item.type);
      if (parameter.type === "multi-select" || parameter.type === "scene-levels") input = multiControl(document, input ?? "", name, title, parameter);
    } else input = `<input type="text" name="${text(name)}" value="${text(value)}">`;
    if (!String(input ?? "").trim()) continue;
    const placement = PLACEMENT.includes(key);
    const heading = placement ? "" : `<span class="fxmaster-param-title"${helpers.fxmasterParamTooltipAttrs?.(parameter) ?? ""}>${text(title)}</span>`;
    fields[placement ? "placement" : "settings"].push(`<div class="nx-fx-parameter fxmaster-param-field${placement ? " fxmaster-param-field--placement-toggle" : ""}" data-fx-param="${text(key)}">${heading}${input}</div>`);
  }
  return `${fields.placement.length ? `<div class="fxmaster-placement-row nx-fx-placement">${fields.placement.join("")}</div>` : ""}<div class="nx-fx-parameters">${fields.settings.join("")}</div>`;
}

function scopeControlIds(root, prefix) {
  // FXMaster derives IDs from effect and parameter. Separate simultaneous drafts in the same form.
  const ids = new Map();
  for (const element of root.querySelectorAll("[id]")) {
    const original = element.id;
    element.id = `nx-${prefix}-${original}`;
    ids.set(original, element.id);
  }
  for (const element of root.querySelectorAll("[for]")) {
    const refs = element.getAttribute("for").split(/\s+/).map(id => ids.get(id) ?? id);
    element.setAttribute("for", refs.join(" "));
  }
}

function gathered(entry) {
  return fxMaster().FXMasterBaseFormV2.gatherFilterOptions(entry.definition, entry.controls);
}

function matches(rule, options) {
  if (!rule) return true;
  if (Array.isArray(rule)) return rule.some(entry => matches(entry, options));
  if (typeof rule === "function") return rule({ get: key => options[key] });
  return Object.entries(rule).every(([key, expected]) => {
    const actual = options[key];
    if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every(value => actual.includes(value));
    if (typeof expected === "number") return Number(actual) === expected;
    if (typeof expected === "boolean") return (actual === "true" || actual === true) === expected;
    return actual === expected;
  });
}

function updateConditional(entry) {
  const options = { ...entry.options, ...gathered(entry) };
  for (const row of entry.controls.querySelectorAll("[data-fx-param]")) {
    const { showWhen, hideWhen } = entry.definition.parameters[row.dataset.fxParam];
    row.hidden = !matches(showWhen, options) || Boolean(hideWhen && matches(hideWhen, options));
  }
}

function mountDraft(fieldset, saved, selectedEffect) {
  const draft = fieldset.querySelector("[data-fx-draft]");
  const select = fieldset.querySelector("[data-fx-type]");
  const choices = catalog();
  const item = choices.get(select.value) ?? selectedEffect;
  draft.replaceChildren();
  const prior = { value: select.value, saved, item };
  state.set(fieldset, prior);
  if (!item || !globalThis.Handlebars?.helpers?.fxmasterParameter || !fxMaster()?.FXMasterBaseFormV2?.gatherFilterOptions) return;

  // Level IDs are local to a scene. Retain saved scopes, and expose them when copying an effect in that scene.
  const definition = definitionFor(item, select.value.startsWith("scene:") || Boolean(saved?.options?.levels?.length));
  const options = { ...(item.options ?? {}), ...(saved?.options ?? {}) };
  const shot = fieldset.hasAttribute("data-fx-shot");
  const duration = shot && item.type !== "screenShake"
    ? `<label class="nx-fx-duration">Duração do disparo (s)<input type="number" data-fx-duration min="0.1" max="30" step="any" value="${text(timing(item.type, saved))}"></label>` : "";
  draft.innerHTML = `${duration}<details class="nx-fx-section"${saved || select.value.startsWith("scene:") ? "" : " open"}>
    <summary>Configurar no Gambit’s FXMaster</summary><div class="fxmaster nx-fx-native" data-fx-controls>${controls(draft.ownerDocument, definition, item, options)}</div></details>`;
  const root = draft.querySelector("[data-fx-controls]");
  scopeControlIds(root, fieldset.dataset.vfx);
  const entry = { ...prior, definition, options, controls: root, draft };
  state.set(fieldset, entry);
  entry.baseline = gathered(entry);
  root.querySelectorAll('input[type="range"]').forEach(input => fxMaster().FXMasterBaseFormV2.updateRangeOutput?.(input));
  updateConditional(entry);
}

export function wireFxEditor(form, effects) {
  for (const fieldset of form.querySelectorAll("[data-vfx]")) {
    const initial = fieldset.querySelector("[data-fx-type]").value;
    const saved = effects[fieldset.dataset.vfx];
    mountDraft(fieldset, saved);
    fieldset.addEventListener("change", event => {
      if (event.target.matches("[data-fx-type]")) {
        const selected = sceneChoices(catalog()).get(event.target.value);
        mountDraft(fieldset, event.target.value === initial ? saved : null, selected);
        const details = fieldset.querySelector("details");
        if (selected && details) details.open = true;
      } else {
        const entry = state.get(fieldset);
        if (entry.controls?.contains(event.target)) {
          if (event.target.matches("[data-fx-choice]")) syncMulti(event.target);
          updateConditional(entry);
        }
      }
    });
    fieldset.addEventListener("input", event => {
      if (event.target.type === "range" && event.target.closest("[data-fx-controls]")) {
        fxMaster()?.FXMasterBaseFormV2?.updateRangeOutput?.(event.target);
      } else if (event.target.matches("[data-fx-color]")) {
        event.target.nextElementSibling.value = event.target.value;
      }
    });
  }
}

export function readFx(form, prefix) {
  const fieldset = form.querySelector(`[data-vfx="${prefix}"]`);
  const entry = state.get(fieldset);
  if (!entry?.value) return null;
  if (entry.value.startsWith("macro:")) return { macroUuid: entry.value.slice(6) };
  if (!entry.controls) return entry.saved ?? null;
  const options = { ...entry.options };
  for (const [key, value] of Object.entries(gathered(entry))) {
    // Older saved multipliers and rounded native controls must round-trip when untouched.
    const originalColor = options[key]?.value ?? options[key];
    if (same(value, entry.baseline[key])) continue;
    if (entry.definition.parameters[key].type === "color" && value.value === entry.baseline[key]?.value
      && /^#?[0-9a-f]{8}$/i.test(originalColor)) options[key] = { ...value, value: originalColor };
    else options[key] = value;
  }
  const { kind, type } = entry.item;
  const result = { ...entry.saved, kind, type, options };
  if (fieldset.hasAttribute("data-fx-shot")) {
    const duration = entry.draft.querySelector("[data-fx-duration]");
    if (duration) result.durationMs = (duration.valueAsNumber || timing(type, entry.saved)) * 1000;
    else if (!Number.isFinite(result.durationMs) || !same(options.duration, entry.options.duration)) {
      result.durationMs = Number(options.duration ?? entry.definition.parameters.duration?.value ?? 1.5) * 1000 + 80;
    }
  }
  return result;
}

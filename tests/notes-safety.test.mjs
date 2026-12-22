import assert from "node:assert/strict";
import test from "node:test";
import { registerRichTextAutosave } from "../module/sheets/nexus-rich-text.mjs";
import { NexusSheetUI } from "../module/sheets/nexus-sheet-ui.mjs";

function editorFixture(t) {
  const originals = ["foundry", "Hooks"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  let configure;
  globalThis.Hooks = { on: (_name, callback) => { configure = callback; } };
  globalThis.foundry = { prosemirror: { Plugin: class {
    constructor(spec) { this.spec = spec; }
  } } };
  registerRichTextAutosave();
  const plugins = {};
  configure("qa", plugins);
  const editor = new EventTarget();
  Object.assign(editor, {
    saves: 0, isConnected: true, disabled: false, notes: true,
    save() { this.saves++; },
    hasAttribute() { return this.notes; },
    contains(target) { return target === this; }
  });
  const view = { dom: { closest: () => editor }, state: { doc: { eq: () => false } } };
  const lifecycle = plugins.nexusAutosave.spec.view(view);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => lifecycle.destroy());
  return { editor, view, lifecycle };
}

test("anotação salva ao sair do editor antes do intervalo automático", t => {
  const { editor, view, lifecycle } = editorFixture(t);
  lifecycle.update(view, { doc: {} });
  editor.dispatchEvent(new Event("focusout"));
  assert.equal(editor.saves, 1);
  t.mock.timers.tick(300);
  assert.equal(editor.saves, 1, "a gravação imediata cancela o temporizador anterior");
});

test("mover o foco dentro do próprio editor não força outra gravação", t => {
  const { editor } = editorFixture(t);
  const event = new Event("focusout");
  Object.defineProperty(event, "relatedTarget", { value: editor });
  editor.dispatchEvent(event);
  assert.equal(editor.saves, 0);
});

test("edição no código HTML também agenda salvamento", t => {
  const { editor } = editorFixture(t);
  const event = new Event("input");
  Object.defineProperty(event, "target", { value: { matches: selector => selector === ".source-editor" } });
  editor.dispatchEvent(event);
  t.mock.timers.tick(299);
  assert.equal(editor.saves, 0);
  t.mock.timers.tick(1);
  assert.equal(editor.saves, 1);
});

test("destruir o editor cancela temporizador e ouvintes antigos", t => {
  const { editor, view, lifecycle } = editorFixture(t);
  lifecycle.update(view, { doc: {} });
  lifecycle.destroy();
  t.mock.timers.tick(300);
  editor.dispatchEvent(new Event("focusout"));
  assert.equal(editor.saves, 0);
});

test("editor desabilitado ou desconectado não inicia gravação", t => {
  const { editor } = editorFixture(t);
  editor.disabled = true;
  editor.dispatchEvent(new Event("focusout"));
  editor.disabled = false;
  editor.isConnected = false;
  editor.dispatchEvent(new Event("focusout"));
  assert.equal(editor.saves, 0);
});

test("ficha permanece aberta se a anotação não foi salva e fecha após nova tentativa", async t => {
  const names = ["foundry", "Hooks", "game"];
  const originals = names.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  class Application {
    constructor({ document }) { this.actor = document; this.closes = 0; }
    async close(options) { this.closes++; this.closeOptions = options; return this; }
  }
  globalThis.foundry = { applications: {
    sheets: { ActorSheetV2: Application },
    api: { ApplicationV2: Application, HandlebarsApplicationMixin: Base => class extends Base {} }
  } };
  const { NexusActorSheet } = await import("../module/sheets/nexus-actor-sheet.mjs?notes-safety");
  const sheet = new NexusActorSheet({ document: { type: "character" } });
  let succeeds = false;
  t.mock.method(NexusSheetUI.prototype, "flush", async () => succeeds);
  assert.equal(await sheet.close({ animate: false }), sheet);
  assert.equal(sheet.closes, 0);
  succeeds = true;
  assert.equal(await sheet.close({ animate: false }), sheet);
  assert.equal(sheet.closes, 1);
  assert.deepEqual(sheet.closeOptions, { animate: false });
});

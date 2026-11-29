import assert from "node:assert/strict";
import test, { beforeEach, afterEach } from "node:test";
import {
  playKokusenTokenEffect, clearKokusenTokenEffects, registerKokusenTokenEffects
} from "../module/kokusen-token-fx.mjs";

let environment;
let sequence = 0;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const oldDocument = globalThis.document;
const oldMatchMedia = globalThis.matchMedia;

class Graphics {
  constructor() {
    this.destroyed = false;
    this.commands = [];
    this.position = { set: (x, y) => { this.x = x; this.y = y; } };
    this.scale = { set: (x, y = x) => { this.scaleX = x; this.scaleY = y; } };
    environment.graphics.push(this);
  }
  clear() { this.commands.length = 0; return this; }
  lineStyle(...args) { this.commands.push(["lineStyle", ...args]); return this; }
  moveTo(...args) { this.commands.push(["moveTo", ...args]); return this; }
  lineTo(...args) { this.commands.push(["lineTo", ...args]); return this; }
  destroy() { this.parent?.removeChild(this); this.destroyed = true; }
}

beforeEach(() => {
  environment = { graphics: [], timers: new Map(), hooks: new Map(), reducedMotion: false,
    ticker: { callbacks: new Set(), elapsedMS: 16,
      add(fn) { this.callbacks.add(fn); }, remove(fn) { this.callbacks.delete(fn); }
    } };
  globalThis.game = { user: { id: "viewer", isGM: false } };
  globalThis.document = { hidden: false };
  globalThis.matchMedia = () => ({ get matches() { return environment.reducedMotion; } });
  globalThis.PIXI = { Graphics };
  globalThis.Hooks = { on(name, callback) {
    if (!environment.hooks.has(name)) environment.hooks.set(name, []);
    environment.hooks.get(name).push(callback);
  } };
  globalThis.setTimeout = (callback, delay) => {
    const handle = { id: ++sequence, unref() {} };
    environment.timers.set(handle, { callback, delay });
    return handle;
  };
  globalThis.clearTimeout = handle => { environment.timers.delete(handle); };
  globalThis.canvas = { ready: true, scene: { id: "scene" }, app: { ticker: environment.ticker },
    tokens: { placeables: [], get(id) { return this.placeables.find(token => token.id === id); } } };
});

afterEach(() => {
  clearKokusenTokenEffects();
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
  if (oldDocument === undefined) delete globalThis.document;
  else globalThis.document = oldDocument;
  if (oldMatchMedia === undefined) delete globalThis.matchMedia;
  else globalThis.matchMedia = oldMatchMedia;
});

function token(id = "token", actorId = "hero", extra = {}) {
  const current = { id, actor: { id: actorId }, document: { id, hidden: false, parent: canvas.scene },
    parent: {}, visible: true, renderable: true, destroyed: false, isPreview: false,
    x: 300, y: 400, w: 100, h: 100, children: [], ...extra,
    addChild(child) { child.parent = this; this.children.push(child); return child; },
    removeChild(child) { this.children = this.children.filter(entry => entry !== child); child.parent = null; return child; }
  };
  canvas.tokens.placeables.push(current);
  return current;
}

function message(extra = {}) {
  const id = `token-fx-${++sequence}`;
  return { id, uuid: `ChatMessage.${id}`, author: "other-player", visible: true, isContentVisible: true,
    whisper: [], blind: false, speaker: { scene: "scene", token: "token", actor: "hero" },
    flags: { "nexus-jjk": { criticalEffect: { kind: "result", choice: "kokusen", success: true } } },
    ...extra,
    getFlag(scope, key) { return this.flags[scope]?.[key]; }
  };
}

function tick(milliseconds = 16) {
  environment.ticker.elapsedMS = milliseconds;
  for (const callback of [...environment.ticker.callbacks]) callback(milliseconds / (1000 / 60));
}

function assertStopped(graphics) {
  assert.equal(graphics.destroyed, true);
  assert.equal(environment.ticker.callbacks.size, 0);
  assert.equal(environment.timers.size, 0);
}

test("Kokusen público aparece para outro jogador no token exato e não captura interação", () => {
  const source = token();
  token("other", "other-actor");
  assert.equal(playKokusenTokenEffect(message()), true);
  assert.equal(source.children.length, 1);
  const graphics = source.children[0];
  assert.equal(graphics.eventMode, "none");
  assert.equal(environment.ticker.callbacks.size, 1);
  assert.ok(graphics.commands.some(command => command[0] === "lineTo"), "a rajada contém raios desenhados");
  source.x += 200;
  source.y -= 100;
  tick();
  assert.equal(graphics.parent, source, "o desenho acompanha o container do token em movimento");
});

test("Escolhido pelas Faíscas também produz a rajada", () => {
  token();
  const record = message();
  record.flags["nexus-jjk"].criticalEffect.choice = "sparks";
  assert.equal(playKokusenTokenEffect(record), true);
});

for (const state of [
  { kind: "offer", choice: "kokusen", success: true },
  { kind: "result", choice: "kokusen", success: false },
  { kind: "result", choice: "damage", success: true },
  { kind: "result", choice: "narrative", success: true },
  { kind: "result", choice: "other", success: true }
]) {
  test(`não anima escolhas sem Kokusen resolvido: ${JSON.stringify(state)}`, () => {
    token();
    assert.equal(playKokusenTokenEffect(message({ flags: { "nexus-jjk": { criticalEffect: state } } })), false);
    assert.deepEqual(environment.graphics, []);
    assert.equal(environment.ticker.callbacks.size, 0);
  });
}

for (const changes of [
  { visible: false }, { isContentVisible: false }, { blind: true }, { whisper: ["another-viewer"] }
]) {
  test(`resultado privado não vaza no mapa: ${JSON.stringify(changes)}`, () => {
    token();
    assert.equal(playKokusenTokenEffect(message(changes)), false);
    assert.deepEqual(environment.graphics, []);
  });
}

test("destinatário de sussurro vê o efeito; autoria não torna uma rolagem cega visível", () => {
  token();
  assert.equal(playKokusenTokenEffect(message({ whisper: [game.user.id] })), true);
  clearKokusenTokenEffects();
  assert.equal(playKokusenTokenEffect(message({ author: game.user.id, whisper: ["gm"], blind: true })), false);
});

test("mestre destinatário de rolagem cega pode ver o efeito", () => {
  game.user.isGM = true;
  token();
  assert.equal(playKokusenTokenEffect(message({ whisper: [game.user.id], blind: true })), true);
});

for (const changes of [
  { speaker: { scene: "other-scene", token: "token", actor: "hero" } },
  { speaker: { scene: "scene", token: "missing", actor: "hero" } },
  { speaker: { scene: "scene", token: "token", actor: "other-actor" } }
]) {
  test(`não troca o token explícito por outra cópia: ${JSON.stringify(changes.speaker)}`, () => {
    token();
    assert.equal(playKokusenTokenEffect(message(changes)), false);
    assert.deepEqual(environment.graphics, []);
  });
}

test("speaker somente com ator usa uma única cópia e ignora seleção de outro personagem", () => {
  const source = token();
  canvas.tokens.controlled = [token("controlled-other", "other")];
  assert.equal(playKokusenTokenEffect(message({ speaker: { scene: "scene", actor: "hero" } })), true);
  assert.equal(environment.graphics[0].parent, source);
  clearKokusenTokenEffects();
  token("second-copy", "hero");
  assert.equal(playKokusenTokenEffect(message({ speaker: { scene: "scene", actor: "hero" } })), false);
});

for (const extra of [
  { visible: false }, { renderable: false }, { destroyed: true }, { isPreview: true }, { parent: null },
  { document: { isSecret: true } }, { w: 0 }, { h: 0 }
]) {
  test(`token indisponível não produz efeito: ${JSON.stringify(extra)}`, () => {
    token("token", "hero", extra);
    assert.equal(playKokusenTokenEffect(message()), false);
    assert.deepEqual(environment.graphics, []);
  });
}

test("token oculto não vaza para jogador mesmo com visible obsoleto; mestre pode vê-lo", () => {
  const source = token();
  source.document.hidden = true;
  assert.equal(playKokusenTokenEffect(message()), false);
  game.user.isGM = true;
  assert.equal(playKokusenTokenEffect(message()), true);
});

for (const guard of ["canvas", "documento oculto", "movimento reduzido"]) {
  test(`não inicia animação quando ${guard}`, () => {
    token();
    if (guard === "canvas") canvas.ready = false;
    if (guard === "documento oculto") document.hidden = true;
    if (guard === "movimento reduzido") environment.reducedMotion = true;
    assert.equal(playKokusenTokenEffect(message()), false);
    assert.deepEqual(environment.graphics, []);
  });
}

test("o mesmo resultado não repete a animação; novo Kokusen substitui o efeito do mesmo token", () => {
  const source = token();
  const record = message();
  assert.equal(playKokusenTokenEffect(record), true);
  const previous = environment.graphics[0];
  assert.equal(playKokusenTokenEffect(record), false);
  assert.equal(environment.graphics.length, 1);
  assert.equal(playKokusenTokenEffect(message()), true);
  assert.equal(previous.destroyed, true);
  assert.equal(source.children.length, 1);
  assert.equal(environment.ticker.callbacks.size, 1);
  assert.equal(environment.timers.size, 1);
});

test("rajada termina, destrói o desenho e devolve o ticker", () => {
  token();
  assert.equal(playKokusenTokenEffect(message()), true);
  const graphics = environment.graphics[0];
  for (let index = 0; index < 20 && !graphics.destroyed; index++) tick(100);
  assertStopped(graphics);
});

test("timeout de segurança remove o efeito mesmo sem novos frames", () => {
  token();
  playKokusenTokenEffect(message());
  const graphics = environment.graphics[0];
  const pending = [...environment.timers.values()];
  assert.equal(pending.length, 1);
  assert.ok(pending[0].delay <= 2000, "a rajada permanece curta");
  pending[0].callback();
  assertStopped(graphics);
});

for (const change of ["visibilidade", "destruição", "desanexado", "cena", "canvas encerrado", "movimento reduzido", "aba oculta"]) {
  test(`efeito ativo é limpo após ${change}`, () => {
    const source = token();
    playKokusenTokenEffect(message());
    const graphics = environment.graphics[0];
    if (change === "visibilidade") source.visible = false;
    if (change === "destruição") source.destroyed = true;
    if (change === "desanexado") source.parent = null;
    if (change === "cena") canvas.scene = { id: "other-scene" };
    if (change === "canvas encerrado") canvas.ready = false;
    if (change === "movimento reduzido") environment.reducedMotion = true;
    if (change === "aba oculta") document.hidden = true;
    tick();
    assertStopped(graphics);
  });
}

test("registro único usa criação de mensagem e limpa efeitos ao desmontar o canvas", () => {
  registerKokusenTokenEffects();
  registerKokusenTokenEffects();
  assert.equal(environment.hooks.get("createChatMessage").length, 1);
  assert.equal(environment.hooks.has("renderChatMessageHTML"), false, "abrir histórico não toca efeitos antigos");
  token();
  environment.hooks.get("createChatMessage")[0](message());
  assert.equal(environment.graphics.length, 1);
  environment.hooks.get("canvasTearDown")[0]();
  assertStopped(environment.graphics[0]);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import test, { beforeEach } from "node:test";

class TokenDocument {
  _shouldRecordMovementHistory() { return Boolean(this.combatant?.parent?.started); }
}
class Combat {
  async _onStartRound() {}
  async _clearMovementHistoryOnStartTurn() { return this.clearMovementHistories(); }
  async clearMovementHistories(combatants = this.combatants) {
    this.cleared.push([...combatants]);
    for (const combatant of combatants) combatant.token.history = 0;
  }
}
globalThis.foundry = { documents: { TokenDocument, Combat } };
const { checkTokenMovement, NexusMovementToken, NexusMovementCombat, registerTokenMovementLimits } =
  await import("../module/token-movement.mjs");

let warnings, setting, combat, scene, token;
beforeEach(() => {
  warnings = [];
  setting = true;
  combat = new NexusMovementCombat();
  Object.assign(combat, { id: "combat", started: true, cleared: [], combatants: [] });
  scene = { id: "scene", grid: { units: "m" } };
  token = new NexusMovementToken();
  Object.assign(token, { id: "one", parent: scene, history: 0,
    actor: { type: "character", system: { movement: 12 } } });
  token.combatant = { id: "combatant", token, tokenId: token.id, sceneId: scene.id, parent: combat };
  combat.combatants.push(token.combatant);
  globalThis.game = { user: { isGM: false }, combat, settings: { get: () => setting } };
  globalThis.ui = { notifications: { warn: message => warnings.push(message) } };
});
const movement = (passed, recorded = 0, unrecorded = 0, pending = 0) => ({
  passed: Object.freeze({ distance: passed }),
  pending: Object.freeze({ distance: pending }),
  history: Object.freeze({ recorded: Object.freeze({ distance: recorded }),
    unrecorded: Object.freeze({ distance: unrecorded }) })
});
const allowed = (...args) => checkTokenMovement(...args) !== false;

test("soma arrastos e permite exatamente o restante: 7 + 5 = 12", () => {
  assert.equal(allowed(token, movement(7)), true);
  assert.equal(allowed(token, movement(5, 7)), true);
  assert.equal(allowed(token, movement(5.1, 7)), false);
  assert.match(warnings.at(-1), /restam 5 m de 12 m/);
});

test("recarregar mantém o consumo no histórico do documento, sem estado local", () => {
  const original = movement(1, 12);
  assert.equal(allowed(token, original), false);
  assert.equal(allowed(token, structuredClone(original)), false);
});

test("histórico não gravado também conta; trechos futuros são verificados ao executar", () => {
  assert.equal(allowed(token, movement(5, 6, 2)), false);
  assert.equal(allowed(token, movement(4, 0, 0, 20)), true);
  assert.equal(allowed(token, movement(20, 4)), false);
});

for (const type of ["character", "curse", "shikigami"]) {
  test(`usa a movimentação atual da ficha ${type}`, () => {
    token.actor.type = type;
    token.actor.system.movement = 15;
    assert.equal(allowed(token, movement(15)), true);
    assert.equal(allowed(token, movement(16)), false);
    token.actor.system.movement = 18;
    assert.equal(allowed(token, movement(16)), true);
  });
}

for (const variant of ["mestre", "desativado", "combate parado", "sem combate", "outra cena", "outro combate", "token visual", "sem ficha"]) {
  test(`movimento livre: ${variant}`, () => {
    if (variant === "mestre") game.user.isGM = true;
    if (variant === "desativado") setting = false;
    if (variant === "combate parado") combat.started = false;
    if (variant === "sem combate") token.combatant = null;
    if (variant === "outra cena") token.combatant.sceneId = "another";
    if (variant === "outro combate") game.combat = { started: true };
    if (variant === "token visual") token.actor.type = "token";
    if (variant === "sem ficha") token.actor = null;
    assert.equal(allowed(token, movement(1000)), true);
    assert.deepEqual(warnings, []);
  });
}

test("duas cópias da mesma Maldição não compartilham a distância gasta", () => {
  token.actor.type = "curse";
  const copy = Object.assign(new NexusMovementToken(), { parent: scene, actor: token.actor,
    combatant: { parent: combat, sceneId: scene.id } });
  assert.equal(allowed(token, movement(1, 12)), false);
  assert.equal(allowed(copy, movement(12)), true);
});

test("fora do turno mantém o saldo até começar o turno do próprio personagem", async () => {
  const other = { token: { history: 8 }, parent: combat };
  token.history = 12;
  combat.combatants.push(other);
  await combat._clearMovementHistoryOnStartTurn(other, { round: 1, turn: 1 });
  assert.equal(token.history, 12);
  assert.equal(other.token.history, 0);
  await combat._clearMovementHistoryOnStartTurn(token.combatant, { round: 2, turn: 0 });
  assert.equal(token.history, 0);
});

test("começar ou reiniciar combate limpa o histórico anterior de todos", async () => {
  token.history = 10;
  await combat._onStartRound({ round: 1 });
  assert.equal(token.history, 0);
  token.history = 9;
  await combat._onStartRound({ round: 2 });
  assert.equal(token.history, 9);
});

test("opção desligada conserva a limpeza padrão do Foundry", async () => {
  setting = false;
  const other = { token: { history: 8 }, parent: combat };
  token.history = 12;
  combat.combatants.push(other);
  await combat._clearMovementHistoryOnStartTurn(other, {});
  assert.equal(token.history, 0);
  assert.equal(other.token.history, 0);
});

test("reposicionar como mestre não grava consumo nem apaga o histórico anterior", () => {
  token.history = 7;
  assert.equal(token._shouldRecordMovementHistory(), true);
  game.user.isGM = true;
  assert.equal(token._shouldRecordMovementHistory(), false);
  assert.equal(token.history, 7);
  setting = false;
  assert.equal(token._shouldRecordMovementHistory(), true);
});

test("mestre conserva o comportamento nativo fora de combate ou em tokens visuais", () => {
  game.user.isGM = true;
  combat.started = false;
  assert.equal(token._shouldRecordMovementHistory(), false);
  combat.started = true;
  token.actor.type = "token";
  assert.equal(token._shouldRecordMovementHistory(), true);
});

test("zero é um limite válido; rotação e desfazer nativo não ficam presos", () => {
  token.actor.system.movement = 0;
  assert.equal(allowed(token, movement(0, 15)), true);
  assert.equal(allowed(token, movement(1)), false);
  assert.equal(allowed(token, movement(15, 15), { isUndo: true }), true);
});

test("Shikigami sem movimentação definida não recebe limite inventado", () => {
  token.actor.type = "shikigami";
  token.actor.system.movement = null;
  assert.equal(allowed(token, movement(100)), true);
});

test("preserva documentos e trajeto imutáveis e tolera erro de ponto flutuante", () => {
  const state = structuredClone(token.actor);
  const move = Object.freeze(movement(5.0000000001, 7));
  assert.equal(allowed(token, move), true);
  assert.deepEqual(token.actor, state);
  assert.equal(move.passed.distance, 5.0000000001);
});

test("medição inválida é rejeitada com aviso legível", () => {
  assert.equal(allowed(token, movement(NaN)), false);
  assert.equal(allowed(token, movement(3, Infinity)), false);
  assert.ok(warnings.every(message => !/NaN|Infinity/u.test(message)));
});

for (const [units, distance] of [["ft", 39.37007874], ["Pés", 39.37007874], ["cm", 1200], ["km", .012], ["yd", 13.12335958]]) {
  test(`converte a escala da cena de ${units} para o limite em metros`, () => {
    scene.grid.units = units;
    assert.equal(allowed(token, movement(distance)), true);
    assert.equal(allowed(token, movement(distance * 1.01)), false);
  });
}

test("registra opção da mesa e hook apenas uma vez", () => {
  const registered = [], hooks = [];
  const settings = new Map();
  game.settings.settings = settings;
  game.settings.register = (namespace, key, data) => {
    registered.push({ namespace, key, data });
    settings.set(`${namespace}.${key}`, data);
  };
  globalThis.Hooks = { on: (...args) => hooks.push(args) };
  registerTokenMovementLimits();
  registerTokenMovementLimits();
  assert.equal(registered.length, 1);
  assert.equal(registered[0].data.scope, "world");
  assert.equal(registered[0].data.default, true);
  assert.deepEqual(hooks, [["preMoveToken", checkTokenMovement]]);
});

const nativeRoot = process.env.FOUNDRY_APP_PATH || (process.env.LOCALAPPDATA &&
  path.join(process.env.LOCALAPPDATA, "Programs/Foundry Virtual Tabletop/resources/app"));
let native;
if (nativeRoot && fs.existsSync(path.join(nativeRoot, "common/server.mjs"))) {
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (specifier.startsWith("@common/")) specifier = pathToFileURL(path.join(nativeRoot, "common", specifier.slice(8))).href;
    return next(specifier, context);
  } });
  try { native = await import(pathToFileURL(path.join(nativeRoot, "common/server.mjs"))); }
  finally { hooks.deregister(); }
}

test("grade nativa: ir e voltar gasta a rota inteira, mesmo terminando na origem", { skip: !native }, () => {
  const grid = new native.grid.SquareGrid({ size: 100, distance: 1 });
  const measured = grid.measurePath([{ x: 50, y: 50 }, { x: 750, y: 50 }, { x: 50, y: 50 }]);
  assert.equal(measured.distance, 14);
  assert.equal(allowed(token, movement(measured.distance)), false);
});

test("grade nativa: reposicionamento não medido não cobra os metros do mestre", { skip: !native }, () => {
  const grid = new native.grid.SquareGrid({ size: 100, distance: 1 });
  const measured = grid.measurePath([{ x: 50, y: 50 }, { x: 750, y: 50 },
    { x: 3050, y: 50, measure: false }, { x: 3550, y: 50 }]);
  assert.equal(measured.distance, 12);
  assert.equal(allowed(token, movement(5, 7)), true);
});

test("grade nativa sem quadrados: distância fracionada não é arredondada por arrasto", { skip: !native }, () => {
  const grid = new native.grid.GridlessGrid({ size: 100, distance: 1 });
  const distance = grid.measurePath([{ x: 0, y: 0 }, { x: 73, y: 0 }]).distance;
  assert.equal(distance, .73);
  assert.equal(allowed(token, movement(distance, 11.5)), false);
});

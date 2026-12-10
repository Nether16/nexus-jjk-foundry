import assert from "node:assert/strict";
import test from "node:test";
import { NexusFormulaEngine } from "../module/formula-engine.mjs";

let moduleId = 0;

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

class Collection extends Map {
  find(predicate) { return [...this.values()].find(predicate); }
  filter(predicate) { return [...this.values()].filter(predicate); }
  [Symbol.iterator]() { return this.values(); }
}

async function setup(t, { userId = "gm", gmId = "gm" } = {}) {
  const originals = new Map(["game", "foundry", "Hooks", "fromUuid", "ui"].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });

  const hooks = new Map();
  const macros = new Collection();
  const documents = new Map();
  const deleted = [];
  const assigned = [];
  const errors = [];
  const warnings = [];
  t.mock.method(console, "error", (...args) => errors.push(args));

  const actor = { documentName: "Actor", type: "character", uuid: "Actor.hero", isOwner: true,
    items: new Collection() };
  const item = { documentName: "Item", type: "attack", id: "move", uuid: "Actor.hero.Item.move",
    name: "Golpe", img: "golpe.png", parent: actor };
  actor.items.set(item.id, item);
  documents.set(item.uuid, item);

  const user = { id: userId, isGM: userId === gmId, hotbar: {}, hasPermission: () => true,
    async assignHotbarMacro(macro, slot) {
      assigned.push({ macro, slot });
      if (environment.onAssign) await environment.onAssign(macro, slot);
      user.hotbar[slot] = macro.id;
    } };

  function macro(id, { uuid = item.uuid, author = userId, allowed = true, command, canExecute = true,
    type = "script" } = {}) {
    const flags = { "nexus-jjk": { movementUuid: uuid } };
    const document = { id, name: item.name, img: item.img, type, author, flags,
      command: command ?? `await game.nexus.rollMovement(${JSON.stringify(item.uuid)});`,
      isOwner: true, canExecute,
      getFlag: (scope, key) => flags[scope]?.[key],
      canUserModify: (_user, action) => action !== "delete" || allowed,
      async update(changes) { Object.assign(document, changes); },
      async delete() { await MacroClass.deleteDocuments([id]); } };
    macros.set(id, document);
    return document;
  }

  const MacroClass = {
    canUserCreate: () => true,
    async create(data) {
      if (environment.onCreate) await environment.onCreate(data);
      const created = macro("created", { uuid: data.flags["nexus-jjk"].movementUuid,
        author: data.author, command: data.command, type: data.type });
      created.ownership = data.ownership;
      return created;
    },
    async deleteDocuments(ids) {
      if (environment.onDelete) await environment.onDelete(ids);
      deleted.push(...ids);
      for (const id of ids) macros.delete(id);
    }
  };

  const environment = { actor, item, user, macros, documents, deleted, assigned, errors, warnings,
    macro, hooks, removeItem() { documents.delete(item.uuid); actor.items.delete(item.id); } };
  globalThis.game = { user, users: { activeGM: gmId ? { id: gmId } : null }, macros };
  globalThis.foundry = { documents: { Macro: { implementation: MacroClass } },
    utils: { escapeHTML: value => value } };
  globalThis.Hooks = { on: (name, callback) => hooks.set(name, callback) };
  globalThis.fromUuid = async uuid => documents.get(uuid) ?? null;
  globalThis.ui = { notifications: { warn: message => warnings.push(message),
    error: message => errors.push(message) } };

  const api = await import(`../module/movement-macros.mjs?test=${++moduleId}`);
  api.registerMovementMacros();
  return Object.assign(environment, { api, fireDelete: (deletedItem = item, initiatingUser = "player") =>
    hooks.get("deleteItem")(deletedItem, {}, initiatingUser) });
}

test("excluir movimento remove todas as macros vinculadas, preservando as demais", async t => {
  const env = await setup(t);
  env.macro("player-macro", { author: "player" });
  env.macro("offline-macro", { author: "offline-player" });
  env.macro("manual-same-command", { uuid: undefined });
  // Remover explicitamente a flag simula uma macro manual de mesmo comando/nome.
  delete env.macros.get("manual-same-command").flags["nexus-jjk"].movementUuid;
  env.macro("other-move", { uuid: "Actor.hero.Item.other" });
  env.removeItem();

  await env.fireDelete();

  assert.deepEqual(env.deleted.sort(), ["offline-macro", "player-macro"]);
  assert.deepEqual([...env.macros.keys()].sort(), ["manual-same-command", "other-move"]);
});

for (const type of ["curse", "shikigami"]) {
  test(`excluir movimento de ${type} também remove a macro`, async t => {
    const env = await setup(t);
    env.actor.type = type;
    env.macro("creature-macro");
    env.removeItem();
    await env.fireDelete();
    assert.deepEqual(env.deleted, ["creature-macro"]);
  });
}

test("itens de outros tipos, itens soltos e compêndios não apagam macros", async t => {
  const env = await setup(t);
  env.macro("keep");
  const invalidItems = [
    { ...env.item, type: "talent" },
    { ...env.item, parent: null },
    { ...env.item, parent: { ...env.actor, type: "npc" } },
    { ...env.item, parent: { ...env.actor, pack: "nexus.actors" } },
    { ...env.item, parent: { ...env.actor, compendium: {} } }
  ];
  for (const item of invalidItems) await env.fireDelete(item);
  assert.deepEqual(env.deleted, []);
  assert.equal(env.macros.has("keep"), true);
});

test("outro cliente não repete a limpeza executada pelo mestre ativo", async t => {
  const env = await setup(t, { userId: "player", gmId: "gm" });
  env.macro("keep");
  await env.fireDelete(env.item, "player");
  assert.deepEqual(env.deleted, []);
});

test("sem mestre, o solicitante limpa somente macros que pode excluir", async t => {
  const env = await setup(t, { userId: "player", gmId: null });
  env.macro("own");
  env.macro("not-owned", { author: "other", allowed: false });
  await env.fireDelete(env.item, "player");
  assert.deepEqual(env.deleted, ["own"]);
  assert.equal(env.macros.has("not-owned"), true);
});

test("sem mestre, outro jogador não executa a mesma exclusão", async t => {
  const env = await setup(t, { userId: "other", gmId: null });
  env.macro("keep");
  await env.fireDelete(env.item, "player");
  assert.deepEqual(env.deleted, []);
});

test("falha ao excluir macro é tratada sem rejeitar o hook", async t => {
  const env = await setup(t);
  env.macro("protected");
  env.onDelete = async () => { throw new Error("Servidor indisponível"); };
  await assert.doesNotReject(async () => env.fireDelete());
  assert.ok(env.errors.length > 0);
  assert.equal(env.macros.has("protected"), true);
  env.onDelete = undefined;
  await env.fireDelete();
  assert.deepEqual(env.deleted, ["protected"], "a fila continua após uma falha");
});

test("limpezas simultâneas no mesmo cliente não excluem duas vezes", async t => {
  const env = await setup(t);
  env.macro("linked");
  const started = deferred();
  const proceed = deferred();
  env.onDelete = async () => { started.resolve(); await proceed.promise; };
  const first = env.fireDelete();
  await started.promise;
  const second = env.fireDelete();
  proceed.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(env.deleted, ["linked"]);
});

test("exclusão concluída em outro cliente não gera erro ao repetir a requisição", async t => {
  const env = await setup(t);
  env.macro("linked");
  env.onDelete = async ids => {
    for (const id of ids) env.macros.delete(id);
    throw new Error("Macro já removida por outro cliente");
  };
  await env.fireDelete();
  assert.equal(env.macros.size, 0);
  assert.deepEqual(env.errors, []);
});

test("exclusão parcial em outro cliente tenta novamente somente as macros restantes", async t => {
  const env = await setup(t);
  env.macro("first");
  env.macro("second");
  const requests = [];
  env.onDelete = async ids => {
    requests.push([...ids]);
    if (requests.length === 1) {
      env.macros.delete("first");
      throw new Error("Uma macro já foi removida por outro cliente");
    }
  };
  await env.fireDelete();
  assert.deepEqual(requests, [["first", "second"], ["second"]]);
  assert.equal(env.macros.size, 0);
  assert.deepEqual(env.errors, []);
});

test("macro criada enquanto o movimento é apagado não fica órfã", async t => {
  const env = await setup(t, { userId: "player", gmId: "gm" });
  const started = deferred();
  const proceed = deferred();
  env.onCreate = async () => { started.resolve(); await proceed.promise; };
  const assigning = env.api.assignMovementMacro(env.item.uuid, 1);
  await started.promise;
  env.removeItem();
  const deleting = env.fireDelete(env.item, "player");
  proceed.resolve();
  await Promise.all([assigning, deleting]);
  assert.equal(env.macros.size, 0);
  assert.equal(env.assigned.length, 0);
  assert.equal(env.deleted.includes("created"), true);
});

test("exclusão durante gravação da barra também remove a macro", async t => {
  const env = await setup(t, { userId: "player", gmId: null });
  const started = deferred();
  const proceed = deferred();
  env.onAssign = async () => { started.resolve(); await proceed.promise; };
  const assigning = env.api.assignMovementMacro(env.item.uuid, 1);
  await started.promise;
  env.removeItem();
  const deleting = env.fireDelete(env.item, "player");
  proceed.resolve();
  await Promise.all([assigning, deleting]);
  assert.equal(env.macros.size, 0);
  assert.equal(env.deleted.includes("created"), true);
});

test("criação normal mantém a macro e atribui o atalho solicitado", async t => {
  const env = await setup(t, { userId: "player", gmId: null });
  const created = await env.api.assignMovementMacro(env.item.uuid, 12);
  assert.equal(created?.getFlag("nexus-jjk", "movementUuid"), env.item.uuid);
  assert.equal(env.user.hotbar[12], created.id);
  assert.deepEqual(env.deleted, []);
});

test("arrastar movimento de shikigami para a barra cria um atalho executável", async t => {
  const env = await setup(t, { userId: "player", gmId: null });
  env.actor.type = "shikigami";
  const handled = env.hooks.get("hotbarDrop")({}, {
    type: "Item", nexusMovement: true, uuid: env.item.uuid
  }, 12);
  assert.equal(handled, false, "o sistema trata o movimento sem criar a macro padrão do Foundry");
  // O hook agenda a operação e não retorna a promessa de atribuição.
  await new Promise(resolve => setImmediate(resolve));
  const created = env.macros.get(env.user.hotbar[12]);
  assert.equal(created?.getFlag("nexus-jjk", "movementUuid"), env.item.uuid);
  assert.equal(created?.command, `/nexus-movimento ${env.item.uuid}`);
  assert.deepEqual(env.warnings, []);
  assert.deepEqual(env.errors, []);
});

test("arrastar para a hotbar reutiliza macro compartilhada executável de outro autor", async t => {
  const env = await setup(t, { userId: "player" });
  const shared = env.macro("shared", { author: { id: "gm" } });
  shared.name = "Nome escolhido pelo mestre";
  env.user.hasPermission = () => false;

  const handled = env.hooks.get("hotbarDrop")({}, {
    type: "Item", nexusMovement: true, uuid: env.item.uuid
  }, 12);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(handled, false);
  assert.equal(env.user.hotbar[12], shared.id);
  assert.equal(shared.name, "Nome escolhido pelo mestre");
  assert.equal(env.macros.size, 1);
  assert.deepEqual(env.errors, []);
});

test("reutiliza uma chamada manual pelo UUID e ignora macros incompatíveis", async t => {
  const env = await setup(t, { userId: "player" });
  const other = "Actor.outro.Item.golpe";
  env.macro("private", { author: "other", canExecute: false });
  env.macro("other-movement", { command: `await game.nexus.rollMovement("${other}");` });
  env.macro("conflicting-flag", { uuid: other });
  env.macro("other-command", { command: `await game.nexus.rollMovement("${env.item.uuid}");\nconsole.log("extra");` });
  env.macro("unreachable", { command: `return\nawait game.nexus.rollMovement("${env.item.uuid}");` });
  const manual = env.macro("manual", { command: ` return await game.nexus.rollMovement( '${env.item.uuid}' ) ` });
  delete manual.flags["nexus-jjk"].movementUuid;
  manual.name = "Meu atalho";
  manual.img = "icone-manual.png";

  assert.equal(await env.api.assignMovementMacro(env.item.uuid, 12), manual);
  assert.equal(env.user.hotbar[12], manual.id);
  assert.equal(manual.name, "Meu atalho");
  assert.equal(manual.img, "icone-manual.png");
});

test("preserva o macro correto que já está no slot e prefere o próprio para outro slot", async t => {
  const env = await setup(t, { userId: "player" });
  const shared = env.macro("shared", { author: "other" });
  const own = env.macro("own");
  env.user.hotbar[12] = shared.id;
  env.item.name = "Golpe atualizado";

  assert.equal(await env.api.assignMovementMacro(env.item.uuid, 12), shared);
  assert.equal(await env.api.assignMovementMacro(env.item.uuid, 13), own);
  assert.equal(own.name, env.item.name);
  assert.equal(shared.name, "Golpe");
});

test("dois atalhos preparados juntos compartilham a mesma criação", async t => {
  const env = await setup(t, { userId: "player" });
  let creates = 0;
  env.onCreate = async () => { creates++; };

  const [first, second] = await Promise.all([
    env.api.assignMovementMacro(env.item.uuid, 12),
    env.api.assignMovementMacro(env.item.uuid, 13)
  ]);

  assert.equal(creates, 1);
  assert.equal(first, second);
  assert.equal(env.user.hotbar[12], env.user.hotbar[13]);
});

test("macro de shikigami resolve o movimento atual e usa a rolagem da ficha", async t => {
  const env = await setup(t);
  env.actor.type = "shikigami";
  const current = { ...env.item, name: "Movimento atualizado", system: { attack: "1d20 + @FOR", cost: "5" } };
  env.actor.items.set(current.id, current);
  env.documents.set(current.uuid, current);
  const result = { rolled: true };
  const roll = t.mock.method(NexusFormulaEngine, "rollItem", async () => result);

  assert.equal(await game.nexus.rollMovement(current.uuid), result);
  assert.equal(roll.mock.callCount(), 1);
  assert.deepEqual(roll.mock.calls[0].arguments, [env.actor, current]);
  assert.deepEqual(env.warnings, []);
  assert.deepEqual(env.errors, []);
});


test("jogador sem permissão de script cria atalho privado de chat", async t => {
  const env = await setup(t, { userId: "player" });
  env.user.hasPermission = () => false;
  const created = await env.api.assignMovementMacro(env.item.uuid, 4);
  assert.equal(created.type, "chat");
  assert.equal(created.command, `/nexus-movimento ${env.item.uuid}`);
  assert.deepEqual(created.ownership, { default: 0, player: 3 });
  assert.equal(env.user.hotbar[4], created.id);
  assert.deepEqual(env.errors, []);
});

test("repetir o arrasto reutiliza o atalho de chat do próprio jogador", async t => {
  const env = await setup(t, { userId: "player" });
  env.user.hasPermission = () => false;
  let creations = 0;
  env.onCreate = async () => { creations++; };
  const first = await env.api.assignMovementMacro(env.item.uuid, 1);
  const second = await env.api.assignMovementMacro(env.item.uuid, 2);
  assert.equal(first, second);
  assert.equal(creations, 1);
  assert.equal(env.macros.size, 1);
});

test("macro de script antiga e executável continua funcionando sem criar outra", async t => {
  const env = await setup(t, { userId: "player" });
  const existing = env.macro("old-script");
  env.user.hasPermission = () => false;
  assert.equal(await env.api.assignMovementMacro(env.item.uuid, 4), existing);
  assert.equal(env.macros.size, 1);
});

test("o atalho de chat usa o movimento atual pela mesma execução da ficha", async t => {
  const env = await setup(t, { userId: "player" });
  const current = { ...env.item, name: "Golpe atualizado", system: { cost: "EA: 10", effect: "Dano: ARMA" } };
  env.actor.items.set(current.id, current);
  env.documents.set(current.uuid, current);
  const roll = t.mock.method(NexusFormulaEngine, "rollItem", async () => ({ rolled: true }));
  const handled = env.hooks.get("chatMessage")({}, `/nexus-movimento ${current.uuid}`);
  assert.equal(handled, false, "o comando não é publicado como texto no chat");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(roll.mock.callCount(), 1);
  assert.deepEqual(roll.mock.calls[0].arguments, [env.actor, current]);
});

test("o comando não executa uma ficha que não pertence ao jogador", async t => {
  const env = await setup(t, { userId: "player" });
  env.actor.isOwner = false;
  const roll = t.mock.method(NexusFormulaEngine, "rollItem", async () => undefined);
  assert.equal(env.hooks.get("chatMessage")({}, `/nexus-movimento ${env.item.uuid}`), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(roll.mock.callCount(), 0);
  assert.match(env.warnings[0], /permissão|editar/u);
  assert.equal(env.assigned.length, 0);
});

for (const command of ["/nexus-movimento", "/nexus-movimento Actor.hero.Item.move;alert(1)",
  "/nexus-movimento https://example.com", "/nexus-movimento Actor.hero.Item.move outro"]) {
  test(`comando inválido não interpreta código nem executa movimento: ${command}`, async t => {
    const env = await setup(t, { userId: "player" });
    const roll = t.mock.method(NexusFormulaEngine, "rollItem", async () => undefined);
    assert.equal(env.hooks.get("chatMessage")({}, command), false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(roll.mock.callCount(), 0);
    assert.equal(env.warnings.length, 1);
  });
}

test("registra o comando no parser nativo antes da rejeição de comandos desconhecidos", async t => {
  const env = await setup(t, { userId: "player" });
  const registry = {};
  foundry.applications = { sidebar: { tabs: { ChatLog: { CHAT_COMMANDS: registry } } } };
  env.api.registerMovementMacros();
  const command = `/nexus-movimento ${env.item.uuid}`;
  const definition = registry.nexusMovement;
  const roll = t.mock.method(NexusFormulaEngine, "rollItem", async () => ({ rolled: true }));
  assert.equal(definition.fn("nexusMovement", command.match(definition.rgx)), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(roll.mock.callCount(), 1);
});

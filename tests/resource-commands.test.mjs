import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { adjustResource, registerResourceCommands } from "../module/resource-commands.mjs";

let environment;
const hooks = new Map();
const nextTick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  hooks.clear();
  environment = { updates: [], infos: [], warnings: [], errors: [], messages: [] };
  globalThis.game = { user: { id: "player", isGM: false, character: null }, actors: new Map() };
  globalThis.canvas = { tokens: { controlled: [] } };
  globalThis.CONFIG = { ui: {} };
  globalThis.foundry = { applications: {} };
  globalThis.Hooks = { on: (name, fn) => hooks.set(name, fn) };
  globalThis.ui = { notifications: {
    info: value => environment.infos.push(value),
    warn: value => environment.warnings.push(value),
    error: value => environment.errors.push(value)
  } };
  globalThis.ChatMessage = {
    getSpeaker: () => ({ actor: game.user.character?.id }),
    getSpeakerActor: speaker => game.actors.get(speaker.actor),
    async create(data) { environment.messages.push(data); return data; }
  };
});

function actor(id = "hero", { type = "character", hp = 100, hpMax = 150,
  ea = 60, eaMax = 150, owner = true, canUpdate = true, ...extra } = {}) {
  const current = { id, uuid: `Actor.${id}`, name: `Personagem ${id}`, type, isOwner: owner,
    system: { hp: { value: hp, max: hpMax }, ea: { value: ea, max: eaMax } },
    canUserModify: () => canUpdate, ...extra,
    async update(changes) {
      if (this.beforeUpdate) await this.beforeUpdate(changes);
      if (this.failure === "throw") throw new Error("Falha ao gravar recurso");
      if (this.failure === "cancel") return null;
      environment.updates.push({ id: this.id, changes: structuredClone(changes) });
      for (const [key, value] of Object.entries(changes)) {
        if (key === "system.hp.value") this.system.hp.value = value;
        if (key === "system.ea.value") this.system.ea.value = value;
      }
      return this;
    }
  };
  if (type === "shikigami") delete current.system.ea;
  game.actors.set(id, current);
  return current;
}

function nativeCommands() {
  const commands = {};
  foundry.applications.sidebar = { tabs: { ChatLog: { CHAT_COMMANDS: commands } } };
  registerResourceCommands();
  return commands;
}

function dispatch(commands, text) {
  const command = commands.nexusResources;
  const match = text.match(command.rgx);
  assert.ok(match, `O comando não reconheceu ${text}`);
  return command.fn("nexusResources", match);
}

for (const resource of ["hp", "ea"]) {
  test(`${resource}: soma e subtrai somente a reserva escolhida`, async () => {
    const current = actor();
    const before = current.system[resource].value;
    const positive = await adjustResource(current, resource, 32);
    assert.equal(current.system[resource].value, before + 32);
    assert.equal(positive.actor, current);
    assert.equal(positive.resource, resource);
    assert.equal(positive.requested, 32);
    assert.equal(positive.applied, 32);
    assert.equal(positive.before, before);
    assert.equal(positive.value, before + 32);
    assert.equal(positive.max, 150);
    await adjustResource(current, resource, -25);
    assert.equal(current.system[resource].value, before + 7);
    assert.equal(current.system[resource === "hp" ? "ea" : "hp"].value, resource === "hp" ? 60 : 100);
    assert.deepEqual(environment.updates.map(row => row.changes), [
      { [`system.${resource}.value`]: before + 32 }, { [`system.${resource}.value`]: before + 7 }
    ]);
  });

  test(`${resource}: limita o saldo entre zero e o máximo e relata a alteração real`, async () => {
    const current = actor();
    const healed = await adjustResource(current, resource, 999);
    assert.equal(healed.value, 150);
    assert.equal(healed.applied, 150 - healed.before);
    const depleted = await adjustResource(current, resource, -999);
    assert.equal(depleted.value, 0);
    assert.equal(depleted.applied, -150);
    assert.equal(current.system[resource].max, 150);
  });
}

test("ajuste zero e recuperação no máximo não gravam a ficha novamente", async () => {
  const current = actor();
  await adjustResource(current, "hp", 0);
  current.system.hp.value = current.system.hp.max;
  const result = await adjustResource(current, "hp", 50);
  assert.equal(result.value, 150);
  assert.equal(result.applied, 0);
  assert.deepEqual(environment.updates, []);
});

test("recursos, quantidades e tipos de ficha inválidos não são alterados", async () => {
  const current = actor();
  for (const delta of [NaN, Infinity, -Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(adjustResource(current, "hp", delta));
  }
  await assert.rejects(adjustResource(current, "mp", 1));
  await assert.rejects(adjustResource(actor("token", { type: "token" }), "hp", 1));
  assert.deepEqual(environment.updates, []);
});

test("saldo ou máximo inválido é recusado sem produzir NaN na ficha", async () => {
  for (const invalid of [NaN, Infinity, -1]) {
    const current = actor();
    current.system.hp.max = invalid;
    await assert.rejects(adjustResource(current, "hp", 1));
  }
  const current = actor();
  current.system.hp.value = NaN;
  await assert.rejects(adjustResource(current, "hp", 1));
  assert.deepEqual(environment.updates, []);
});

test("dono e permissão de atualização são exigidos antes de gravar", async () => {
  await assert.rejects(adjustResource(actor("foreign", { owner: false }), "hp", -5));
  await assert.rejects(adjustResource(actor("denied", { canUpdate: false }), "ea", 5));
  assert.deepEqual(environment.updates, []);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de atualização (${failure}) não confirma o ajuste`, async () => {
    const current = actor();
    current.failure = failure;
    await assert.rejects(adjustResource(current, "hp", -10));
    assert.equal(current.system.hp.value, 100);
    assert.deepEqual(environment.updates, []);
  });
}

test("ajustes rápidos aguardam o saldo anterior e não perdem alterações", async () => {
  const current = actor();
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  current.beforeUpdate = async () => {
    current.beforeUpdate = null;
    entered();
    await new Promise(resolve => { release = resolve; });
  };
  const first = adjustResource(current, "hp", -20);
  await started;
  const second = adjustResource(current, "hp", 32);
  await nextTick();
  assert.deepEqual(environment.updates, []);
  release();
  await Promise.all([first, second]);
  assert.equal(current.system.hp.value, 112);
  assert.deepEqual(environment.updates.map(row => row.changes), [
    { "system.hp.value": 80 }, { "system.hp.value": 112 }
  ]);
});

test("perda de edição durante a fila bloqueia o ajuste ainda não iniciado", async () => {
  const current = actor();
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  current.beforeUpdate = async () => {
    current.beforeUpdate = null;
    entered();
    await new Promise(resolve => { release = resolve; });
  };
  const first = adjustResource(current, "hp", -10);
  await started;
  const second = adjustResource(current, "hp", 20);
  const rejected = assert.rejects(second);
  await nextTick();
  current.isOwner = false;
  release();
  await first;
  await rejected;
  assert.equal(current.system.hp.value, 90);
  assert.equal(environment.updates.length, 1);
});

test("HP do Shikigami é próprio e sua EA pertence ao invocador vinculado", async () => {
  const invoker = actor("master", { ea: 50 });
  const summon = actor("summon", { type: "shikigami", hp: 50 });
  summon.system.invokerId = invoker.id;
  const hp = await adjustResource(summon, "hp", -10);
  const ea = await adjustResource(summon, "ea", -20);
  assert.equal(hp.actor, summon);
  assert.equal(ea.actor, invoker);
  assert.equal(summon.system.hp.value, 40);
  assert.equal(invoker.system.ea.value, 30);
  assert.equal(invoker.system.hp.value, 100);
  assert.equal("ea" in summon.system, false);
});

test("EA do Shikigami exige vínculo válido e edição das duas fichas", async () => {
  const summon = actor("summon", { type: "shikigami" });
  await assert.rejects(adjustResource(summon, "ea", 5));
  const invoker = actor("master", { owner: false });
  summon.system.invokerId = invoker.id;
  await assert.rejects(adjustResource(summon, "ea", 5));
  invoker.isOwner = true;
  summon.isOwner = false;
  await assert.rejects(adjustResource(summon, "ea", 5));
  assert.deepEqual(environment.updates, []);
});

test("EA do jogador e do Shikigami usam a mesma fila", async () => {
  const invoker = actor("master", { ea: 50 });
  const summon = actor("summon", { type: "shikigami" });
  summon.system.invokerId = invoker.id;
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  invoker.beforeUpdate = async () => {
    invoker.beforeUpdate = null;
    entered();
    await new Promise(resolve => { release = resolve; });
  };
  const first = adjustResource(invoker, "ea", -20);
  await started;
  const second = adjustResource(summon, "ea", -20);
  release();
  await Promise.all([first, second]);
  assert.equal(invoker.system.ea.value, 10);
  assert.equal(environment.updates.length, 2);
});

test("trocar invocador enquanto aguarda a fila não altera o vínculo novo", async () => {
  const invoker = actor("master", { ea: 50 });
  const other = actor("other", { ea: 80 });
  const summon = actor("summon", { type: "shikigami" });
  summon.system.invokerId = invoker.id;
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  invoker.beforeUpdate = async () => {
    invoker.beforeUpdate = null;
    entered();
    await new Promise(resolve => { release = resolve; });
  };
  const first = adjustResource(invoker, "ea", -10);
  await started;
  const second = adjustResource(summon, "ea", 5);
  const rejected = assert.rejects(second);
  summon.system.invokerId = other.id;
  release();
  await first;
  await rejected;
  assert.equal(invoker.system.ea.value, 40);
  assert.equal(other.system.ea.value, 80);
});

test("registro nativo e customizado preserva /xp e rolagens e evita fallback duplicado", () => {
  const roll = { rgx: /^\/r /u, fn() {} };
  const xp = { rgx: /^\/xp /u, fn() {} };
  const native = { roll, nexusSessionXP: xp };
  const custom = { roll, nexusSessionXP: xp };
  foundry.applications.sidebar = { tabs: { ChatLog: { CHAT_COMMANDS: native } } };
  CONFIG.ui.chat = { CHAT_COMMANDS: custom };
  registerResourceCommands();
  registerResourceCommands();
  assert.equal(hooks.has("chatMessage"), false);
  assert.ok(native.nexusResources && custom.nexusResources);
  assert.equal(native.roll, roll);
  assert.equal(custom.nexusSessionXP, xp);
  assert.equal(Object.keys(native).filter(key => key === "nexusResources").length, 1);
  assert.equal(native.nexusResources.rgx.test("/r 1d20"), false);
  assert.equal(native.nexusResources.rgx.test("/xp 50"), false);
  assert.equal(native.nexusResources.rgx.test("/hpextra +2"), false);
  assert.equal(native.nexusResources.rgx.test("/eaalgo +2"), false);
});

test("/hp e /ea ajustam a ficha atribuída com sinal obrigatório e confirmação privada", async () => {
  const current = actor();
  game.user.character = current;
  const commands = nativeCommands();
  assert.equal(dispatch(commands, "/hp -93"), false);
  await nextTick();
  assert.equal(current.system.hp.value, 7);
  assert.equal(dispatch(commands, "/hp +32"), false);
  await nextTick();
  assert.equal(current.system.hp.value, 39);
  assert.equal(dispatch(commands, "/EA +34"), false);
  await nextTick();
  assert.equal(current.system.ea.value, 94);
  assert.equal(environment.infos.length, 3);
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.warnings, []);
  assert.deepEqual(environment.errors, []);
});

test("token selecionado tem prioridade sobre a ficha atribuída, inclusive ator sintético", async () => {
  const assigned = actor("assigned");
  const synthetic = actor("synthetic", { isToken: true });
  synthetic.uuid = "Scene.scene.Token.token.Actor.synthetic";
  game.user.character = assigned;
  canvas.tokens.controlled = [{ actor: synthetic }];
  const commands = nativeCommands();
  dispatch(commands, "/hp -10");
  await nextTick();
  assert.equal(synthetic.system.hp.value, 90);
  assert.equal(assigned.system.hp.value, 100);
});

test("múltiplos tokens, token sem ator e alvo sem edição não usam a ficha atribuída como fallback", async () => {
  const assigned = actor("assigned");
  game.user.character = assigned;
  const commands = nativeCommands();
  for (const controlled of [[{ actor: assigned }, { actor: assigned }], [{}], [{ actor: actor("foreign", { owner: false }) }]]) {
    canvas.tokens.controlled = controlled;
    dispatch(commands, "/hp -10");
    await nextTick();
  }
  assert.equal(assigned.system.hp.value, 100);
  assert.equal(environment.warnings.length, 3);
  assert.deepEqual(environment.updates, []);
});

test("ausência de token e personagem atribuído informa o alvo necessário", async () => {
  const commands = nativeCommands();
  dispatch(commands, "/hp -10");
  await nextTick();
  assert.equal(environment.warnings.length, 1);
  assert.deepEqual(environment.updates, []);
});

test("argumentos malformados são interceptados sem ajuste nem postagem no chat", async () => {
  game.user.character = actor();
  const commands = nativeCommands();
  const invalid = ["/hp", "/hp 10", "/ea abc", "/hp +1.5", "/ea +1 extra", "/hp -Infinity", "/hp +9007199254740992"];
  for (const value of invalid) {
    assert.equal(dispatch(commands, value), false);
    await nextTick();
  }
  assert.equal(environment.warnings.length, invalid.length);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
});

test("confirmação usa o saldo limitado e o nome do invocador ao ajustar EA do Shikigami", async () => {
  const invoker = actor("master", { ea: 145 });
  const summon = actor("summon", { type: "shikigami" });
  summon.system.invokerId = invoker.id;
  canvas.tokens.controlled = [{ actor: summon }];
  const commands = nativeCommands();
  dispatch(commands, "/ea +34");
  await nextTick();
  assert.equal(invoker.system.ea.value, 150);
  assert.match(environment.infos[0], /Personagem master/u);
  assert.match(environment.infos[0], /150\s*\/\s*150/u);
  assert.equal("ea" in summon.system, false);
});

test("falha de gravação do comando usa erro, sem confirmação de sucesso", async t => {
  t.mock.method(console, "error", () => {});
  const current = actor();
  current.failure = "throw";
  game.user.character = current;
  const commands = nativeCommands();
  dispatch(commands, "/hp -10");
  await nextTick();
  assert.equal(environment.errors.length, 1);
  assert.deepEqual(environment.infos, []);
  assert.equal(current.system.hp.value, 100);
});

test("fallback de chat antigo trata HP/EA sem interceptar mensagens ou comandos alheios", async () => {
  const current = actor();
  game.user.character = current;
  registerResourceCommands();
  const handler = hooks.get("chatMessage");
  assert.equal(typeof handler, "function");
  assert.equal(handler({}, "/hp -93"), false);
  await nextTick();
  assert.equal(current.system.hp.value, 7);
  assert.equal(handler({}, "/ea +34"), false);
  await nextTick();
  assert.equal(current.system.ea.value, 94);
  assert.equal(handler({}, "/xp 50"), undefined);
  assert.equal(handler({}, "/r 1d20"), undefined);
  assert.equal(handler({}, "Mensagem normal"), undefined);
});

test("fallback aceita parágrafo simples do chat rico sem executar comandos citados em HTML", async () => {
  const current = actor();
  game.user.character = current;
  registerResourceCommands();
  const handler = hooks.get("chatMessage");
  assert.equal(handler({}, "<p>/hp +32</p>"), false);
  await nextTick();
  assert.equal(current.system.hp.value, 132);
  for (const message of [
    "<p><code>/hp -93</code></p>",
    "<blockquote>/hp -93</blockquote>",
    "<p>Exemplo: /hp -93</p>",
    "<p>/hp -93</p><p>Texto adicional</p>"
  ]) assert.equal(handler({}, message), undefined);
  await nextTick();
  assert.equal(current.system.hp.value, 132);
  assert.equal(environment.updates.length, 1);
  assert.deepEqual(environment.messages, []);
});

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

// Os stubs representam apenas os serviços do Foundry usados pelas regras abaixo.
class Field {
  constructor(options = {}) { this.options = options; }
}
class SchemaField extends Field {
  constructor(fields, options = {}) { super(options); this.fields = fields; }
}
function initialData(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key,
    field instanceof SchemaField ? initialData(field.fields) : structuredClone(field.options.initial)]));
}
class TypeDataModel {
  constructor(data = {}) { Object.assign(this, initialData(this.constructor.defineSchema()), data); }
  prepareDerivedData() {}
}
class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  filter(predicate) { return [...this.values()].filter(predicate); }
  find(predicate) { return [...this.values()].find(predicate); }
  get contents() { return [...this.values()]; }
}
class BaseActor {
  constructor(data = {}) {
    Object.assign(this, { documentName: "Actor", id: "summon", uuid: "Actor.summon", isOwner: true,
      items: new Collection(), system: {}, ...data });
    this._source = structuredClone({ type: this.type, system: this.system });
    this.prototypeToken = { _source: {}, texture: {}, updateSource() {} };
    Object.defineProperty(this.system, "parent", { value: this, configurable: true });
  }
  async _preCreate() { return true; }
  async _preUpdate() { return true; }
  getRollData() { return structuredClone(this.system); }
  prepareData() {
    this.prepareCount = (this.prepareCount ?? 0) + 1;
    this.system.prepareDerivedData?.();
  }
}

globalThis.Actor = BaseActor;
globalThis.Item = class {};
globalThis.foundry = {
  abstract: { TypeDataModel },
  data: { fields: { BooleanField: Field, FilePathField: Field, HTMLField: Field,
    NumberField: Field, SchemaField, StringField: Field } },
  utils: { getProperty: (object, path) => path.split(".").reduce((value, key) => value?.[key], object) }
};

const { NexusCharacterData, NexusShikigamiData } = await import("../module/data-models.mjs");
const { NexusActor } = await import("../module/documents.mjs");
const { NexusFormulaEngine } = await import("../module/formula-engine.mjs");
const { rollMovement } = await import("../module/movement-macros.mjs");
const { adjustResource } = await import("../module/resource-commands.mjs");
const { getShikigamiInvoker, getShikigamiReference, registerShikigamiReferenceSync } = await import("../module/shikigami.mjs");

let environment;
beforeEach(() => {
  environment = { warnings: [], errors: [], messages: [], updates: [], rolls: [], prompts: [],
    confirmations: [], confirmationValues: [] };
  globalThis.game = { user: { id: "gm", isGM: true }, actors: new Collection(),
    settings: { get: () => "public" } };
  globalThis.ui = { notifications: {
    warn: message => environment.warnings.push(message), error: message => environment.errors.push(message)
  } };
  globalThis.ChatMessage = {
    getSpeaker: ({ actor }) => ({ actor: actor.id }),
    async create(message) { environment.messages.push(message); return message; }
  };
  globalThis.Roll = class {
    static CHAT_TEMPLATE = "templates/dice/roll.hbs";
    constructor(formula) { this.formula = formula; environment.rolls.push(formula); }
    static safeEval(formula) {
      formula = formula.replace(/\bfloor\(/gu, "Math.floor(");
      if (!/^[\d\s.+*/()%-]+$/u.test(formula.replace(/Math\.floor/gu, ""))) throw new Error("Expressão de teste inválida");
      return Function(`"use strict"; return (${formula});`)();
    }
    async evaluate() { this.total = Roll.safeEval(this.formula.replace(/1d20/giu, "10")); return this; }
    async _prepareChatRenderContext() { return { formula: this.formula, total: this.total, tooltip: "" }; }
  };
  foundry.applications = { api: { DialogV2: {
    async input(options) { environment.prompts.push(options); return { value: "1" }; },
    async confirm(options) {
      environment.confirmations.push(options);
      const answer = environment.confirmationValues.length ? environment.confirmationValues.shift() : false;
      return typeof answer === "function" ? answer(options) : answer;
    }
  } }, handlebars: { async renderTemplate(_template, context) { return `<span>${context.total}</span>`; } } };
});

const gm = { id: "gm", isGM: true };
const player = { id: "player", isGM: false };
function shikigami(data = {}) {
  const system = new NexusShikigamiData();
  const actor = new NexusActor({ type: "shikigami", system, ...data });
  actor.prepareData();
  return actor;
}
function invoker(id = "master", attributes = {}, level = 1) {
  const actor = new NexusActor({ id, uuid: `Actor.${id}`, name: `Invocador ${id}`, type: "character",
    system: { level, attributes: { jujutsu: 4, fdv: 3, inteligencia: 2, ...attributes }, ea: { value: 100 } } });
  game.actors.set(id, actor);
  return actor;
}
function trackedUpdate(actor) {
  actor.update = async changes => {
    environment.updates.push({ actor, changes });
    if ("system.ea.value" in changes) actor.system.ea.value = changes["system.ea.value"];
    if ("system.hp.value" in changes) actor.system.hp.value = changes["system.hp.value"];
    return actor;
  };
}

test("shikigami começa sem vínculo e deslocamento, com somente quatro atributos físicos", () => {
  const actor = shikigami();
  assert.deepEqual(Object.keys(actor.system.attributes), ["forca", "destreza", "agilidade", "vigor"]);
  assert.equal(actor.system.invokerId, "");
  assert.equal(actor.system.movement, null);
  assert.equal(actor.system.level, null, "sem invocador não há nível conhecido");
  for (const key of ["xp", "ea", "origin", "attributePoints", "attributeMax"]) {
    assert.equal(key in actor.system, false, `${key} não pertence às regras do shikigami`);
  }
  const movement = NexusShikigamiData.defineSchema().movement.options;
  assert.equal(movement.nullable, true);
  assert.notEqual(movement.persisted, false, "o deslocamento informado deve sobreviver ao recarregamento");
  assert.equal(NexusShikigamiData.defineSchema().level.options.persisted, false,
    "o nível é uma referência calculada, sem valor próprio salvo");
});

test("HP do shikigami segue nível do invocador e constituição sem cura automática", () => {
  const actor = shikigami();
  assert.equal(actor.system.hp.value, 50);
  assert.equal(actor.system.hp.max, 50);
  actor.system.attributes.vigor = 3;
  actor.prepareData();
  assert.equal(actor.system.hp.max, 125, "constituição acrescenta 25 HP por ponto mesmo sem invocador");
  assert.equal(actor.system.hp.value, 50);
  const master = invoker();
  actor.system.invokerId = master.id;
  actor.prepareData();
  assert.equal(actor.system.level, 1);
  assert.equal(actor.system.hp.max, 125);
  master.system.level = 2;
  actor.prepareData();
  assert.equal(actor.system.level, 2);
  assert.equal(actor.system.hp.max, 150);
  assert.equal(actor.system.hp.value, 50, "subir o máximo não cura o shikigami");
  master.system.level = 5;
  actor.prepareData();
  assert.equal(actor.system.level, 5);
  assert.equal(actor.system.hp.max, 225);
  assert.equal(actor.system.hp.value, 50);
  actor.system.hp.value = 220;
  actor.system.attributes.vigor = 1;
  actor.prepareData();
  assert.equal(actor.system.hp.max, 175);
  assert.equal(actor.system.hp.value, 175, "reduzir constituição limita a vida ao novo máximo");
  actor.system.attributes.vigor = 4;
  actor.prepareData();
  assert.equal(actor.system.hp.max, 250);
  assert.equal(actor.system.hp.value, 175, "aumentar constituição não recupera vida");
  master.system.level = 1;
  actor.prepareData();
  assert.equal(actor.system.hp.max, 150);
  assert.equal(actor.system.hp.value, 150, "reduzir nível limita a vida ao novo máximo");
  actor.system.attributes.vigor = 0;
  actor.prepareData();
  assert.equal(actor.system.hp.max, 50);
  assert.equal(actor.system.hp.value, 50);
});

test("trocar ou remover o invocador recalcula nível e máximo sem aumentar a vida atual", () => {
  const first = invoker("first", {}, 4);
  const second = invoker("second", {}, 2);
  const actor = shikigami();
  actor.system.hp.value = 35;
  actor.system.invokerId = first.id;
  actor.prepareData();
  assert.equal(actor.system.level, 4);
  assert.equal(actor.system.hp.max, 125);
  assert.equal(actor.system.hp.value, 35);
  actor.system.level = 99;
  actor.prepareData();
  assert.equal(actor.system.level, 4, "um nível próprio informado é substituído pelo do invocador");
  actor.system.invokerId = second.id;
  actor.prepareData();
  assert.equal(actor.system.level, 2);
  assert.equal(actor.system.hp.max, 75);
  assert.equal(actor.system.hp.value, 35);
  actor.system.invokerId = "";
  actor.prepareData();
  assert.equal(actor.system.level, null);
  assert.equal(actor.system.hp.max, 50);
  assert.equal(actor.system.hp.value, 35);
});

test("deslocamento manual persiste ao recalcular atributos e nível", () => {
  const actor = shikigami();
  const master = invoker("master", {}, 4);
  actor.system.invokerId = master.id;
  actor.system.movement = 12.5;
  actor.system.attributes.agilidade = 40;
  actor.prepareData();
  assert.equal(actor.system.movement, 12.5);
  actor.system.movement = null;
  actor.prepareData();
  assert.equal(actor.system.movement, null, "nenhuma base é aplicada ao campo vazio");
});

test("atributos físicos do shikigami aceitam valores acima do teto de personagem", async () => {
  const actor = shikigami();
  assert.notEqual(await actor._preUpdate({ "system.attributes.forca": 40 }, {}, player), false);
  assert.notEqual(await actor._preUpdate({ system: { attributes: { destreza: 32, agilidade: 25, vigor: 30 } } }, {}, player), false);
  assert.deepEqual(environment.warnings, []);
  for (const value of [-1, 2.5, "", "inválido"]) {
    assert.equal(await actor._preUpdate({ "system.attributes.forca": value }, {}, player), false);
  }
});

test("dados de rolagem do shikigami oferecem DEX e CONS sem depender de campos de personagem", () => {
  const actor = shikigami();
  Object.assign(actor.system.attributes, { forca: 8, destreza: 6, agilidade: 4, vigor: 10 });
  const data = actor.getRollData();
  assert.equal(data.FOR, 8);
  assert.equal(data.DEX, 6);
  assert.equal(data.AGI, 4);
  assert.equal(data.CONS, 10);
  assert.equal(data.HP, 50);
  assert.equal("EA" in data, false);
});

test("deslocamento vazio ou decimal é aceito e esquema impede deslocamento negativo", async () => {
  const actor = shikigami();
  for (const movement of [null, 0, 12.5]) {
    assert.notEqual(await actor._preUpdate({ "system.movement": movement }, {}, player), false);
  }
  const field = NexusShikigamiData.defineSchema().movement.options;
  assert.equal(field.min, 0);
  assert.notEqual(field.integer, true, "o esquema deve preservar distâncias fracionadas");
});

test("somente mestre pode atribuir ou remover o invocador, inclusive por update direto", async () => {
  const master = invoker();
  const actor = shikigami();
  assert.equal(await actor._preUpdate({ "system.invokerId": master.id }, {}, player), false);
  assert.equal(await actor._preUpdate({ system: { invokerId: master.id } }, {}, player), false);
  actor.system.invokerId = master.id;
  assert.equal(await actor._preUpdate({ "system.invokerId": "" }, {}, player), false);
  assert.equal(await actor._preUpdate({ "system.-=invokerId": null }, {}, player), false);
  assert.equal(await actor._preUpdate({ system: { "-=invokerId": null } }, {}, player), false);
  assert.equal(await actor._preUpdate({ "-=system": null }, {}, player), false);
  assert.equal(await actor._preUpdate({ system: null }, {}, player), false);
  assert.notEqual(await actor._preUpdate({ "system.invokerId": master.id }, {}, gm), false);
  assert.notEqual(await actor._preUpdate({ "system.invokerId": "" }, {}, gm), false);
});

test("criação de shikigami com invocador também exige mestre", async () => {
  const master = invoker();
  const actor = shikigami();
  const data = { type: "shikigami", system: { invokerId: master.id } };
  assert.equal(await actor._preCreate(data, {}, player), false);
  assert.notEqual(await actor._preCreate(data, {}, gm), false);
  assert.notEqual(await actor._preCreate({ type: "shikigami", system: { invokerId: "" } }, {}, player), false);
  actor.system.invokerId = master.id;
  assert.equal(await actor._preCreate({ type: "shikigami" }, {}, player), false,
    "o documento já preenchido não pode contornar a permissão omitindo o campo no payload");
});

test("vínculo aceita somente um personagem existente no mundo", async () => {
  const actor = shikigami();
  invoker();
  game.actors.set("curse", { id: "curse", type: "curse" });
  game.actors.set("summon", actor);
  for (const id of ["missing", "curse", "summon"]) {
    assert.equal(await actor._preUpdate({ "system.invokerId": id }, {}, gm), false);
    assert.equal(await actor._preCreate({ type: "shikigami", system: { invokerId: id } }, {}, gm), false);
  }
  assert.notEqual(await actor._preUpdate({ "system.invokerId": "master" }, {}, gm), false);
});

test("referências usam o invocador atual e ficam vazias sem vínculo válido", () => {
  const first = invoker();
  const second = invoker("other", { jujutsu: 7, fdv: 5, inteligencia: 4 });
  const actor = shikigami();
  assert.equal(getShikigamiInvoker(actor), null);
  assert.equal(getShikigamiReference(actor), null);
  actor.system.invokerId = first.id;
  assert.equal(getShikigamiInvoker(actor), first);
  assert.deepEqual(getShikigamiReference(actor), { invoker: first, occultism: 9, maxDistance: 4 });
  Object.assign(actor.system.attributes, { forca: 20, destreza: 15, agilidade: 12, vigor: 18 });
  assert.equal(getShikigamiReference(actor).occultism, 9,
    "Perícia Ocultista mostra o total do invocador, sem descontar atributos distribuídos");
  first.system.attributes.jujutsu = 6;
  assert.deepEqual(getShikigamiReference(actor), { invoker: first, occultism: 11, maxDistance: 6 });
  actor.system.invokerId = second.id;
  assert.deepEqual(getShikigamiReference(actor), { invoker: second, occultism: 16, maxDistance: 7 });
  game.actors.delete(second.id);
  assert.equal(getShikigamiReference(actor), null);
  game.actors.set(second.id, { ...second, type: "curse" });
  assert.equal(getShikigamiReference(actor), null);
});

test("mudanças no invocador atualizam apenas fichas vinculadas abertas, inclusive tokens", async () => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, callback) => hooks.set(name, callback),
    once: (name, callback) => hooks.set(name, callback) };
  registerShikigamiReferenceSync();
  const master = invoker();
  const rendered = [];
  const linked = shikigami({ id: "linked" });
  linked.system.invokerId = master.id;
  linked.system.hp.value = 40;
  linked.apps = {
    opened: { rendered: true, render: () => rendered.push({ id: "world", level: linked.system.level,
      max: linked.system.hp.max, value: linked.system.hp.value }) },
    closed: { rendered: false, render: () => rendered.push("closed") }
  };
  const unrelated = shikigami({ id: "unrelated" });
  unrelated.system.invokerId = "other";
  unrelated.apps = { opened: { rendered: true, render: () => rendered.push("unrelated") } };
  const synthetic = shikigami({ id: "synthetic", isToken: true });
  synthetic.system.invokerId = master.id;
  synthetic.system.hp.value = 30;
  synthetic.apps = { opened: { rendered: true, render: () => rendered.push({ id: "token",
    level: synthetic.system.level, max: synthetic.system.hp.max, value: synthetic.system.hp.value }) } };
  game.actors.set(linked.id, linked);
  game.actors.set(unrelated.id, unrelated);
  game.scenes = [{ tokens: [{ actor: synthetic }, { actor: linked }] }];

  // Foundry pode repor os dados persistidos antes de calcular os derivados.
  // A vida efetiva anterior precisa sobreviver a essa preparação de referência.
  const prepareLinked = linked.prepareData.bind(linked);
  linked.prepareData = () => { linked.system.hp.value = 50; prepareLinked(); };

  linked.prepareCount = synthetic.prepareCount = unrelated.prepareCount = 0;
  master.system.level = 2;
  await hooks.get("updateActor")(master, { "system.level": 2 });
  assert.deepEqual(rendered.sort((a, b) => a.id.localeCompare(b.id)), [
    { id: "token", level: 2, max: 75, value: 30 }, { id: "world", level: 2, max: 75, value: 40 }
  ], "os dados devem ser recalculados antes de renderizar");
  assert.equal(linked.prepareCount, 1, "ator presente no mundo e numa cena é preparado uma vez");
  assert.equal(synthetic.prepareCount, 1);
  assert.equal(unrelated.prepareCount, 0);
  rendered.length = 0;
  game.actors.delete(master.id);
  await hooks.get("deleteActor")(master);
  assert.deepEqual(rendered.sort((a, b) => a.id.localeCompare(b.id)), [
    { id: "token", level: null, max: 50, value: 30 }, { id: "world", level: null, max: 50, value: 40 }
  ]);
});

test("ready calcula vínculo após todos os personagens do mundo serem carregados", async () => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, callback) => hooks.set(name, callback),
    once: (name, callback) => hooks.set(name, callback) };
  registerShikigamiReferenceSync();
  const actor = shikigami({ id: "early" });
  actor.system.invokerId = "late";
  actor.prepareData();
  assert.equal(actor.system.level, null);
  assert.equal(actor.system.hp.max, 50);
  game.actors.set(actor.id, actor);
  const savedSystem = new NexusShikigamiData();
  savedSystem.invokerId = "late-level5";
  savedSystem.hp.value = 100;
  const savedActor = shikigami({ id: "saved", system: savedSystem });
  game.actors.set(savedActor.id, savedActor);
  assert.equal(savedActor._source.system.hp.value, 100);
  assert.equal(savedActor.system.hp.value, 50, "a primeira derivação ainda não encontra o invocador");
  invoker("late", {}, 6);
  invoker("late-level5", {}, 5);
  await hooks.get("ready")();
  assert.equal(actor.system.level, 6);
  assert.equal(actor.system.hp.max, 175);
  assert.equal(actor.system.hp.value, 50, "ready não cura ao aumentar o máximo");
  assert.equal(savedActor.system.level, 5);
  assert.equal(savedActor.system.hp.max, 150);
  assert.equal(savedActor.system.hp.value, 100,
    "ready recupera o HP salvo que foi limitado temporariamente pela ordem de carga");
});

function movementFor(actor, id, { cost = "20", attack = "", effect = "" } = {}) {
  const movement = { id, uuid: `${actor.uuid}.Item.${id}`, documentName: "Item", type: "attack",
    name: `Movimento ${id}`, img: "", parent: actor, system: { cost, attack, effect } };
  actor.items.set(id, movement);
  return movement;
}

function resolveTestMovements(...movements) {
  const entries = new Map(movements.map(movement => [movement.uuid, movement]));
  globalThis.fromUuid = async uuid => entries.get(uuid);
}

test("macro com custo HP desconta do próprio shikigami mesmo sem invocador", async () => {
  const actor = shikigami();
  trackedUpdate(actor);
  const movement = movementFor(actor, "hp", { cost: "HP: (25+10)" });
  resolveTestMovements(movement);

  const message = await rollMovement(null, movement.uuid);

  assert.ok(message);
  assert.equal(actor.system.hp.value, 15);
  assert.equal("ea" in actor.system, false);
  assert.match(message.content, /Custo em HP/u);
  assert.match(message.content, /35 HP/u);
  assert.deepEqual(environment.updates.map(({ actor, changes }) => ({ id: actor.id, changes })), [
    { id: actor.id, changes: { "system.hp.value": 15 } }
  ]);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("macro com custo misto cobra HP do shikigami e EA do invocador", async () => {
  const master = invoker();
  master.system.hp = { value: 100, max: 150 };
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(actor);
  trackedUpdate(master);
  const movement = movementFor(actor, "mixed", { cost: "HP: 25 | EA: 10" });
  resolveTestMovements(movement);

  const message = await rollMovement(null, movement.uuid);

  assert.ok(message);
  assert.equal(actor.system.hp.value, 25);
  assert.equal(master.system.hp.value, 100);
  assert.equal(master.system.ea.value, 90);
  assert.equal("ea" in actor.system, false);
  assert.match(message.content, /Custo em HP/u);
  assert.match(message.content, /Custo em EA/u);
  assert.equal(environment.messages.length, 1);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("macro mista não cobra se faltar HP ou cancelar uso com EA insuficiente", async () => {
  for (const [hp, ea] of [[24, 100], [50, 9]]) {
    const master = invoker(`short-${hp}-${ea}`);
    master.system.ea.value = ea;
    const actor = shikigami({ id: `summon-${hp}-${ea}`, uuid: `Actor.summon-${hp}-${ea}` });
    actor.system.invokerId = master.id;
    actor.system.hp.value = hp;
    trackedUpdate(actor);
    trackedUpdate(master);
    const movement = movementFor(actor, "mixed-short", { cost: "HP: 25 | EA: 10", attack: "1d20 + FOR" });
    resolveTestMovements(movement);

    assert.equal(await rollMovement(null, movement.uuid), undefined);
    assert.equal(actor.system.hp.value, hp);
    assert.equal(master.system.ea.value, ea);
  }
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.rolls, [], "saldo insuficiente bloqueia antes do ataque");
  assert.equal(environment.warnings.length, 1);
  assert.match(environment.warnings[0], /HP suficiente/iu);
  assert.equal(environment.confirmations.length, 1);
  assert.match(environment.confirmations[0].content, /10 EA[\s\S]*9 EA/u);
  assert.deepEqual(environment.errors, []);
});

test("movimento misto aguarda a EA do invocador antes de cobrar o HP do shikigami", async () => {
  const master = invoker();
  master.system.ea.value = 50;
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(master);
  trackedUpdate(actor);
  const own = movementFor(master, "own-ea", { cost: "Bonus * 2" });
  const mixed = movementFor(actor, "mixed-wait", { cost: "HP: 25 | EA: 10" });
  resolveTestMovements(own, mixed);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, own.uuid);
  await promptEntered;
  let mixedFinished = false;
  const second = rollMovement(null, mixed.uuid).then(message => { mixedFinished = true; return message; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(mixedFinished, false);
    assert.equal(actor.system.hp.value, 50);
    assert.equal(master.system.ea.value, 50);
    assert.deepEqual(environment.updates, []);
  } finally {
    releasePrompt({ value: "10" });
    await Promise.allSettled([first, second]);
  }
  assert.ok(await first);
  assert.ok(await second);
  assert.equal(master.system.ea.value, 20);
  assert.equal(actor.system.hp.value, 25);
  assert.equal(environment.messages.length, 2);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("dois shikigamis com custos mistos compartilham EA sem misturar os próprios HPs", async () => {
  const master = invoker();
  master.system.ea.value = 50;
  const firstActor = shikigami({ id: "first-mixed", uuid: "Actor.first-mixed" });
  const secondActor = shikigami({ id: "second-mixed", uuid: "Actor.second-mixed" });
  firstActor.system.invokerId = master.id;
  secondActor.system.invokerId = master.id;
  trackedUpdate(master);
  trackedUpdate(firstActor);
  trackedUpdate(secondActor);
  const firstMove = movementFor(firstActor, "mixed-one", { cost: "HP: 10 | EA: Bonus * 2" });
  const secondMove = movementFor(secondActor, "mixed-two", { cost: "HP: 25 | EA: 15" });
  resolveTestMovements(firstMove, secondMove);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, firstMove.uuid);
  await promptEntered;
  let secondFinished = false;
  const second = rollMovement(null, secondMove.uuid).then(message => { secondFinished = true; return message; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(secondFinished, false);
    assert.equal(firstActor.system.hp.value, 50);
    assert.equal(secondActor.system.hp.value, 50);
  } finally {
    releasePrompt({ value: "10" });
    await Promise.allSettled([first, second]);
  }
  assert.ok(await first);
  assert.ok(await second);
  assert.equal(master.system.ea.value, 15);
  assert.equal(firstActor.system.hp.value, 40);
  assert.equal(secondActor.system.hp.value, 25);
  assert.deepEqual(environment.messages.map(message => message.speaker.actor), ["first-mixed", "second-mixed"]);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("custo HP do jogador não bloqueia o gasto de EA do shikigami na outra reserva", async () => {
  const master = invoker();
  master.system.hp = { value: 100, max: 150 };
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(master);
  trackedUpdate(actor);
  const own = movementFor(master, "own-hp", { cost: "HP: Bonus * 2" });
  const summon = movementFor(actor, "summon-ea", { cost: "20" });
  resolveTestMovements(own, summon);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, own.uuid);
  await promptEntered;
  let secondFinished = false;
  const second = rollMovement(null, summon.uuid).then(message => { secondFinished = true; return message; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(secondFinished, true, "o prompt de HP não ocupa a fila da EA");
    assert.ok(await second);
    assert.equal(master.system.ea.value, 80);
    assert.equal(master.system.hp.value, 100);
  } finally {
    releasePrompt({ value: "10" });
    await Promise.allSettled([first, second]);
  }
  assert.ok(await first);
  assert.equal(master.system.hp.value, 80);
  assert.equal(master.system.ea.value, 80);
  assert.equal(actor.system.hp.value, 50);
  assert.deepEqual(environment.updates.map(({ changes }) => changes), [
    { "system.ea.value": 80 }, { "system.hp.value": 80 }
  ]);
  assert.deepEqual(environment.errors, []);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat (${failure}) devolve HP somente ao shikigami que pagou`, async () => {
    const master = invoker();
    master.system.hp = { value: 100, max: 150 };
    const actor = shikigami();
    actor.system.invokerId = master.id;
    trackedUpdate(master);
    trackedUpdate(actor);
    const movement = movementFor(actor, "hp-refund", { cost: "HP: 20" });
    resolveTestMovements(movement);
    ChatMessage.create = async () => {
      if (failure === "throw") throw new Error("Falha de rede");
      return null;
    };

    assert.equal(await rollMovement(null, movement.uuid), undefined);
    assert.equal(actor.system.hp.value, 50);
    assert.equal(master.system.hp.value, 100);
    assert.equal(master.system.ea.value, 100);
    assert.equal("ea" in actor.system, false);
    assert.deepEqual(environment.updates.map(({ actor, changes }) => ({ id: actor.id, changes })), [
      { id: actor.id, changes: { "system.hp.value": 30 } },
      { id: actor.id, changes: { "system.hp.value": 50 } }
    ]);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("movimento do shikigami debita EA do personagem vinculado e usa seus próprios atributos", async () => {
  const master = invoker();
  master.system.ea.value = 50;
  const actor = shikigami();
  actor.system.invokerId = master.id;
  actor.system.attributes.forca = 4;
  trackedUpdate(actor);
  trackedUpdate(master);
  const own = movementFor(master, "own");
  const summon = movementFor(actor, "summon", { attack: "1d20 + FOR", effect: '"Derruba o alvo"' });
  resolveTestMovements(own, summon);
  assert.ok(await rollMovement(null, own.uuid));
  assert.equal(master.system.ea.value, 30);
  const message = await rollMovement(null, summon.uuid);
  assert.ok(message);
  assert.equal(master.system.ea.value, 10);
  assert.equal(message.speaker.actor, actor.id);
  assert.ok(message.content.includes("Derruba o alvo"));
  assert.deepEqual(environment.rolls, ["floor(1d20 + 4)"]);
  assert.deepEqual(environment.updates.map(({ actor, changes }) => ({ id: actor.id, changes })), [
    { id: master.id, changes: { "system.ea.value": 30 } },
    { id: master.id, changes: { "system.ea.value": 10 } }
  ]);
  assert.equal("ea" in actor.system, false);
  assert.deepEqual(environment.warnings, []);
  assert.deepEqual(environment.errors, []);
});

test("comando de EA aguarda movimento misto do shikigami e relê o saldo após o gasto", async () => {
  const master = invoker();
  master.system.ea = { value: 50, max: 100 };
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(actor);
  trackedUpdate(master);
  const movement = movementFor(actor, "mixed-with-chat", { cost: "HP: 5 | EA: Bonus * 2" });
  resolveTestMovements(movement);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, movement.uuid);
  await promptEntered;
  let commandFinished = false;
  const second = adjustResource(master, "ea", -10).then(result => { commandFinished = true; return result; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(commandFinished, false, "o comando espera a reserva usada pelo movimento");
    assert.equal(master.system.ea.value, 50);
    assert.equal(actor.system.hp.value, 50);
    assert.deepEqual(environment.updates, []);
  } finally {
    releasePrompt({ value: "10" });
    await Promise.allSettled([first, second]);
  }
  assert.ok(await first);
  const result = await second;
  assert.equal(result.before, 30);
  assert.equal(result.value, 20);
  assert.equal(master.system.ea.value, 20);
  assert.equal(actor.system.hp.value, 45);
  assert.equal(environment.messages.length, 1);
  assert.deepEqual(environment.updates.map(({ actor, changes }) => ({ id: actor.id, changes })), [
    { id: actor.id, changes: { "system.hp.value": 45 } },
    { id: master.id, changes: { "system.ea.value": 30 } },
    { id: master.id, changes: { "system.ea.value": 20 } }
  ]);
  assert.deepEqual(environment.errors, []);
});

test("player e shikigami simultâneos aguardam o mesmo saldo de EA sem perder débitos", async () => {
  const master = invoker();
  master.system.ea.value = 50;
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(actor);
  trackedUpdate(master);
  const own = movementFor(master, "own", { cost: "Bonus * 2" });
  const summon = movementFor(actor, "summon");
  resolveTestMovements(own, summon);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, own.uuid);
  await promptEntered;
  let secondFinished = false;
  const second = rollMovement(null, summon.uuid).then(message => { secondFinished = true; return message; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(secondFinished, false, "a invocação aguarda o movimento do invocador");
  assert.equal(environment.messages.length, 0);
  assert.equal(master.system.ea.value, 50);
  releasePrompt({ value: "10" });
  assert.ok(await first);
  assert.ok(await second);
  assert.equal(master.system.ea.value, 10);
  assert.deepEqual(environment.updates.map(({ changes }) => changes), [
    { "system.ea.value": 30 }, { "system.ea.value": 10 }
  ]);
  assert.deepEqual(environment.errors, []);
});

test("fila compartilhada oferece o saldo restante e cancelar impede o segundo movimento", async () => {
  const master = invoker();
  master.system.ea.value = 30;
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(master);
  const own = movementFor(master, "own", { cost: "Bonus * 2" });
  const summon = movementFor(actor, "summon", { attack: "1d20 + FOR" });
  resolveTestMovements(own, summon);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, own.uuid);
  await promptEntered;
  const second = rollMovement(null, summon.uuid);
  releasePrompt({ value: "10" });
  assert.ok(await first);
  assert.equal(await second, undefined);
  assert.equal(master.system.ea.value, 10);
  assert.equal(environment.messages.length, 1);
  assert.deepEqual(environment.rolls, [], "segundo ataque não chega a rolar");
  assert.equal(environment.confirmations.length, 1);
  assert.match(environment.confirmations[0].content, /20 EA[\s\S]*10 EA/u);
  assert.deepEqual(environment.warnings, []);
  assert.deepEqual(environment.errors, []);
});

test("confirmar EA insuficiente pela macro mantém a fila reservada até zerar o invocador", async () => {
  const master = invoker();
  master.name = "Invocador <Nexus>";
  master.system.ea = { value: 70, max: 150 };
  const actor = shikigami();
  actor.system.invokerId = master.id;
  trackedUpdate(actor);
  trackedUpdate(master);
  const movement = movementFor(actor, "overdraw", { cost: "HP: 5 | EA: 120", attack: "1d20 + FOR" });
  resolveTestMovements(movement);
  let releaseConfirmation;
  let enteredConfirmation;
  const confirmationEntered = new Promise(resolve => { enteredConfirmation = resolve; });
  environment.confirmationValues = [options => {
    assert.match(options.content, /120 EA[\s\S]*70 EA/u);
    enteredConfirmation();
    return new Promise(resolve => { releaseConfirmation = resolve; });
  }];

  const first = rollMovement(null, movement.uuid);
  await confirmationEntered;
  let commandFinished = false;
  const second = adjustResource(master, "ea", 30).then(result => { commandFinished = true; return result; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(commandFinished, false, "o comando de EA aguarda a decisão do movimento");
    assert.equal(master.system.ea.value, 70);
    assert.equal(actor.system.hp.value, 50);
    assert.deepEqual(environment.rolls, [], "não lança o ataque antes da confirmação");
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
  } finally {
    releaseConfirmation(true);
    await Promise.allSettled([first, second]);
  }

  const message = await first;
  assert.ok(message);
  assert.match(message.content, /Invocador &lt;Nexus&gt; está desmaiado\./u);
  assert.doesNotMatch(message.content, /Invocador <Nexus>/u);
  assert.deepEqual(message.speaker, { actor: actor.id });
  assert.equal(actor.system.hp.value, 45);
  assert.equal("ea" in actor.system, false);
  const result = await second;
  assert.equal(result.before, 0, "a recuperação acontece depois de o movimento zerar a EA");
  assert.equal(result.value, 30);
  assert.equal(master.system.ea.value, 30);
  assert.deepEqual(environment.updates.map(({ actor, changes }) => ({ id: actor.id, changes })), [
    { id: actor.id, changes: { "system.hp.value": 45 } },
    { id: master.id, changes: { "system.ea.value": 0 } },
    { id: master.id, changes: { "system.ea.value": 30 } }
  ]);
  assert.equal(environment.confirmations.length, 1);
  assert.equal(environment.messages.length, 1);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("dois shikigamis vinculados ao mesmo invocador usam a mesma fila de EA", async () => {
  const master = invoker();
  master.system.ea.value = 50;
  trackedUpdate(master);
  const firstActor = shikigami({ id: "first", uuid: "Actor.first" });
  const secondActor = shikigami({ id: "second", uuid: "Actor.second" });
  firstActor.system.invokerId = master.id;
  secondActor.system.invokerId = master.id;
  const firstMove = movementFor(firstActor, "first", { cost: "Bonus * 2" });
  const secondMove = movementFor(secondActor, "second");
  resolveTestMovements(firstMove, secondMove);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, firstMove.uuid);
  await promptEntered;
  const second = rollMovement(null, secondMove.uuid);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(environment.messages.length, 0);
  releasePrompt({ value: "10" });
  assert.ok(await first);
  assert.ok(await second);
  assert.equal(master.system.ea.value, 10);
  assert.deepEqual(environment.messages.map(message => message.speaker.actor), ["first", "second"]);
  assert.equal("ea" in firstActor.system, false);
  assert.equal("ea" in secondActor.system, false);
});

test("invocador trocado enquanto aguarda a fila não cobra de nenhum vínculo incorreto", async () => {
  const master = invoker();
  const other = invoker("other");
  master.system.ea.value = 50;
  trackedUpdate(master);
  trackedUpdate(other);
  const actor = shikigami();
  actor.system.invokerId = master.id;
  const own = movementFor(master, "own", { cost: "Bonus * 2" });
  const summon = movementFor(actor, "summon");
  resolveTestMovements(own, summon);
  let releasePrompt;
  let enteredPrompt;
  const promptEntered = new Promise(resolve => { enteredPrompt = resolve; });
  foundry.applications.api.DialogV2.input = async () => {
    enteredPrompt();
    return new Promise(resolve => { releasePrompt = resolve; });
  };
  const first = rollMovement(null, own.uuid);
  await promptEntered;
  const second = rollMovement(null, summon.uuid);
  await new Promise(resolve => setImmediate(resolve));
  actor.system.invokerId = other.id;
  releasePrompt({ value: "10" });
  assert.ok(await first);
  assert.equal(await second, undefined);
  assert.equal(master.system.ea.value, 30);
  assert.equal(other.system.ea.value, 100);
  assert.equal(environment.messages.length, 1);
  assert.equal(environment.warnings.length, 1);
  assert.match(environment.warnings[0], /invocador.*mudou/iu);
});

test("personagem mantém HP, EA, teto de atributos, progressão por XP e gasto de movimentos", async () => {
  const system = new NexusCharacterData();
  system.prepareDerivedData();
  assert.equal(system.hp.max, 150);
  assert.equal(system.ea.max, 150);
  assert.equal(system.attributeMax, 5);
  assert.equal(system.movement, 9);
  const actor = new NexusActor({ type: "character", system });
  assert.equal(await actor._preUpdate({ "system.attributes.forca": 40 }, {}, player), false);
  const changes = { "system.xp.value": system.xp.target };
  assert.equal(await actor._preUpdate(changes, {}, player), false, "jogador não altera XP para subir de nível");
  assert.notEqual(await actor._preUpdate(changes, {}, gm), false);
  assert.equal(changes.system?.level ?? changes["system.level"], 2);
  assert.equal(changes["system.xp.value"], 0);
  trackedUpdate(actor);
  const message = await NexusFormulaEngine.rollItem(actor, { name: "Golpe", img: "",
    system: { attack: "1d20 + FOR", cost: "5", effect: "" } });
  assert.ok(message);
  assert.equal(actor.system.ea.value, 145);
  assert.deepEqual(environment.updates.map(({ changes }) => changes), [{ "system.ea.value": 145 }]);
});

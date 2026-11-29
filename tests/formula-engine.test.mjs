import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import test, { beforeEach } from "node:test";
import {
  NexusFormulaEngine, evaluateNumeric, normalizeAttackDice, prepareDiceFormula, resolveFormula
} from "../module/formula-engine.mjs";
import { hasCriticalD20 } from "../module/critical-effects.mjs";

let environment;
const getProperty = (object, key) => key.split(".").reduce((value, part) => value?.[part], object);

// Substitui somente os serviços externos; os cálculos vêm do motor em teste.
class TestRoll {
  static CHAT_TEMPLATE = "templates/dice/roll.hbs";
  constructor(formula) { this.formula = formula; environment.formulas.push(formula); }
  static safeEval(formula) {
    const safe = formula.replace(/\b(abs|ceil|floor|max|min|pow|round|sqrt)\b/gu, "Math.$1");
    if (!/^[\d\s.+*/(),%-]+$/u.test(safe.replace(/Math\.(abs|ceil|floor|max|min|pow|round|sqrt)/gu, ""))) {
      throw new Error("Fórmula inválida no serviço de teste");
    }
    return Function(`"use strict"; return (${safe});`)();
  }
  async evaluate(options) {
    environment.rollOptions.push(options);
    const formula = this.formula.replace(/(\d+)d(\d+)(kh1)?/giu, (_whole, number, faces, keepHighest) => {
      if (Number(faces) < 1) throw new Error("Dado inválido");
      return String((keepHighest ? 1 : Number(number)) * Math.min(10, Number(faces)));
    });
    this.total = TestRoll.safeEval(formula);
    return this;
  }
  async _prepareChatRenderContext() { return { formula: this.formula, total: this.total, tooltip: "" }; }
}

beforeEach(() => {
  environment = { messages: [], updates: [], warnings: [], errors: [], formulas: [], prompts: [],
    values: [], confirmations: [], confirmationValues: [], rollOptions: [], renderContexts: [], chatFailure: null, updateFailure: false };
  globalThis.Roll = TestRoll;
  globalThis.foundry = { utils: { getProperty }, applications: { api: { DialogV2: {
    async input(options) {
      environment.prompts.push(options);
      return environment.values.length ? environment.values.shift() : { value: "0" };
    },
    async confirm(options) {
      environment.confirmations.push(options);
      const answer = environment.confirmationValues.length ? environment.confirmationValues.shift() : false;
      return typeof answer === "function" ? answer(options) : answer;
    }
  } }, handlebars: {
    async renderTemplate(template, context) {
      environment.renderContexts.push({ template, context: structuredClone(context) });
      return `<div class="dice-formula">${context.formula}</div><span class="roll-total">${context.total}</span>`;
    }
  } } };
  globalThis.game = { user: { id: "player" }, actors: new Map(), settings: { get: () => "blind" } };
  globalThis.ui = { notifications: {
    warn: message => environment.warnings.push(message), error: message => environment.errors.push(message)
  } };
  globalThis.ChatMessage = {
    getSpeaker: ({ actor }) => ({ actor: actor.id }),
    async create(data) {
      if (environment.chatFailure === "throw") throw new Error("Falha de rede");
      if (environment.chatFailure === "cancel") return null;
      environment.messages.push(data);
      return data;
    }
  };
});

function actor({ type = "character", ea = 20, hp = 100, owner = true, name = "Personagem" } = {}) {
  return { id: "actor", name, type, isOwner: owner, weaponDamage: 7, weaponAccuracy: 3,
    system: { attributes: { forca: 3, destreza: 4 }, ea: { value: ea },
      hp: { value: hp, max: 150 }, level: 1 },
    async update(changes) {
      environment.updates.push(changes);
      if (environment.updateFailure) return null;
      if ("system.ea.value" in changes) this.system.ea.value = changes["system.ea.value"];
      if ("system.hp.value" in changes) this.system.hp.value = changes["system.hp.value"];
      return this;
    }
  };
}

const item = (system = {}) => ({ name: "Golpe", img: "", system: { attack: "", cost: "", effect: "", ...system } });
const totals = message => message.rolls.map(json => JSON.parse(json).total);
const plain = html => html.replace(/<div class="dice-formula">[^]*?<\/div>/gu, "")
  .replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim();

test("normalizeAttackDice transforma vários d20 sem modificador em vantagem", () => {
  for (const [formula, expected] of [
    ["2d20", "2d20kh1"],
    ["5d20", "5d20kh1"],
    ["12d20", "12d20kh1"],
    ["2D20", "2d20kh1"],
    ["2 d 20 + DES", "2d20kh1 + DES"],
    ["(5d20 + DES) / 2", "(5d20kh1 + DES) / 2"],
    ["1d20 + 2d20 + 5d20", "1d20 + 2d20kh1 + 5d20kh1"]
  ]) assert.equal(normalizeAttackDice(formula), expected, formula);
});

test("normalizeAttackDice preserva dados únicos, outras faces e modificadores explícitos", () => {
  for (const formula of ["0d20", "1d20", "2d200", "2d6", "2d20kh1", "2d20kh2",
    "5d20kl1", "2d20r1", "2d20!", "bonus2d20", "2d20bonus"])
    assert.equal(normalizeAttackDice(formula), formula);
});

test("vantagem vale só para Rolagem, preservando fórmula salva, custos e efeitos", async () => {
  const current = actor({ ea: 100 });
  const movement = item({ attack: "5d20 + DES", cost: "5d20", effect: "Dano: 5d20" });
  const message = await NexusFormulaEngine.rollItem(current, movement);
  assert.ok(message);
  assert.deepEqual(totals(message), [14, 50, 50]);
  assert.equal(current.system.ea.value, 50);
  assert.equal(movement.system.attack, "5d20 + DES");
  assert.deepEqual(environment.formulas, ["floor(5d20)", "floor(5d20kh1 + 4)", "floor(5d20)"]);
  assert.deepEqual(environment.prompts, []);
  assert.deepEqual(message.flags["nexus-jjk"].criticalRollIndexes, [0]);
  assert.deepEqual(environment.errors, []);
});

test("evaluateNumeric e subexpressões mantêm a precisão antes do resultado final", () => {
  assert.equal(evaluateNumeric("3 / 2"), 1.5);
  assert.equal(evaluateNumeric("sqrt(2)"), Math.sqrt(2));
  assert.equal(evaluateNumeric(prepareDiceFormula("(3 / 2) * 2")), 3);
  assert.equal(prepareDiceFormula("sqrt(2) + floor(7 / 2)"), "sqrt(2) + floor(7 / 2)");
  assert.equal(prepareDiceFormula("min((3 / 2), 2.8)"), "min(1.5, 2.8)");
});

test("funções preservam vírgulas de argumentos e decimais usam vírgula fora das funções", () => {
  const values = new Map();
  const current = actor();
  const formula = resolveFormula(current, "max(1.7, 2.8) + min(6.5, 4.9) + 1,5", values);
  assert.equal(evaluateNumeric(formula), 9.2);
  assert.equal(evaluateNumeric(resolveFormula(current, "(3,5 / 2) * 2", values)), 3.5);
});

test("aliases de acerto consultam o valor atual sem confundir dano da arma", () => {
  const current = actor();
  for (const alias of ["ARMA_ACERTO", "armaacerto", "Acerto_Arma", "ACERTOARMA", "@{Arma acerto}", "@{Acerto arma}"]) {
    assert.equal(evaluateNumeric(resolveFormula(current, `${alias} + ARMA + DES`, new Map())), 14, alias);
    current.weaponAccuracy = 5;
    assert.equal(evaluateNumeric(resolveFormula(current, alias, new Map())), 5, alias);
    current.weaponAccuracy = 3;
  }
  for (const accuracy of [undefined, null, -1, NaN, Infinity]) {
    current.weaponAccuracy = accuracy;
    assert.equal(evaluateNumeric(resolveFormula(current, "ARMA_ACERTO", new Map())), 0);
  }
});

test("acerto em ataque, custo e efeito resolve sem prompts e mantém débito de EA", async () => {
  const current = actor();
  const movement = item({ attack: "1d20 + DES + @{Arma acerto}", cost: "ARMAACERTO - 0.1",
    effect: "Acerto: ACERTO_ARMA | Dano: ARMA + FOR | Soma: acertoarma + 1" });
  const saved = structuredClone(movement);
  const message = await NexusFormulaEngine.rollItem(current, movement);
  assert.deepEqual(totals(message), [17]);
  assert.equal(current.system.ea.value, 18);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 18 }]);
  assert.match(plain(message.content), /Custo em EA 2 EA Acerto: 3 Dano: 10 Soma: 4/u);
  assert.deepEqual(environment.prompts, []);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(movement, saved);
});

test("arma afiliada não acrescenta acerto quando a fórmula de ataque não o solicita", async () => {
  const current = actor();
  current.weaponAccuracy = 5;
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20 + DES", cost: "2.9" }));
  assert.deepEqual(totals(message), [14]);
  assert.equal(current.system.ea.value, 18);
  assert.deepEqual(environment.prompts, []);
});

for (const type of ["character", "curse"]) {
  test(`${type}: custo decimal gasta o inteiro inferior e preserva a fórmula salva`, async () => {
    const current = actor({ type, ea: 2 });
    const movement = item({ cost: "2,9", effect: "1.9" });
    const original = structuredClone(movement);
    const message = await NexusFormulaEngine.rollItem(current, movement);
    assert.ok(message);
    assert.equal(current.system.ea.value, 0);
    assert.deepEqual(environment.updates, [{ "system.ea.value": 0 }]);
    assert.match(plain(message.content), /Custo em EA 2 EA Efeito 1/u);
    assert.deepEqual(movement, original);
  });
}

test("custo e efeito só arredondam depois de multiplicações e divisões intermediárias", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "(3 / 2) * 2", effect: "(3.8 / 2) * 2" }));
  assert.equal(current.system.ea.value, 17);
  assert.match(plain(message.content), /Custo em EA 3 EA Efeito 3/u);
});

test("variáveis solicitadas continuam fracionárias durante todos os cálculos", async () => {
  environment.values = [{ value: "1.9" }];
  const message = await NexusFormulaEngine.rollItem(actor(), item({
    attack: "1d20 + (Bonus / 2) * 2", cost: "Bonus * 2", effect: "Dano: (Bonus / 2) * 2"
  }));
  assert.equal(environment.prompts.length, 1);
  assert.deepEqual(totals(message), [11]);
  assert.match(plain(message.content), /Custo em EA 3 EA Dano: 1/u);
});

test("ataque, custo com dado e módulos de efeito têm totais inteiros consistentes", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20 / 3 + 1.9",
    cost: "1d20 / 3", effect: 'Dano: FOR * 1.5 | Cura: 1d20 / 4 | Nota: "DPT 2.5 por turno"' }));
  assert.deepEqual(totals(message), [5, 3, 2]);
  assert.equal(current.system.ea.value, 17);
  assert.match(plain(message.content), /Dano: 4 Cura: 2 Nota: DPT 2.5 por turno/u);
  assert(environment.formulas.every(formula => formula.startsWith("floor(")));
  assert(environment.rollOptions.every(options => options.allowInteractive === false));
});

test("chat oculta só o floor automático de ataque, custo e efeito sem mudar os Rolls", async () => {
  const current = actor();
  const movement = item({ attack: "floor(1d20 / 3) + 1.9", cost: "1d20 / 4",
    effect: "Dano: 1d20 / 3 + 0.9" });
  const saved = structuredClone(movement);
  const message = await NexusFormulaEngine.rollItem(current, movement);
  assert.deepEqual(environment.renderContexts.map(({ template, context }) => ({ template, formula: context.formula })), [
    { template: TestRoll.CHAT_TEMPLATE, formula: "floor(1d20 / 3) + 1.9" },
    { template: TestRoll.CHAT_TEMPLATE, formula: "1d20 / 4" },
    { template: TestRoll.CHAT_TEMPLATE, formula: "1d20 / 3 + 0.9" }
  ]);
  assert.deepEqual(totals(message), [4, 2, 4]);
  assert.equal(current.system.ea.value, 18);
  assert.deepEqual(message.rolls.map(json => JSON.parse(json).formula), [
    "floor(floor(1d20 / 3) + 1.9)", "floor(1d20 / 4)", "floor(1d20 / 3 + 0.9)"
  ]);
  assert.match(message.content, /class="dice-formula">floor\(1d20 \/ 3\) \+ 1\.9<\/div>/u);
  assert.doesNotMatch(message.content, /class="dice-formula">floor\(floor\(/u);
  assert.deepEqual(movement, saved);
});

test("floor padrão combina com floor, ceil, min, max e sqrt explícitos", async () => {
  const message = await NexusFormulaEngine.rollItem(actor(), item({
    attack: "1d20 + min(4.8, 7.2) / 2", cost: "max(1.2, 2.8)",
    effect: "A: floor(7 / 2) + 0.9 | B: ceil(7 / 2) + 0.9 | C: sqrt(2) * 3"
  }));
  assert.deepEqual(totals(message), [12]);
  assert.match(plain(message.content), /Custo em EA 2 EA A: 3 B: 4 C: 4/u);
  assert.deepEqual(environment.errors, []);
});

test("funções unárias preservam decimais com vírgula em português", async () => {
  const message = await NexusFormulaEngine.rollItem(actor(), item({
    attack: "1d20 + ceil(1,5) * 3", cost: "abs(-2,9)",
    effect: "A: ceil(1,5) * 3 | B: sqrt(6,25) * 3 | C: round(1,5) * 2"
  }));
  assert.deepEqual(totals(message), [16]);
  assert.match(plain(message.content), /Custo em EA 2 EA A: 6 B: 7 C: 4/u);
});

test("valores negativos de efeito arredondam para baixo, texto literal fica intacto e escapado", async () => {
  const message = await NexusFormulaEngine.rollItem(actor(), item({
    effect: 'Penalidade: -0.2 | Texto: "1.9 < 2.5" | Estado: Derrubado'
  }));
  assert.match(message.content, /-1/u);
  assert.match(message.content, /1\.9 &lt; 2\.5/u);
  assert.match(message.content, /Derrubado/u);
});

for (const cost of ["-0.2", "1 / 0", "1d0", "texto"]) {
  test(`custo inválido/negativo ${JSON.stringify(cost)} não altera EA nem publica`, async () => {
    const current = actor();
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost })), undefined);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("snapshot dos efeitos guarda os danos já resolvidos e diferencia cura, custo e texto", async () => {
  const message = await NexusFormulaEngine.rollItem(actor(), item({ attack: "1d20 + DES", cost: "5",
    effect: 'Dano: 2d6 + FOR | Dano extra: 2 | Cura: 12 | Custo: 3 | Nota: "Derruba"' }));
  assert.deepEqual(message.flags["nexus-jjk"].movementEffects, [
    { label: "Dano:", kind: "damage", value: 15 },
    { label: "Dano extra:", kind: "damage", value: 2 },
    { label: "Cura:", kind: "number", value: 12 },
    { label: "Custo:", kind: "number", value: 3 },
    { label: "Nota:", kind: "text", value: "Derruba" }
  ]);
  assert.deepEqual(message.flags["nexus-jjk"].criticalRollIndexes, [0]);
});

test("efeito sem rótulo numérico é dano; literal numérico continua texto", async () => {
  const numeric = await NexusFormulaEngine.rollItem(actor(), item({ effect: "FOR * 5" }));
  assert.deepEqual(numeric.flags["nexus-jjk"].movementEffects, [{ label: "Efeito", kind: "damage", value: 15 }]);
  const text = await NexusFormulaEngine.rollItem(actor(), item({ effect: 'Dano: "40"' }));
  assert.deepEqual(text.flags["nexus-jjk"].movementEffects, [{ label: "Dano:", kind: "text", value: "40" }]);
});

test("cancelar uso com EA insuficiente considera custo inteiro e impede rolar o ataque", async () => {
  const current = actor({ ea: 2 });
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "3.9" })), undefined);
  assert.deepEqual(environment.formulas, []);
  assert.equal(environment.confirmations.length, 1);
  assert.match(environment.confirmations[0].content, /3[\s\S]*2/u);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.errors, []);
});

test("confirmar custo acima da EA usa o golpe, zera EA e avisa o desmaio com nome escapado", async () => {
  const current = actor({ ea: 70, name: 'Ching <Ling> & "Nexus"' });
  const movement = item({ attack: "1d20 + DES", cost: "120", effect: "Dano: 40" });
  const saved = structuredClone(movement);
  environment.confirmationValues = [options => {
    assert.deepEqual(environment.formulas, [], "a confirmação vem antes do ataque");
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.match(options.content, /120[\s\S]*70/u);
    return true;
  }];
  const message = await NexusFormulaEngine.rollItem(current, movement);
  assert.ok(message);
  assert.deepEqual(totals(message), [14]);
  assert.equal(current.system.ea.value, 0);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 0 }]);
  assert.equal(environment.confirmations.length, 1);
  assert.match(plain(message.content), /Ching &lt;Ling&gt; &amp; &quot;Nexus&quot; está desmaiado\./u);
  assert.doesNotMatch(message.content, /Ching <Ling>/u);
  assert.match(plain(message.content), /Custo em EA 120 EA/u);
  assert.deepEqual(movement, saved);
  assert.deepEqual(environment.errors, []);
});

for (const answer of [false, null]) {
  test(`recusar ou fechar confirmação (${answer}) não lança, não cobra e não publica desmaio`, async () => {
    const current = actor({ ea: 70 });
    environment.confirmationValues = [answer];
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "120" })), undefined);
    assert.equal(current.system.ea.value, 70);
    assert.equal(environment.confirmations.length, 1);
    assert.deepEqual(environment.formulas, []);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.deepEqual(environment.errors, []);
  });
}

for (const ea of [120, 150]) {
  test(`EA suficiente (${ea}) mantém uso normal sem confirmação nem aviso de desmaio`, async () => {
    const current = actor({ ea });
    const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "120" }));
    assert.ok(message);
    assert.equal(current.system.ea.value, ea - 120);
    assert.deepEqual(environment.confirmations, []);
    assert.doesNotMatch(message.content, /desmaiado/iu);
  });
}

for (const ea of [5, 140]) {
  test(`revalida EA alterada durante confirmação (${ea}) sem saldo negativo nem desmaio indevido`, async () => {
    const current = actor({ ea: 70 });
    environment.confirmationValues = [() => { current.system.ea.value = ea; return true; }];
    const message = await NexusFormulaEngine.rollItem(current, item({ cost: "120" }));
    assert.ok(message);
    assert.equal(current.system.ea.value, Math.max(0, ea - 120));
    assert.deepEqual(environment.updates, [{ "system.ea.value": Math.max(0, ea - 120) }]);
    assert.equal(environment.confirmations.length, 1);
    if (ea < 120) assert.match(plain(message.content), /Personagem está desmaiado\./u);
    else assert.doesNotMatch(message.content, /desmaiado/iu);
  });
}

for (const failure of ["throw", "cancel"]) {
  test(`falha no chat (${failure}) devolve só os 70 EA realmente gastos ao forçar custo 120`, async () => {
    const current = actor({ ea: 70 });
    environment.confirmationValues = [true];
    environment.chatFailure = failure;
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "120" })), undefined);
    assert.equal(current.system.ea.value, 70);
    assert.deepEqual(environment.updates, [{ "system.ea.value": 0 }, { "system.ea.value": 70 }]);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("EA forçada e custo de HP são gravados juntos e só o restante de EA é debitado", async () => {
  const current = actor({ ea: 70 });
  environment.confirmationValues = [true];
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 120" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 75);
  assert.equal(current.system.ea.value, 0);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 75, "system.ea.value": 0 }]);
  assert.match(plain(message.content), /Personagem está desmaiado\./u);
});

for (const cost of ["HP: 25 | EA: 120", "EA: 120 | HP: 25"]) {
  test(`HP insuficiente bloqueia antes de oferecer desmaio: ${cost}`, async () => {
    const current = actor({ hp: 24, ea: 70 });
    environment.confirmationValues = [true];
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost })), undefined);
    assert.deepEqual(environment.confirmations, []);
    assert.deepEqual(environment.formulas, []);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.match(environment.warnings[0], /HP/u);
  });
}

test("custo com dados é resolvido uma só vez antes da confirmação", async () => {
  const current = actor({ ea: 70 });
  environment.confirmationValues = [() => {
    assert.deepEqual(environment.formulas, ["floor(12d10)"]);
    return true;
  }];
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "12d10" }));
  assert.ok(message);
  assert.deepEqual(totals(message), [10, 120]);
  assert.deepEqual(environment.formulas, ["floor(12d10)", "floor(1d20)"]);
  assert.equal(current.system.ea.value, 0);
});

test("permissão revogada durante confirmação impede lançamento e débito", async () => {
  const current = actor({ ea: 70 });
  environment.confirmationValues = [() => { current.isOwner = false; return true; }];
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "120" })), undefined);
  assert.equal(current.system.ea.value, 70);
  assert.deepEqual(environment.formulas, []);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
  assert.equal(environment.errors.length, 1);
});

test("custo fracionário menor que um é zero, sem escrita de EA", async () => {
  const message = await NexusFormulaEngine.rollItem(actor({ ea: 0, owner: false }), item({ cost: "0.9" }));
  assert.ok(message);
  assert.match(plain(message.content), /Custo em EA 0 EA/u);
  assert.deepEqual(environment.updates, []);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat (${failure}) devolve exatamente o custo inteiro debitado`, async () => {
    environment.chatFailure = failure;
    const current = actor();
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "2.9" })), undefined);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, [{ "system.ea.value": 18 }, { "system.ea.value": 20 }]);
    assert.equal(environment.errors.length, 1);
  });
}

test("falha ao gravar EA não publica e não tenta reembolsar débito não concluído", async () => {
  environment.updateFailure = true;
  assert.equal(await NexusFormulaEngine.rollItem(actor(), item({ cost: "2.9" })), undefined);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 18 }]);
  assert.deepEqual(environment.messages, []);
});

test("fórmula inválida de ataque ou efeito não gasta EA", async () => {
  for (const system of [{ attack: "1d0", cost: "2.9" }, { effect: "1 / 0", cost: "2.9" }]) {
    const current = actor();
    assert.equal(await NexusFormulaEngine.rollItem(current, item(system)), undefined);
    assert.equal(current.system.ea.value, 20);
  }
  assert.deepEqual(environment.updates, []);
});

test("cancelar ou informar variável inválida interrompe sem alterações", async () => {
  for (const value of [null, { value: "não é número" }]) {
    environment.values = [value];
    assert.equal(await NexusFormulaEngine.rollItem(actor(), item({ cost: "Bonus * 2" })), undefined);
  }
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.updates, []);
});

for (const cost of ["HP: (25+10)", " hp : (25 + 10) ", "Hp:35.9"]) {
  test(`custo ${JSON.stringify(cost)} desconta somente HP e preserva a fórmula salva`, async () => {
    const current = actor();
    const movement = item({ cost });
    const message = await NexusFormulaEngine.rollItem(current, movement);
    assert.ok(message);
    assert.equal(current.system.hp.value, 65);
    assert.equal(current.system.ea.value, 20);
    assert.equal(movement.system.cost, cost);
    assert.deepEqual(environment.updates, [{ "system.hp.value": 65 }]);
    assert.deepEqual(environment.prompts, []);
    assert.match(plain(message.content), /Custo em HP 35 HP/u);
    assert.doesNotMatch(plain(message.content), /Custo em EA/u);
  });
}

for (const cost of ["5", "EA: (2+3)", " ea : 5 "]) {
  test(`custo ${JSON.stringify(cost)} mantém o desconto de EA`, async () => {
    const current = actor();
    const message = await NexusFormulaEngine.rollItem(current, item({ cost }));
    assert.ok(message);
    assert.equal(current.system.ea.value, 15);
    assert.equal(current.system.hp.value, 100);
    assert.deepEqual(environment.updates, [{ "system.ea.value": 15 }]);
    assert.deepEqual(environment.prompts, []);
    assert.match(plain(message.content), /Custo em EA 5 EA/u);
  });
}

test("prefixo HP escolhe a reserva sem impedir HP e HPMAX como variáveis da expressão", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: HP * 0.1 + HPMAX * 0.1" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 75);
  assert.equal(current.system.ea.value, 20);
  assert.deepEqual(environment.prompts, []);
  assert.match(plain(message.content), /Custo em HP 25 HP/u);
});

test("HP em fórmula sem prefixo continua sendo variável e o gasto continua em EA", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP * 0.1" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 100);
  assert.equal(current.system.ea.value, 10);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 10 }]);
});

test("custo de HP aceita dado e parâmetro e arredonda só o total final", async () => {
  const current = actor();
  environment.values = [{ value: "2.9" }];
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 1d6 + @{Sacrificio}" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 92);
  assert.equal(current.system.ea.value, 20);
  assert.deepEqual(totals(message), [8]);
  assert.equal(environment.prompts.length, 1);
  assert.match(environment.prompts[0].content, /Sacrificio/u);
  assert.match(plain(message.content), /Custo em HP/u);
  assert.doesNotMatch(message.content, /Custo em EA/u);
});

test("HP insuficiente impede o ataque e a publicação sem tocar em EA", async () => {
  const current = actor({ hp: 34 });
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "HP: (25+10)" }));
  assert.equal(message, undefined);
  assert.equal(current.system.hp.value, 34);
  assert.equal(current.system.ea.value, 20);
  assert.deepEqual(environment.formulas, []);
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.updates, []);
  assert.equal(environment.warnings.length, 1);
  assert.match(environment.warnings[0], /HP.*35.*34/u);
});

test("custo em HP igual ao saldo permite chegar a zero sem consumir EA", async () => {
  const current = actor({ hp: 35 });
  assert.ok(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 35" })));
  assert.equal(current.system.hp.value, 0);
  assert.equal(current.system.ea.value, 20);
});

test("custo de HP abaixo de um é zero e não grava reservas", async () => {
  const current = actor({ hp: 0, owner: false });
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 0.9" }));
  assert.ok(message);
  assert.match(plain(message.content), /Custo em HP 0 HP/u);
  assert.deepEqual(environment.updates, []);
  assert.equal(current.system.ea.value, 20);
});

for (const cost of ["HP:", "HP:   ", "HP: -0.2", "HP: 1 / 0", "HP: 1d0"]) {
  test(`custo HP inválido ${JSON.stringify(cost)} não altera reservas nem publica`, async () => {
    const current = actor();
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat (${failure}) devolve o HP debitado sem tocar em EA`, async () => {
    const current = actor();
    environment.chatFailure = failure;
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 35.9" })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, [{ "system.hp.value": 65 }, { "system.hp.value": 100 }]);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("custo positivo de HP exige permissão na própria ficha", async () => {
  const current = actor({ owner: false });
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 5" })), undefined);
  assert.equal(current.system.hp.value, 100);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
  assert.equal(environment.errors.length, 1);
});

test("falha ao gravar HP não publica nem tenta reembolsar um débito não concluído", async () => {
  const current = actor();
  environment.updateFailure = true;
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 35" })), undefined);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 65 }]);
  assert.equal(current.system.hp.value, 100);
  assert.equal(current.system.ea.value, 20);
  assert.deepEqual(environment.messages, []);
});

for (const cost of ["HP: 25 | EA: 10", " ea : 10 | hP : 25 "]) {
  test(`custo misto ${JSON.stringify(cost)} grava HP e EA juntos na mesma ficha`, async () => {
    const current = actor();
    const movement = item({ cost });
    const message = await NexusFormulaEngine.rollItem(current, movement);
    assert.ok(message);
    assert.equal(current.system.hp.value, 75);
    assert.equal(current.system.ea.value, 10);
    assert.equal(movement.system.cost, cost);
    assert.deepEqual(environment.updates, [{ "system.hp.value": 75, "system.ea.value": 10 }]);
    assert.deepEqual(environment.prompts, []);
    assert.match(plain(message.content), /Custo em HP 25 HP/u);
    assert.match(plain(message.content), /Custo em EA 10 EA/u);
  });
}

test("parcelas de custo compartilham parâmetro e perguntam seu valor uma única vez", async () => {
  const current = actor();
  environment.values = [{ value: "5" }];
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: @{Gasto} * 2 | EA: Gasto + 1" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 90);
  assert.equal(current.system.ea.value, 14);
  assert.equal(environment.prompts.length, 1);
  assert.match(environment.prompts[0].content, /Gasto/u);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 90, "system.ea.value": 14 }]);
});

test("cada parcela com dado é rolada e arredondada antes do débito conjunto", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 1d6 / 2.2 | EA: 1d6 / 2" }));
  assert.ok(message);
  assert.deepEqual(totals(message), [2, 3]);
  assert.equal(current.system.hp.value, 98);
  assert.equal(current.system.ea.value, 17);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 98, "system.ea.value": 17 }]);
  assert.match(plain(message.content), /Custo em HP/u);
  assert.match(plain(message.content), /Custo em EA/u);
});

for (const balances of [{ hp: 24, ea: 20 }, { hp: 100, ea: 9 }]) {
  test(`uma reserva insuficiente (${JSON.stringify(balances)}) bloqueia todo o custo misto`, async () => {
    const current = actor(balances);
    const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "HP: 25 | EA: 10" }));
    assert.equal(message, undefined);
    assert.equal(current.system.hp.value, balances.hp);
    assert.equal(current.system.ea.value, balances.ea);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.formulas, []);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.warnings.length, balances.hp < 25 ? 1 : 0);
    assert.equal(environment.confirmations.length, balances.ea < 10 ? 1 : 0);
  });
}

for (const cost of ["HP: 25 | EA: 1 / 0", "HP: 1 / 0 | EA: 10", "HP: 25 | EA: -1",
  "HP: 25 |", "| EA: 10", "HP: 25 || EA: 10", "HP: | EA: 10"]) {
  test(`parcela inválida em ${JSON.stringify(cost)} não debita nenhuma reserva nem rola ataque`, async () => {
    const current = actor();
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.formulas, []);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("parcelas repetidas somam o gasto da reserva antes de verificar o saldo", async () => {
  const current = actor();
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "HP: 60 | HP: 60" }));
  assert.equal(message, undefined);
  assert.equal(current.system.hp.value, 100);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.formulas, []);
  assert.deepEqual(environment.messages, []);
  assert.match(environment.warnings[0], /120.*100/u);
});

test("parcelas repetidas válidas são arredondadas e agrupadas em uma atualização", async () => {
  const current = actor();
  assert.ok(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 10.9 | HP: 20.9 | EA: 2.9 | EA: 3.9" })));
  assert.equal(current.system.hp.value, 70);
  assert.equal(current.system.ea.value, 15);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 70, "system.ea.value": 15 }]);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat (${failure}) restitui HP e EA juntos`, async () => {
    const current = actor();
    environment.chatFailure = failure;
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 10" })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(current.system.ea.value, 20);
    assert.deepEqual(environment.updates, [
      { "system.hp.value": 75, "system.ea.value": 10 }, { "system.hp.value": 100, "system.ea.value": 20 }
    ]);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("falha na atualização conjunta não publica nem tenta restituir um débito inexistente", async () => {
  const current = actor();
  environment.updateFailure = true;
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 10" })), undefined);
  assert.equal(current.system.hp.value, 100);
  assert.equal(current.system.ea.value, 20);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 75, "system.ea.value": 10 }]);
  assert.deepEqual(environment.messages, []);
});

function linkedShikigami({ ea = 50, owner = true } = {}) {
  const invoker = actor({ ea, owner });
  invoker.id = "invoker";
  invoker.uuid = "Actor.invoker";
  game.actors.set(invoker.id, invoker);
  const current = actor({ type: "shikigami" });
  current.id = "summon";
  current.uuid = "Actor.summon";
  current.system.invokerId = invoker.id;
  delete current.system.ea;
  return { current, invoker };
}

for (const linked of [true, false]) {
  test(`shikigami ${linked ? "vinculado" : "sem invocador"} paga HP próprio sem gastar EA do jogador`, async () => {
    const { current, invoker } = linkedShikigami({ owner: false });
    if (!linked) current.system.invokerId = "";
    const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: (25+10)" }));
    assert.ok(message);
    assert.equal(current.system.hp.value, 65);
    assert.equal(invoker.system.hp.value, 100);
    assert.equal(invoker.system.ea.value, 50);
    assert.equal("ea" in current.system, false);
    assert.deepEqual(environment.updates, [{ "system.hp.value": 65 }]);
    assert.match(plain(message.content), /Custo em HP 35 HP/u);
    assert.deepEqual(environment.errors, []);
  });
}

test("custo misto do shikigami cobra seu HP e a EA do invocador", async () => {
  const { current, invoker } = linkedShikigami();
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 10" }));
  assert.ok(message);
  assert.equal(current.system.hp.value, 75);
  assert.equal(invoker.system.hp.value, 100);
  assert.equal(invoker.system.ea.value, 40);
  assert.equal("ea" in current.system, false);
  assert.deepEqual(environment.updates, [{ "system.hp.value": 75 }, { "system.ea.value": 40 }]);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat (${failure}) restitui o HP do shikigami e a EA do invocador`, async () => {
    const { current, invoker } = linkedShikigami();
    const updates = [];
    for (const payer of [current, invoker]) {
      const update = payer.update.bind(payer);
      payer.update = async changes => { updates.push({ payer: payer.id, changes }); return update(changes); };
    }
    environment.chatFailure = failure;
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 10" })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(invoker.system.ea.value, 50);
    assert.equal(invoker.system.hp.value, 100);
    assert.equal("ea" in current.system, false);
    assert.deepEqual(updates.filter(update => update.payer === current.id).map(update => update.changes),
      [{ "system.hp.value": 75 }, { "system.hp.value": 100 }]);
    assert.deepEqual(updates.filter(update => update.payer === invoker.id).map(update => update.changes),
      [{ "system.ea.value": 40 }, { "system.ea.value": 50 }]);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

for (const failure of ["throw", "cancel"]) {
  test(`falha no segundo débito (${failure}) do custo misto reverte o primeiro`, async () => {
    const { current, invoker } = linkedShikigami();
    const attempts = [];
    for (const payer of [current, invoker]) {
      const update = payer.update.bind(payer);
      payer.update = async changes => {
        attempts.push({ payer: payer.id, changes });
        if (attempts.length === 2) {
          if (failure === "throw") throw new Error("Falha de rede no segundo débito");
          return null;
        }
        return update(changes);
      };
    }
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "HP: 25 | EA: 10" })), undefined);
    assert.equal(current.system.hp.value, 100);
    assert.equal(invoker.system.ea.value, 50);
    assert.equal(invoker.system.hp.value, 100);
    assert.equal("ea" in current.system, false);
    assert.equal(attempts.length, 3);
    assert.equal(attempts[2].payer, attempts[0].payer);
    assert.deepEqual(attempts[2].changes, attempts[0].payer === current.id
      ? { "system.hp.value": 100 } : { "system.ea.value": 50 });
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("personagem e shikigami dividem a EA: 50 menos 20 menos 20 resulta em 10", async () => {
  const { current, invoker } = linkedShikigami();
  assert.ok(await NexusFormulaEngine.rollItem(invoker, item({ cost: "20" })));
  assert.equal(invoker.system.ea.value, 30);
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20 + FOR", cost: "20" }));
  assert.ok(message);
  assert.equal(invoker.system.ea.value, 10);
  assert.equal("ea" in current.system, false);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 30 }, { "system.ea.value": 10 }]);
  assert.deepEqual(message.speaker, { actor: "summon" });
  assert.match(plain(message.content), /Custo em EA 20 EA/u);
  assert.deepEqual(totals(message), [13], "ataque continua usando o atributo do shikigami");
});

test("cancelar uso com EA insuficiente do invocador impede o ataque e o chat", async () => {
  const { current, invoker } = linkedShikigami({ ea: 10 });
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "20" })), undefined);
  assert.equal(invoker.system.ea.value, 10);
  assert.deepEqual(environment.formulas, []);
  assert.deepEqual(environment.messages, []);
  assert.deepEqual(environment.updates, []);
  assert.equal(environment.confirmations.length, 1);
  assert.match(environment.confirmations[0].content, /20[\s\S]*10/u);
});

test("shikigami com custo acima da EA zera o invocador e anuncia o desmaio dele", async () => {
  const { current, invoker } = linkedShikigami({ ea: 70 });
  current.name = "Shikigami";
  invoker.name = "Invocador <Nexus>";
  environment.confirmationValues = [true];
  const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "120" }));
  assert.ok(message);
  assert.equal(invoker.system.ea.value, 0);
  assert.equal("ea" in current.system, false);
  assert.equal(current.system.hp.value, 100);
  assert.deepEqual(environment.updates, [{ "system.ea.value": 0 }]);
  assert.deepEqual(message.speaker, { actor: "summon" });
  assert.match(plain(message.content), /Invocador &lt;Nexus&gt; está desmaiado\./u);
  assert.doesNotMatch(plain(message.content), /Shikigami está desmaiado/u);
});

for (const changed of ["vínculo", "permissão do invocador", "permissão do shikigami"]) {
  test(`revalida ${changed} após confirmação de EA insuficiente`, async () => {
    const { current, invoker } = linkedShikigami({ ea: 70 });
    const other = actor({ ea: 150 });
    other.id = "other";
    game.actors.set(other.id, other);
    environment.confirmationValues = [() => {
      if (changed === "vínculo") current.system.invokerId = other.id;
      if (changed === "permissão do invocador") invoker.isOwner = false;
      if (changed === "permissão do shikigami") current.isOwner = false;
      return true;
    }];
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost: "120" })), undefined);
    assert.equal(invoker.system.ea.value, 70);
    assert.equal(other.system.ea.value, 150);
    assert.deepEqual(environment.formulas, []);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
    assert.equal(environment.errors.length, 1);
  });
}

test("custo do shikigami resolve variáveis, atributos próprios e floor antes de debitar o invocador", async () => {
  const { current, invoker } = linkedShikigami();
  environment.values = [{ value: "2.9" }];
  const message = await NexusFormulaEngine.rollItem(current, item({ cost: "Bonus + FOR", effect: '"DPT 2.5"' }));
  assert.ok(message);
  assert.equal(environment.prompts.length, 1);
  assert.equal(invoker.system.ea.value, 45);
  assert.match(plain(message.content), /Custo em EA 5 EA/u);
  assert.match(plain(message.content), /DPT 2.5/u);
  assert.equal("ea" in current.system, false);
});

for (const invalidLink of ["ausente", "apagado", "tipo incorreto"]) {
  test(`custo positivo exige invocador válido: ${invalidLink}`, async () => {
    const { current, invoker } = linkedShikigami();
    if (invalidLink === "ausente") current.system.invokerId = "";
    if (invalidLink === "apagado") game.actors.delete(invoker.id);
    if (invalidLink === "tipo incorreto") invoker.type = "curse";
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "5" })), undefined);
    assert.equal(invoker.system.ea.value, 50);
    assert.deepEqual(environment.messages, []);
    assert.deepEqual(environment.updates, []);
    assert.equal(environment.errors.length + environment.warnings.length, 1);
  });
}

test("shikigami sem vínculo ainda pode publicar movimento gratuito ou sem custo", async () => {
  const { current } = linkedShikigami();
  current.system.invokerId = "";
  for (const cost of ["", "0", "0.9"]) {
    assert.ok(await NexusFormulaEngine.rollItem(current, item({ attack: "1d20", cost })));
  }
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.errors, []);
  assert.deepEqual(environment.warnings, []);
});

test("não pode gastar EA de invocador sem permissão de edição", async () => {
  const { current, invoker } = linkedShikigami({ owner: false });
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "5" })), undefined);
  assert.equal(invoker.system.ea.value, 50);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
  assert.equal(environment.errors.length, 1);
});

test("custo positivo continua exigindo edição do próprio shikigami", async () => {
  const { current, invoker } = linkedShikigami();
  current.isOwner = false;
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "5" })), undefined);
  assert.equal(invoker.system.ea.value, 50);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
});

for (const invalidCost of ["texto", "-1", "1 / 0", "1d0"]) {
  test(`custo inválido do shikigami não gasta EA: ${invalidCost}`, async () => {
    const { current, invoker } = linkedShikigami();
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: invalidCost })), undefined);
    assert.equal(invoker.system.ea.value, 50);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
  });
}

test("cancelar variável de custo do shikigami não publica nem debita", async () => {
  const { current, invoker } = linkedShikigami();
  environment.values = [null];
  assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "Bonus * 2" })), undefined);
  assert.equal(invoker.system.ea.value, 50);
  assert.deepEqual(environment.updates, []);
  assert.deepEqual(environment.messages, []);
});

for (const failure of ["throw", "cancel"]) {
  test(`falha de chat do shikigami (${failure}) reembolsa somente o invocador`, async () => {
    const { current, invoker } = linkedShikigami();
    environment.chatFailure = failure;
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "20" })), undefined);
    assert.equal(invoker.system.ea.value, 50);
    assert.equal("ea" in current.system, false);
    assert.deepEqual(environment.updates, [{ "system.ea.value": 30 }, { "system.ea.value": 50 }]);
    assert.deepEqual(environment.messages, []);
  });
}

for (const changedLink of ["substituído", "apagado", "permissão revogada"]) {
  test(`revalida invocador após prompt: ${changedLink}`, async () => {
    const { current, invoker } = linkedShikigami();
    const other = actor({ ea: 80 });
    other.id = "other";
    game.actors.set(other.id, other);
    foundry.applications.api.DialogV2.input = async () => {
      if (changedLink === "substituído") current.system.invokerId = other.id;
      if (changedLink === "apagado") game.actors.delete(invoker.id);
      if (changedLink === "permissão revogada") invoker.isOwner = false;
      return { value: "5" };
    };
    assert.equal(await NexusFormulaEngine.rollItem(current, item({ cost: "Bonus * 2" })), undefined);
    assert.equal(invoker.system.ea.value, 50);
    assert.equal(other.system.ea.value, 80);
    assert.deepEqual(environment.updates, []);
    assert.deepEqual(environment.messages, []);
  });
}

// Integração opcional com os fontes nativos instalados; os demais testes não dependem do Foundry.
const foundryRoot = [process.env.FOUNDRY_APP_PATH,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,
    "Programs/Foundry Virtual Tabletop/resources/app")]
  .find(root => root && fs.existsSync(path.join(root, "client/dice/roll.mjs")));
test("Foundry 14 nativo: floor mantém dados, tooltip, serialização e chat consistentes", {
  skip: !foundryRoot
}, async () => {
  const require = createRequire(import.meta.url);
  const peggy = require(path.join(foundryRoot, "node_modules/peggy"));
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@common/")) specifier = pathToFileURL(path.join(foundryRoot, "common", specifier.slice(8))).href;
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url.endsWith(".pegjs")) return { format: "module", shortCircuit: true,
        source: peggy.generate(fs.readFileSync(fileURLToPath(url), "utf8"), { output: "source", format: "es" }) };
      return next(url, context);
    }
  });
  try {
    await import(pathToFileURL(path.join(foundryRoot, "common/server.mjs")));
    const NativeRoll = (await import(pathToFileURL(path.join(foundryRoot, "client/dice/roll.mjs")))).default;
    const terms = await import(pathToFileURL(path.join(foundryRoot, "client/dice/terms/_module.mjs")));
    const RollParser = (await import(pathToFileURL(path.join(foundryRoot, "client/dice/parser.mjs")))).default;
    const RollGrammar = await import(pathToFileURL(path.join(foundryRoot, "client/dice/grammar.pegjs")));
    foundry.dice = { Roll: NativeRoll, terms, RollParser, RollGrammar };
    globalThis.Roll = NativeRoll;
    globalThis.CONFIG = { debug: { dice: false, rollParsing: false }, Dice: {
      rolls: [NativeRoll], parser: RollParser, functions: {}, termTypes: terms,
      terms: { d: terms.Die, c: terms.Coin, f: terms.FateDie }, randomUniform: () => 0.5,
      fulfillment: { defaultMethod: "digital", methods: { digital: { interactive: false } } }
    } };
    game.settings.get = (_scope, key) => key === "messageMode" ? "blind" : {};
    const renderContexts = [];
    foundry.applications = { api: { DialogV2: { input: async () => ({ value: "0" }) } }, handlebars: {
      async renderTemplate(template, context) {
        renderContexts.push({ template, context });
        return template.endsWith("tooltip.hbs") ? "<div>tooltip</div>" : `<span>${context.total}</span>`;
      }
    } };
    const current = actor();
    const message = await NexusFormulaEngine.rollItem(current, item({ attack: "1d20 / 3 + 1.9",
      cost: "1d20 / 3", effect: "Valor: 1d20 + min(4.8, 7.2) / 2" }));
    assert.ok(message);
    assert.deepEqual(totals(message), [5, 3, 12]);
    assert.equal(current.system.ea.value, 17);
    const cards = renderContexts.filter(render => render.template === NativeRoll.CHAT_TEMPLATE);
    assert.equal(cards.length, 3);
    assert(cards.every(({ context }) => !context.formula.startsWith("floor(")));
    assert(message.rolls.every(json => JSON.parse(json).formula.startsWith("floor(")));
    for (const json of message.rolls) {
      const restored = NativeRoll.fromJSON(json);
      assert.equal(restored.dice.length, 1);
      assert.equal(restored.dice[0].results[0].result, 10);
      assert(Number.isInteger(restored.total));
      assert.equal((await restored._prepareChatRenderContext({ isPrivate: false })).total, restored.total);
    }
    const tooltips = renderContexts.filter(render => render.template.endsWith("tooltip.hbs"));
    assert(tooltips.length >= 3);
    assert(tooltips.every(({ context }) => context.parts[0].rolls[0].result === "10"));
    const functions = await NexusFormulaEngine.rollItem(actor(), item({
      attack: "1d20 + ceil(1,5) + min(4.8, 7.2)", cost: "max(1.2, 2.9)",
      effect: "A: sqrt(6,25) * 3 | B: floor(7 / 2) + 0.9 | C: ceil(7 / 2) + 0.9"
    }));
    assert.deepEqual(totals(functions), [16]);
    assert.match(plain(functions.content), /Custo em EA 2 EA A: 7 B: 3 C: 4/u);
    const explicit = await NexusFormulaEngine.rollItem(actor(), item({ attack: "floor(1d20 / 3) + 1.9" }));
    assert.deepEqual(totals(explicit), [4]);
    assert.equal(renderContexts.filter(render => render.template === NativeRoll.CHAT_TEMPLATE).at(-1).context.formula,
      "floor(1d20 / 3) + 1.9");
    const explicitRoll = NativeRoll.fromJSON(explicit.rolls[0]);
    assert.equal(explicitRoll.formula, "floor(floor(1d20 / 3) + 1.9)");
    assert.equal(explicitRoll.dice[0].results[0].result, 10);

    const setFaces = faces => {
      const pending = [...faces];
      CONFIG.Dice.randomUniform = () => {
        assert.notEqual(pending.length, 0, "não deve lançar dados adicionais");
        return 1 - ((pending.shift() - 0.5) / 20);
      };
      return () => assert.deepEqual(pending, [], "todos os dados previstos foram lançados");
    };
    let assertAllFacesRolled = setFaces([3, 17]);
    const advantageMovement = item({ attack: "2d20 + DES" });
    const advantage = await NexusFormulaEngine.rollItem(actor(), advantageMovement);
    assertAllFacesRolled();
    assert.deepEqual(totals(advantage), [21]);
    assert.equal(advantageMovement.system.attack, "2d20 + DES");
    const advantageRoll = NativeRoll.fromJSON(advantage.rolls[0]);
    assert.equal(advantageRoll.formula, "floor(2d20kh1 + 4)");
    assert.deepEqual(advantageRoll.dice[0].results.map(result => result.result), [3, 17]);
    assert.deepEqual(advantageRoll.dice[0].results.filter(result => result.active).map(result => result.result), [17]);
    assert.equal(advantageRoll.dice[0].results[0].discarded, true);
    assert.equal((await advantageRoll._prepareChatRenderContext({ isPrivate: false })).total, 21);
    const advantageTooltip = renderContexts.filter(render => render.template.endsWith("tooltip.hbs")).at(-1).context;
    assert.deepEqual(advantageTooltip.parts[0].rolls.map(result => result.result), ["3", "17"]);
    assert.match(advantageTooltip.parts[0].rolls[0].classes, /\bdiscarded\b/u);
    assert.doesNotMatch(advantageTooltip.parts[0].rolls[1].classes, /\bdiscarded\b/u);
    assert.deepEqual(advantage.flags["nexus-jjk"].criticalRollIndexes, [0]);
    assert.equal(hasCriticalD20(advantage), false);

    assertAllFacesRolled = setFaces([2, 11, 4, 19, 7]);
    const fiveDiceAdvantage = await NexusFormulaEngine.rollItem(actor(), item({ attack: "5d20 + DES" }));
    assertAllFacesRolled();
    assert.deepEqual(totals(fiveDiceAdvantage), [23]);
    const fiveDiceRoll = NativeRoll.fromJSON(fiveDiceAdvantage.rolls[0]);
    assert.equal(fiveDiceRoll.dice[0].results.length, 5);
    assert.deepEqual(fiveDiceRoll.dice[0].results.filter(result => result.active).map(result => result.result), [19]);
    assert.equal(fiveDiceRoll.dice[0].results.filter(result => result.discarded).length, 4);

    assertAllFacesRolled = setFaces([20, 3]);
    const criticalAdvantage = await NexusFormulaEngine.rollItem(actor(), item({ attack: "2d20 + DES" }));
    assertAllFacesRolled();
    assert.deepEqual(totals(criticalAdvantage), [24]);
    assert.equal(hasCriticalD20(criticalAdvantage), true);
    assertAllFacesRolled = setFaces([20, 3]);
    const manualDisadvantage = await new NativeRoll("2d20kl1").evaluate({ allowInteractive: false });
    assertAllFacesRolled();
    assert.equal(manualDisadvantage.total, 3);
    assert.equal(hasCriticalD20({ rolls: [JSON.stringify(manualDisadvantage)] }), false);

    assertAllFacesRolled = setFaces([2, 11, 4, 19, 7, 2, 11, 4, 19, 7]);
    const summedActor = actor({ ea: 100 });
    const summedCostAndEffect = await NexusFormulaEngine.rollItem(summedActor,
      item({ cost: "5d20", effect: "Dano: 5d20" }));
    assertAllFacesRolled();
    assert.deepEqual(totals(summedCostAndEffect), [43, 43]);
    assert.equal(summedActor.system.ea.value, 57);
    for (const json of summedCostAndEffect.rolls) {
      const summed = NativeRoll.fromJSON(json);
      assert.equal(summed.formula, "floor(5d20)");
      assert.equal(summed.dice[0].results.filter(result => result.active).length, 5);
    }
    assert.deepEqual(environment.errors, []);
  } finally { hooks.deregister(); }
});

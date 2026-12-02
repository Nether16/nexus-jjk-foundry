import assert from "node:assert/strict";
import test from "node:test";
import {
  NEXUS_LEARNED_TECHNIQUES,
  getLearnedTechnique,
  getLearnedTechniqueView,
  learnedTechniqueData
} from "../module/learned-techniques.mjs";

const entry = key => NEXUS_LEARNED_TECHNIQUES.find(technique => technique.key === key);
const item = (key, level = 1) => ({ type: "technique",
  flags: { "nexus-jjk": { learnedTechnique: { key, level } } } });

test("catálogo cobre as técnicas aprendidas sem criar patamares para técnicas que não os possuem", () => {
  const stages = { battojutsu: 1, naturalmente_reverso: 1, reforco: 2, leitura: 2, cortina: 1, expansao_dominio: 1,
    dominio_simples: 3, cesta_vime: 1, petala_caida: 1, ear: 1 };
  assert.deepEqual(NEXUS_LEARNED_TECHNIQUES.map(technique => technique.key).sort(), Object.keys(stages).sort());
  for (const technique of NEXUS_LEARNED_TECHNIQUES) {
    assert.equal(technique.levels.length, stages[technique.key]);
    assert.deepEqual(technique.levels.map(stage => stage.value), Array.from({ length: stages[technique.key] }, (_, i) => i + 1));
    assert.ok(technique.name && technique.group && technique.description);
    assert.ok(technique.levels.every(stage => stage.title && stage.content));
  }
});

test("Battojutsu tem opção própria e conserva o primeiro patamar legado do Domínio Simples", () => {
  const batto = learnedTechniqueData("battojutsu");
  assert.equal(batto.name, "Battojutsu");
  assert.equal(entry("battojutsu").group, "Técnicas Base");
  assert.equal(entry("battojutsu").levels[0].content, entry("dominio_simples").levels[0].content);
  assert.match(batto.system.description, /Sem Inata/u);
  assert.match(batto.system.description, /50 EA \(\+20 por nível\)/u);
  assert.match(batto.system.description, /Manutenção/u);
  assert.equal(getLearnedTechniqueView(item("battojutsu")).hasLearnedLevels, false);
  assert.equal(getLearnedTechniqueView(item("dominio_simples", 3)).visibleLearnedLevels.length, 3);
});

test("Naturalmente Reverso conserva usos, tabelas e seu limite de 80 EAR", () => {
  const natural = learnedTechniqueData("naturalmente_reverso");
  assert.equal(natural.name, "Naturalmente Reverso");
  assert.equal(entry("naturalmente_reverso").group, "Técnicas Base");
  for (const text of ["Uso interno", "Uso externo ofensivo", "3 HP para cada EAR", "estabilizado", "80 EAR",
    "Tabela 01 — Uso interno", "Tabela 02 — Uso externo", "Grau IV", "Grau III", "Grau II", "Grau I"])
    assert.ok(natural.system.description.includes(text), text);
  assert.equal(getLearnedTechniqueView(item("naturalmente_reverso")).hasLearnedLevels, false);
  assert.equal(getLearnedTechnique(JSON.parse(JSON.stringify(natural))).key, "naturalmente_reverso");
  assert.equal(entry("ear").name, "Energia Amaldiçoada Reversa (EAR)");
});

test("Reforço conserva tabelas ofensiva e defensiva e o segundo patamar de Energia Única", () => {
  const first = learnedTechniqueData("reforco", 1).system.description;
  const second = learnedTechniqueData("reforco", 2).system.description;
  assert.match(first, /Reforço Ofensivo/u);
  assert.match(first, /Reforço Defensivo/u);
  for (const requirement of ["3 Jujutsu", "7 Jujutsu", "12 Jujutsu", "20 Jujutsu", "28 Jujutsu"]) {
    assert.ok(first.includes(requirement), requirement);
  }
  assert.doesNotMatch(first, /Energia Única/u);
  assert.match(second, /Energia Única/u);
  assert.match(second, /Mestre Sistematizador/u);
  assert.ok(second.includes(entry("reforco").levels[0].content));
});

test("Leitura conserva os dois patamares e suas faixas de nível até 20", () => {
  const technique = entry("leitura");
  for (const stage of technique.levels) {
    for (const range of ["01 a 04", "05 a 09", "10 a 14", "15 a 20"]) assert.ok(stage.content.includes(range), range);
  }
  assert.match(technique.levels[0].content, /20 EA/u);
  assert.match(technique.levels[0].content, /100 EA/u);
  assert.match(technique.levels[1].content, /Ação Reativa/u);
  assert.match(technique.levels[1].content, /200 EA/u);
});

test("EAR conserva conversões e limites sem transformar graus em níveis novos", () => {
  const technique = entry("ear");
  assert.equal(technique.levels.length, 1);
  const description = learnedTechniqueData("ear").system.description;
  assert.match(description, /Uso Interno/u);
  assert.match(description, /Uso Externo/u);
  for (const grade of ["Grau IV", "Grau III", "Grau II", "Grau I"]) assert.ok(description.includes(grade), grade);
  assert.match(description, /Limitação de Uso/u);
});

test("técnica legada, chave desconhecida e flags de outro tipo de item permanecem custom", () => {
  const custom = { type: "technique", name: "Minha técnica", system: { description: "Texto próprio" } };
  assert.equal(getLearnedTechnique(custom), null);
  assert.equal(getLearnedTechniqueView(custom), null);
  assert.equal(getLearnedTechnique(item("nao-existe", 1)), null);
  assert.equal(getLearnedTechnique({ ...item("reforco"), type: "equipment" }), null);
  assert.equal(getLearnedTechnique({ flags: { "nexus-jjk": { learnedTechnique: [] } } }), null);
  assert.throws(() => learnedTechniqueData("__proto__"));
});

test("a leitura de flags usa o documento Foundry e normaliza o nível sem alterar o item salvo", () => {
  const current = { type: "technique", getFlag: (scope, flag) => {
    assert.equal(scope, "nexus-jjk");
    assert.equal(flag, "learnedTechnique");
    return { key: "reforco", level: 99 };
  } };
  assert.equal(getLearnedTechnique(current).level, 2);
  const below = item("leitura", -9);
  assert.equal(getLearnedTechnique(below).level, 0);
  assert.equal(below.flags["nexus-jjk"].learnedTechnique.level, -9);
  assert.equal(getLearnedTechnique(item("reforco", NaN)).level, 1);
});

test("níveis visíveis são cumulativos e clicar para zero pode recolher todo o progresso", () => {
  const first = getLearnedTechniqueView(item("dominio_simples", 1));
  const third = getLearnedTechniqueView(item("dominio_simples", 3));
  const none = getLearnedTechniqueView(item("dominio_simples", 0));
  assert.equal(first.visibleLearnedLevels.length, 1);
  assert.equal(third.visibleLearnedLevels.length, 3);
  assert.deepEqual(third.learnedLevels.map(stage => stage.selected), [false, false, true]);
  assert.equal(third.hasLearnedLevels, true);
  assert.equal(none.visibleLearnedLevels.length, 0);
  assert.ok(none.learnedDescription);
  assert.ok(none.learnedLevels.every(stage => !stage.selected));
  assert.equal(getLearnedTechniqueView(item("ear")).hasLearnedLevels, false);
});

test("payload conserva identidade e descrição legível ao exportar e reimportar JSON", () => {
  const data = learnedTechniqueData("leitura", 2);
  const restored = JSON.parse(JSON.stringify(data));
  assert.equal(restored.type, "technique");
  assert.equal(getLearnedTechnique(restored).key, "leitura");
  assert.equal(getLearnedTechnique(restored).level, 2);
  assert.ok(restored.system.description.includes(entry("leitura").levels[0].content));
  assert.ok(restored.system.description.includes(entry("leitura").levels[1].content));
});

test("payloads e seleção visual não contaminam o catálogo ou outros itens", () => {
  const first = learnedTechniqueData("reforco", 1);
  first.flags["nexus-jjk"].learnedTechnique.level = 0;
  first.system.description = "Mudança local";
  const second = learnedTechniqueData("reforco", 1);
  assert.equal(second.flags["nexus-jjk"].learnedTechnique.level, 1);
  assert.notEqual(second.system.description, "Mudança local");
  const view = getLearnedTechniqueView(item("reforco", 2));
  view.learnedLevels[0].selected = true;
  assert.deepEqual(getLearnedTechniqueView(item("reforco", 2)).learnedLevels.map(stage => stage.selected), [false, true]);
});

test("descrição da aprendida vem das regras, não de HTML adulterado no item", () => {
  const current = { ...item("leitura", 1), system: { description: '<script>alert("injetado")</script>' } };
  const view = getLearnedTechniqueView(current);
  assert.doesNotMatch(view.learnedDescription + view.visibleLearnedLevels.map(stage => stage.content).join(""), /injetado/u);
  assert.match(view.learnedDescription, /Percepção Ocultista/u);
});

let importId = 0;
const setProperty = (target, path, value) => {
  const parts = path.split(".");
  const final = parts.pop();
  for (const part of parts) target = target[part] ??= {};
  target[final] = structuredClone(value);
};
function applyChanges(target, changes) {
  for (const [key, value] of Object.entries(changes)) {
    if (key.includes(".")) setProperty(target, key, value);
    else if (value && typeof value === "object" && !Array.isArray(value)) applyChanges(target[key] ??= {}, value);
    else target[key] = value;
  }
}
class Items extends Map {
  [Symbol.iterator]() { return this.values(); }
  filter(callback) { return [...this.values()].filter(callback); }
  find(callback) { return [...this.values()].find(callback); }
  get contents() { return [...this.values()]; }
}

async function setup(t) {
  const originals = new Map(["foundry", "game", "ui"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const calls = { menus: [], pickers: [], creates: [], updates: [], errors: [], warnings: [], choices: [], selections: [] };
  class Application {
    constructor({ document } = {}) {
      this.actor = document;
      this.id = "learned-sheet-test";
      this.isEditable = true;
      this.rendered = true;
      this.position = { top: 0, left: 0 };
      this.element = { querySelectorAll: () => [] };
    }
    async _prepareContext() { return {}; }
    async render() { this.rendered = true; return this; }
    _onClose() { this.rendered = false; }
  }
  globalThis.foundry = {
    utils: { escapeHTML: value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") },
    applications: { sheets: { ActorSheetV2: Application }, api: {
      ApplicationV2: Application, HandlebarsApplicationMixin: Base => class extends Base {},
      DialogV2: {
        async wait(config) { calls.menus.push(config); return calls.choices.shift() ?? null; },
        async input(config) { calls.pickers.push(config); return calls.selections.shift() ?? null; }
      }
    } }
  };
  globalThis.game = { user: { id: "player", isGM: false } };
  globalThis.ui = { notifications: { error: message => calls.errors.push(message), warn: message => calls.warnings.push(message), info: () => {} } };
  const actor = { id: "hero", uuid: "Actor.hero", type: "character", isOwner: true, items: new Items(),
    system: { level: 1, attributes: {}, origin: { key: "feiticeiro" }, knowledgeLevels: {} },
    canUserModify() { return this.isOwner; },
    async createEmbeddedDocuments(type, data) {
      assert.equal(type, "Item");
      calls.creates.push(structuredClone(data));
      return data.map(payload => {
        const current = { ...structuredClone(payload), id: `t${this.items.size + 1}`, parent: this };
        current.uuid = `${this.uuid}.Item.${current.id}`;
        current.getFlag = (scope, key) => current.flags?.[scope]?.[key];
        current.update = async changes => { calls.updates.push(structuredClone(changes)); applyChanges(current, changes); return current; };
        this.items.set(current.id, current);
        return current;
      });
    },
    async updateEmbeddedDocuments() { return []; }
  };
  const { NexusActorSheet } = await import(`../module/sheets/nexus-actor-sheet.mjs?learned-test=${++importId}`);
  const sheet = new NexusActorSheet({ document: actor });
  return { calls, actor, sheet, actions: NexusActorSheet.DEFAULT_OPTIONS.actions };
}
const addTarget = () => ({ dataset: { type: "technique" }, disabled: false, isConnected: true });
const event = () => ({ preventDefault() {}, stopPropagation() {} });
const levelTarget = (id, level) => ({ dataset: { techniqueLevel: String(level) }, closest: () => ({ dataset: { itemId: id } }) });

test("Adicionar técnica Custom mantém o nome e o texto livre do fluxo antigo", async t => {
  const { calls, actor, sheet, actions } = await setup(t);
  calls.choices.push("custom");
  await actions.createItem.call(sheet, event(), addTarget());
  assert.equal(actor.items.size, 1);
  assert.equal(calls.pickers.length, 0);
  assert.equal(getLearnedTechnique([...actor.items][0]), null);
  assert.match([...actor.items][0].name, /Nova Técnica/u);
});

test("Adicionar aprendida cria item com patamar escolhido e descrição das regras", async t => {
  const { calls, actor, sheet, actions } = await setup(t);
  calls.choices.push("learned");
  calls.selections.push({ technique: "reforco:2" });
  await actions.createItem.call(sheet, event(), addTarget());
  assert.equal(actor.items.size, 1);
  const current = [...actor.items][0];
  assert.equal(getLearnedTechnique(current).key, "reforco");
  assert.equal(getLearnedTechnique(current).level, 2);
  assert.match(current.system.description, /Energia Única/u);
  assert.equal(calls.errors.length, 0);
});

test("seletor de técnicas base adiciona Battojutsu e Naturalmente Reverso sem alterar a origem", async t => {
  const { calls, actor, sheet, actions } = await setup(t);
  const before = structuredClone(actor.system);
  for (const key of ["battojutsu", "naturalmente_reverso"]) {
    calls.choices.push("learned");
    calls.selections.push({ technique: `${key}:1` });
    await actions.createItem.call(sheet, event(), addTarget());
    const picker = calls.pickers.at(-1).content;
    assert.match(picker, /optgroup label="Técnicas Base"/u);
    assert.ok(picker.includes(`value="${key}:1"`));
    const current = actor.items.find(current => getLearnedTechnique(current)?.key === key);
    assert.equal(current.name, entry(key).name);
    assert.equal(current.system.description, learnedTechniqueData(key).system.description);
  }
  assert.equal(actor.items.size, 2);
  assert.deepEqual(actor.system, before);
  assert.deepEqual(calls.errors, []);
});

for (const atPicker of [false, true]) {
  test(`cancelar ${atPicker ? "o seletor de aprendida" : "a escolha Custom/Aprendida"} não cria item`, async t => {
    const { calls, actor, sheet, actions } = await setup(t);
    if (atPicker) { calls.choices.push("learned"); calls.selections.push(null); }
    await actions.createItem.call(sheet, event(), addTarget());
    assert.equal(actor.items.size, 0);
    assert.deepEqual(calls.creates, []);
  });
}

test("adicionar aprendida já existente atualiza o nível sem duplicar nem tocar no custom", async t => {
  const { calls, actor, sheet, actions } = await setup(t);
  const [current] = await actor.createEmbeddedDocuments("Item", [learnedTechniqueData("leitura", 1)]);
  const [custom] = await actor.createEmbeddedDocuments("Item", [{ name: "Leitura Amaldiçoada", type: "technique", system: { description: "Meu texto" } }]);
  calls.creates.length = 0;
  calls.choices.push("learned");
  calls.selections.push({ technique: "leitura:2" });
  await actions.createItem.call(sheet, event(), addTarget());
  assert.equal(actor.items.size, 2);
  assert.equal(calls.creates.length, 0);
  assert.equal(getLearnedTechnique(current).level, 2);
  assert.equal(custom.system.description, "Meu texto");
});

test("chips de patamar aumentam, diminuem e zeram como Conhecimentos", async t => {
  const { actor, sheet, actions } = await setup(t);
  const [current] = await actor.createEmbeddedDocuments("Item", [learnedTechniqueData("dominio_simples", 1)]);
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 3));
  assert.equal(getLearnedTechnique(current).level, 3);
  assert.equal(getLearnedTechniqueView(current).visibleLearnedLevels.length, 3);
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 1));
  assert.equal(getLearnedTechnique(current).level, 1);
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 1));
  assert.equal(getLearnedTechnique(current).level, 0);
});

test("somente técnicas aprendidas com patamares aceitam mudanças de nível válidas", async t => {
  const { actor, sheet, actions, calls } = await setup(t);
  const [custom, learned] = await actor.createEmbeddedDocuments("Item", [
    { name: "Minha Técnica", type: "technique", system: { description: "Livre" } },
    learnedTechniqueData("reforco", 1)
  ]);
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(custom.id, 1));
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(learned.id, 999));
  assert.equal(calls.updates.length, 0);
});

test("somente leitura não abre seleção nem altera aprendidas", async t => {
  const { actor, sheet, actions, calls } = await setup(t);
  const [current] = await actor.createEmbeddedDocuments("Item", [learnedTechniqueData("reforco", 1)]);
  sheet.isEditable = false;
  actor.isOwner = false;
  await actions.createItem.call(sheet, event(), addTarget());
  await actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 2));
  assert.equal(calls.menus.length, 0);
  assert.equal(calls.updates.length, 0);
});

test("perder edição durante o seletor impede criação", async t => {
  const { actor, sheet, actions, calls } = await setup(t);
  calls.choices.push("learned");
  foundry.applications.api.DialogV2.input = async () => {
    sheet.isEditable = false;
    actor.isOwner = false;
    return { technique: "reforco:1" };
  };
  await actions.createItem.call(sheet, event(), addTarget());
  assert.equal(actor.items.size, 0);
});

test("fechar a ficha durante a escolha invalida o resultado antigo do diálogo", async t => {
  const { actor, sheet, actions } = await setup(t);
  foundry.applications.api.DialogV2.wait = async () => {
    sheet._onClose({});
    return "custom";
  };
  await actions.createItem.call(sheet, event(), addTarget());
  assert.equal(actor.items.size, 0);
});

test("cliques consecutivos nos patamares usam a seleção já salva pela ação anterior", async t => {
  const { actor, sheet, actions, calls } = await setup(t);
  const [current] = await actor.createEmbeddedDocuments("Item", [learnedTechniqueData("reforco", 1)]);
  const increase = actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 2));
  const decrease = actions.setTechniqueLevel.call(sheet, event(), levelTarget(current.id, 1));
  await Promise.all([increase, decrease]);
  assert.equal(getLearnedTechnique(current).level, 1);
  assert.equal(calls.updates.length, 2);
});

test("contexto distingue custom preservado de aprendida com descrição cumulativa", async t => {
  const { actor, sheet } = await setup(t);
  await actor.createEmbeddedDocuments("Item", [
    { name: "Minha Técnica", type: "technique", system: { description: "Texto próprio" } },
    learnedTechniqueData("leitura", 2)
  ]);
  const context = await sheet._prepareContext({});
  const [custom, learned] = context.items.technique;
  assert.notEqual(custom.isLearned, true);
  assert.equal(custom.system.description, "Texto próprio");
  assert.equal(learned.isLearned, true);
  assert.equal(learned.visibleLearnedLevels.length, 2);
  assert.ok(learned.learnedDetailsId.includes("learned-sheet-test"));
});

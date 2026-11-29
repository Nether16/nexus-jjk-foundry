import { getShikigamiInvoker } from "./shikigami.mjs";
import { queueResourceUpdates } from "./resource-queue.mjs";

const fallbackRegistrations = new WeakSet();
const ACTOR_TYPES = new Set(["character", "curse", "shikigami"]);

class ResourceCommandError extends Error {}

function requireEditable(actor) {
  if (!actor || !ACTOR_TYPES.has(actor.type) || actor.pack || actor.compendium) {
    throw new ResourceCommandError("Escolha uma ficha de personagem, maldição ou shikigami.");
  }
  if (!actor.isOwner || (typeof actor.canUserModify === "function" && !actor.canUserModify(game.user, "update"))) {
    throw new ResourceCommandError("Você precisa ter permissão para editar essa ficha.");
  }
}

function resourcePayer(actor, resource) {
  requireEditable(actor);
  if (resource !== "ea" || actor.type !== "shikigami") return actor;
  const invoker = getShikigamiInvoker(actor);
  if (!invoker) throw new ResourceCommandError("Vincule um personagem como invocador do Shikigami para alterar sua EA.");
  requireEditable(invoker);
  return invoker;
}

/** Soma ou subtrai um valor; a fila relê o saldo quando chega a sua vez. */
export async function adjustResource(actor, resource, delta) {
  if (!["hp", "ea"].includes(resource) || !Number.isSafeInteger(delta)) {
    throw new ResourceCommandError("Use HP ou EA e uma quantidade inteira válida.");
  }
  const payer = resourcePayer(actor, resource);
  const key = `${resource}:${payer.uuid ?? payer.id}`;
  return queueResourceUpdates([key], async () => {
    if (resourcePayer(actor, resource) !== payer) {
      throw new ResourceCommandError("O invocador do Shikigami mudou. Use o comando novamente.");
    }
    const bar = payer.system?.[resource];
    if (!bar || !Number.isSafeInteger(bar.value) || !Number.isSafeInteger(bar.max) ||
        bar.value < 0 || bar.max < 0 || bar.value > bar.max) {
      throw new ResourceCommandError(`O saldo ou o máximo de ${resource.toUpperCase()} dessa ficha é inválido.`);
    }
    const before = bar.value;
    const value = Math.min(bar.max, Math.max(0, before + delta));
    if (value !== before) {
      const updated = await payer.update({ [`system.${resource}.value`]: value });
      if (!updated) throw new Error(`Não foi possível atualizar ${resource.toUpperCase()} da ficha.`);
    }
    const after = payer.system[resource];
    return { actor: payer, resource, requested: delta, applied: after.value - before,
      before, value: after.value, max: after.max };
  });
}

function selectedActor() {
  const selected = globalThis.canvas?.tokens?.controlled ?? [];
  if (selected.length > 1) throw new ResourceCommandError("Selecione apenas um token para usar /hp ou /ea.");
  if (selected.length === 1) {
    if (!selected[0].actor) throw new ResourceCommandError("O token selecionado não possui uma ficha.");
    return selected[0].actor;
  }
  const actor = game.user?.character;
  if (!actor) throw new ResourceCommandError("Selecione um token ou peça ao mestre para atribuir um personagem ao seu usuário.");
  return actor;
}

function reportError(error) {
  if (error instanceof ResourceCommandError) ui.notifications.warn(error.message);
  else {
    console.error("Nexus JJK | Não foi possível alterar HP ou EA.", error);
    ui.notifications.error(error.message || "Não foi possível alterar HP ou EA.");
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/gu, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function handleResourceCommand(message) {
  let text = String(message ?? "").trim();
  // O fallback aceita um parágrafo simples, sem transformar código citado em comando.
  const paragraph = text.match(/^<p>([^<>]*)<\/p>$/iu);
  if (paragraph) text = paragraph[1].trim();
  if (!/^\/(?:hp|ea)(?:\s|$)/iu.test(text)) return;
  const match = text.match(/^\/(hp|ea)\s+([+-]\d+)\s*$/iu);
  if (!match || !Number.isSafeInteger(Number(match[2]))) {
    ui.notifications.warn("Use /hp -93, /hp +32 ou /ea +34, com sinal e número inteiro.");
    return false;
  }
  try {
    const actor = selectedActor();
    void adjustResource(actor, match[1].toLowerCase(), Number(match[2])).then(result => {
      const signed = `${result.applied >= 0 ? "+" : ""}${result.applied}`;
      ui.notifications.info(`${escapeHTML(result.actor.name)}: ${result.resource.toUpperCase()} ${signed} (${result.value}/${result.max}).`);
    }).catch(reportError);
  } catch (error) {
    reportError(error);
  }
  return false;
}

export function registerResourceCommands() {
  game.nexus ??= {};
  game.nexus.adjustResource = adjustResource;
  const registries = new Set([
    globalThis.foundry?.applications?.sidebar?.tabs?.ChatLog?.CHAT_COMMANDS,
    globalThis.CONFIG?.ui?.chat?.CHAT_COMMANDS
  ].filter(registry => registry && typeof registry === "object"));
  if (registries.size) {
    for (const registry of registries) {
      registry.nexusResources = {
        rgx: /^\s*\/(?:hp|ea)(?:\s|$)[\s\S]*$/iu,
        fn(_command, match) { return handleResourceCommand(match[0]); }
      };
    }
  } else if (!fallbackRegistrations.has(Hooks)) {
    Hooks.on("chatMessage", (_chat, message) => handleResourceCommand(message));
    fallbackRegistrations.add(Hooks);
  }
}

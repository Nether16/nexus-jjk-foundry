import { NexusFormulaEngine, parseMovementCosts } from "./formula-engine.mjs";
import { getShikigamiInvoker } from "./shikigami.mjs";
import { queueResourceUpdates } from "./resource-queue.mjs";

export const movementWrites = new WeakMap();
const rollingActors = new Set();
const chatRegistrations = new WeakSet();
const DEFAULT_ICON = "systems/nexus-jjk/assets/icons/d20Icon.png";
const MOVEMENT_CALL = /^\s*(?:return[^\S\r\n\u2028\u2029]+)?(?:await\s+)?game\s*\.\s*nexus\s*\.\s*rollMovement\s*\(\s*(["'])([^"'\\\r\n\u2028\u2029]+)\1\s*\)\s*;?\s*$/u;
let assignments = Promise.resolve();
let deletions = Promise.resolve();

function warn(message) {
  ui.notifications.warn(message);
}

function reportError(error) {
  console.error("Nexus JJK | Erro na macro de movimento", error);
  ui.notifications.error(error.message || "Não foi possível preparar a macro do movimento.");
}

function escapeHTML(value) {
  return foundry.utils.escapeHTML(String(value ?? ""));
}

async function resolveMovement(itemOrUuid) {
  const uuid = typeof itemOrUuid === "string" ? itemOrUuid : itemOrUuid?.uuid;
  let item;
  try {
    if (uuid) item = await fromUuid(uuid);
  } catch (error) {
    console.warn("Nexus JJK | Movimento indisponível", error);
  }
  const actor = item?.parent;
  if (item?.documentName !== "Item" || item.type !== "attack" ||
      actor?.documentName !== "Actor" || !["character", "curse", "shikigami"].includes(actor.type) ||
      actor.pack || actor.compendium ||
      actor.items.get(item.id) !== item) {
    warn("Este movimento não existe mais ou não pertence a uma ficha de personagem, maldição ou shikigami.");
    return null;
  }
  if (!actor.isOwner) {
    warn("Você precisa poder editar a ficha para usar este movimento.");
    return null;
  }
  return item;
}

async function finishMovementWrites(item) {
  let write;
  while ((write = movementWrites.get(item))) {
    if (await write === false) return false;
    if (movementWrites.get(item) === write) break;
  }
  return true;
}

async function readyMovement(itemOrUuid) {
  if (typeof itemOrUuid === "object" && await finishMovementWrites(itemOrUuid) === false) return null;
  let item = await resolveMovement(itemOrUuid);
  while (item) {
    const write = movementWrites.get(item);
    if (!write) return item;
    if (await finishMovementWrites(item) === false) return null;
    const current = await resolveMovement(item.uuid);
    if (!current) return null;
    if (current === item && movementWrites.get(current) === write) return current;
    item = current;
  }
  return null;
}

/** Movimentos que gastam a mesma reserva aguardam os débitos anteriores. */
async function rollWithResourceQueue(actor, item) {
  const resources = [...new Set(parseMovementCosts(item.system?.cost).map(part => part.resource))].sort();
  const invoker = actor.type === "shikigami" && resources.includes("ea") ? getShikigamiInvoker(actor) : null;
  const keys = resources.map(resource =>
    `${resource}:${resource === "ea" && actor.type === "shikigami" ? invoker?.uuid ?? actor.uuid : actor.uuid}`);
  return queueResourceUpdates(keys, async () => {
    const current = await readyMovement(item.uuid);
    if (!current || current.parent.uuid !== actor.uuid) return;
    const currentResources = [...new Set(parseMovementCosts(current.system?.cost).map(part => part.resource))].sort();
    if (currentResources.join() !== resources.join()) {
      warn("O recurso de custo do movimento mudou. Use o movimento novamente.");
      return;
    }
    if (resources.includes("ea") && actor.type === "shikigami" && getShikigamiInvoker(current.parent) !== invoker) {
      warn("O invocador do shikigami mudou. Use o movimento novamente.");
      return;
    }
    return NexusFormulaEngine.rollItem(current.parent, current);
  });
}

/** Ficha e macro compartilham a mesma trava durante prompts, rolagem e gasto. */
export async function rollMovement(actor, itemOrUuid) {
  let key = actor?.uuid;
  let locked = false;
  if (key) {
    if (rollingActors.has(key)) return;
    rollingActors.add(key);
    locked = true;
  }
  try {
    let item = await resolveMovement(itemOrUuid);
    if (!item || (actor && actor.uuid !== item.parent.uuid)) return;
    if (!locked) {
      key = item.parent.uuid;
      if (rollingActors.has(key)) return;
      rollingActors.add(key);
      locked = true;
    }
    // Uma gravação ou exclusão pode ter substituído a instância do Item enquanto aguardávamos.
    item = await readyMovement(itemOrUuid);
    if (!item || item.parent.uuid !== key) return;
    return await rollWithResourceQueue(item.parent, item);
  } catch (error) {
    reportError(error);
  } finally {
    if (locked) rollingActors.delete(key);
  }
}

function macroCommand(uuid) {
  return `await game.nexus.rollMovement(${JSON.stringify(uuid)});`;
}


function chatMacroCommand(uuid) {
  return `/nexus-movimento ${uuid}`;
}

function handleMovementCommand(message) {
  let text = String(message ?? "").trim();
  const paragraph = text.match(/^<p>([^<>]*)<\/p>$/iu);
  if (paragraph) text = paragraph[1].trim();
  if (!/^\/nexus-movimento(?:\s|$)/iu.test(text)) return;
  const match = text.match(/^\/nexus-movimento\s+([A-Za-z0-9._-]+)\s*$/iu);
  if (!match) {
    warn("Use /nexus-movimento seguido do UUID do movimento da sua ficha.");
    return false;
  }
  // A mesma execução da ficha mantém propriedade, fórmulas e débitos verificados.
  void rollMovement(null, match[1]);
  return false;
}

function registerMovementChatCommand() {
  const registries = new Set([
    globalThis.foundry?.applications?.sidebar?.tabs?.ChatLog?.CHAT_COMMANDS,
    globalThis.CONFIG?.ui?.chat?.CHAT_COMMANDS
  ].filter(registry => registry && typeof registry === "object"));
  if (registries.size) {
    for (const registry of registries) {
      registry.nexusMovement = {
        rgx: /^\/nexus-movimento(?:\s|$)[\s\S]*$/iu,
        fn(_command, match) { return handleMovementCommand(match[0]); }
      };
    }
  } else if (!chatRegistrations.has(Hooks)) {
    Hooks.on("chatMessage", (_chat, message) => handleMovementCommand(message));
    chatRegistrations.add(Hooks);
  }
}

function macroImage(item) {
  const image = String(item.img ?? "").trim();
  if (!image || /\.(?:mp4|webm|mov|m4v)(?:[?#]|$)/iu.test(image) ||
      /(?:^|\/)icons\/svg\/(?:image|item-bag)\.svg$/iu.test(image)) return DEFAULT_ICON;
  return image;
}

function isOwnMovementMacro(macro, uuid) {
  return (macro.author?.id ?? macro.author) === game.user.id && macro.getFlag("nexus-jjk", "movementUuid") === uuid;
}

function matchesMovementMacro(macro, uuid, command) {
  if (macro?.type === "chat") {
    const linked = macro.getFlag("nexus-jjk", "movementUuid");
    return macro.canExecute && (!linked || linked === uuid) && macro.command === chatMacroCommand(uuid);
  }
  if (macro?.type !== "script" || !macro.canExecute) return false;
  const linked = macro.getFlag("nexus-jjk", "movementUuid");
  if (linked && linked !== uuid) return false;
  // Macros manuais podem variar na escrita da chamada. Compare o UUID sem executar o script.
  return macro.command === command || MOVEMENT_CALL.exec(macro.command)?.[2] === uuid;
}

function findMovementMacro(uuid, slot) {
  const command = macroCommand(uuid);
  const selected = game.macros.get(game.user.hotbar?.[slot]);
  if (matchesMovementMacro(selected, uuid, command)) return selected;

  let fallback;
  for (const macro of game.macros) {
    if (!matchesMovementMacro(macro, uuid, command)) continue;
    if (isOwnMovementMacro(macro, uuid)) return macro;
    fallback ??= macro;
  }
  return fallback;
}

function deleteMovementMacros(uuid) {
  // Relê a coleção na fila para não excluir a mesma macro duas vezes neste cliente.
  const result = deletions.then(async () => {
    let ids = game.macros.filter(macro => macro.getFlag("nexus-jjk", "movementUuid") === uuid &&
      macro.canUserModify(game.user, "delete")).map(macro => macro.id);
    while (ids.length) {
      try {
        await foundry.documents.Macro.implementation.deleteDocuments(ids);
        return;
      } catch (error) {
        // Outro cliente pode ter excluído parte do lote durante a requisição.
        const remaining = ids.filter(id => game.macros.has(id));
        if (remaining.length === ids.length) throw error;
        ids = remaining;
      }
    }
  });
  deletions = result.catch(() => undefined);
  return result;
}

async function removeOrphanedMovementMacros(uuid) {
  const item = await fromUuid(uuid);
  if (item && item.parent?.items.get(item.id) === item) return false;
  await deleteMovementMacros(uuid);
  return true;
}

function hotbarLabel(slot) {
  const macroId = game.user.hotbar?.[slot];
  return macroId ? (game.macros.get(macroId)?.name || "Macro indisponível") : "Livre";
}

async function assign(itemOrUuid, absoluteSlot, confirmReplace = false) {
  if (!["number", "string"].includes(typeof absoluteSlot) ||
      (typeof absoluteSlot === "string" && !absoluteSlot.trim())) {
    throw new Error("Escolha uma posição válida da barra de macros.");
  }
  const slot = Number(absoluteSlot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 50) throw new Error("Escolha uma posição válida da barra de macros.");
  let item = await readyMovement(itemOrUuid);
  if (!item) return;
  let macro = findMovementMacro(item.uuid, slot);

  if (confirmReplace && game.user.hotbar?.[slot] && game.user.hotbar[slot] !== macro?.id) {
    const accepted = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Substituir atalho" },
      content: `<p>Substituir <strong>${escapeHTML(hotbarLabel(slot))}</strong> na página ${Math.ceil(slot / 10)}, tecla ${slot % 10}?</p>`,
      yes: { label: "Substituir" },
      no: { label: "Cancelar" },
      modal: true,
      rejectClose: false
    });
    if (accepted !== true) return;
    item = await readyMovement(item.uuid);
    if (!item) return;
    macro = findMovementMacro(item.uuid, slot);
  }

  const appearance = { name: item.name || "Movimento", img: macroImage(item) };
  if (!macro) {
    const MacroClass = foundry.documents.Macro.implementation;
    if (!MacroClass.canUserCreate(game.user)) {
      throw new Error("Você não tem permissão para criar atalhos nesta mesa.");
    }
    macro = await MacroClass.create({
      ...appearance,
      type: "chat",
      author: game.user.id,
      command: chatMacroCommand(item.uuid),
      ownership: { default: 0, [game.user.id]: 3 },
      flags: { "nexus-jjk": { movementUuid: item.uuid } }
    });
    if (!macro) throw new Error("Não foi possível criar o atalho. Verifique a permissão da sua ficha e tente novamente.");
  } else if (isOwnMovementMacro(macro, item.uuid) && macro.isOwner && macro.canUserModify(game.user, "update", appearance) &&
      (macro.name !== appearance.name || macro.img !== appearance.img)) {
    await macro.update(appearance);
  }
  // A exclusão pode chegar enquanto o servidor cria ou atualiza a macro.
  if (await removeOrphanedMovementMacros(item.uuid)) return;
  if (!macro.canExecute) throw new Error("Você não tem permissão para executar esta macro.");
  await game.user.assignHotbarMacro(macro, slot);
  if (await removeOrphanedMovementMacros(item.uuid)) return;
  return macro;
}

function enqueueAssignment(task) {
  const result = assignments.then(task);
  assignments = result.catch(() => undefined);
  return result.catch(reportError);
}

/** O slot desta API é absoluto (1–50), igual ao recebido pelo Foundry no drag-and-drop. */
export function assignMovementMacro(itemOrUuid, absoluteSlot) {
  return enqueueAssignment(() => assign(itemOrUuid, absoluteSlot));
}

export async function promptMovementMacro(itemOrUuid) {
  try {
    const item = await resolveMovement(itemOrUuid);
    if (!item) return;
    const page = Math.clamp(Number(ui.hotbar?.page) || 1, 1, 5);
    const pages = Array.from({ length: 5 }, (_, index) => index + 1);
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
    const options = keys.map(key => {
      const slot = (page - 1) * 10 + (key || 10);
      return `<option value="${key}">${key} — ${escapeHTML(hotbarLabel(slot))}</option>`;
    }).join("");
    const choice = await foundry.applications.api.DialogV2.input({
      window: { title: "Macro de movimento" },
      content: `<p>Adicionar <strong>${escapeHTML(item.name || "Movimento")}</strong> à barra de macros.</p>` +
        `<div class="form-group"><label>Página</label><select name="page" aria-label="Página">${pages.map(value =>
          `<option value="${value}" ${value === page ? "selected" : ""}>${value}</option>`).join("")}</select></div>` +
        `<div class="form-group"><label>Tecla</label><select name="slot" aria-label="Tecla">${options}</select></div>`,
      ok: { label: "Adicionar atalho" },
      modal: true,
      rejectClose: false,
      render: (_event, dialog) => {
        const pageSelect = dialog.element.querySelector('[name="page"]');
        const slotSelect = dialog.element.querySelector('[name="slot"]');
        pageSelect.addEventListener("change", () => {
          for (const option of slotSelect.options) {
            const key = Number(option.value);
            option.textContent = `${key} — ${hotbarLabel((Number(pageSelect.value) - 1) * 10 + (key || 10))}`;
          }
        });
      }
    });
    if (!choice) return;
    const selectedPage = Number(choice.page);
    const selectedKey = Number(choice.slot);
    if (!Number.isInteger(selectedPage) || !pages.includes(selectedPage) || !keys.includes(selectedKey)) {
      throw new Error("Escolha a página e a tecla do atalho.");
    }
    const slot = (selectedPage - 1) * 10 + (selectedKey || 10);
    return await enqueueAssignment(() => assign(item.uuid, slot, true));
  } catch (error) {
    reportError(error);
  }
}

export function registerMovementMacros() {
  game.nexus ??= {};
  game.nexus.rollMovement = uuid => rollMovement(null, uuid);
  registerMovementChatCommand();
  Hooks.on("deleteItem", (item, _options, userId) => {
    const actor = item.parent;
    if (item.type !== "attack" || actor?.documentName !== "Actor" ||
        !["character", "curse", "shikigami"].includes(actor.type) || actor.pack || actor.compendium) return;
    // O mestre pode remover também macros de autores desconectados.
    if ((game.users.activeGM?.id ?? userId) !== game.user.id) return;
    return deleteMovementMacros(item.uuid).catch(error => {
      console.error("Nexus JJK | Não foi possível excluir as macros do movimento removido.", error);
      ui.notifications.error("O movimento foi excluído, mas não foi possível remover suas macros.");
    });
  });
  Hooks.on("hotbarDrop", (_hotbar, data, slot) => {
    if (data?.type !== "Item" || data.nexusMovement !== true) return;
    void assignMovementMacro(data.uuid, slot);
    return false;
  });
}

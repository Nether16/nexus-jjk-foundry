const NAMESPACE = "nexus-jjk";
const SETTING = "limitTokenMovement";
const ACTOR_TYPES = new Set(["character", "curse", "shikigami"]);
const registrations = new WeakSet();
const formatDistance = value => new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2
}).format(value);

function enabled() {
  return globalThis.game?.settings?.get(NAMESPACE, SETTING) === true;
}

/** The allowance belongs to the placed token, including independent Curse copies. */
function limitedCombatant(document) {
  if (!ACTOR_TYPES.has(document.actor?.type)) return null;
  const combatant = document.combatant;
  const combat = combatant?.parent;
  if (!combat?.started || combat !== globalThis.game?.combat) return null;
  const sceneId = combatant.sceneId ?? combatant.token?.parent?.id ?? combat.scene?.id;
  return sceneId === document.parent?.id ? combatant : null;
}

function metresPerUnit(document) {
  const units = String(document.parent?.grid?.units ?? "m").trim().toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/gu, "");
  if (["ft", "feet", "foot", "pe", "pes", "'"].includes(units)) return .3048;
  if (["in", "inch", "inches", "polegada", "polegadas", '"'].includes(units)) return .0254;
  if (["yd", "yard", "yards", "jarda", "jardas"].includes(units)) return .9144;
  if (["mi", "mile", "miles", "milha", "milhas"].includes(units)) return 1609.344;
  if (["km", "quilometro", "quilometros"].includes(units)) return 1000;
  if (["cm", "centimetro", "centimetros"].includes(units)) return .01;
  if (["mm", "milimetro", "milimetros"].includes(units)) return .001;
  return 1;
}

/** Reject an excessive leg using Foundry's measured path, never the straight-line destination. */
export function checkTokenMovement(document, movement, operation = {}) {
  if (globalThis.game?.user?.isGM || !enabled() || !limitedCombatant(document)) return;
  const allowance = document.actor.system?.movement;
  // Shikigamis without a configured movement value and visual-only tokens remain unrestricted.
  if (typeof allowance !== "number" || !Number.isFinite(allowance) || allowance < 0) return;
  if (operation.isUndo) return;

  const scale = metresPerUnit(document);
  const distance = movement.passed.distance * scale;
  // Rotation, resizing and a native displacement do not spend movement.
  if (distance === 0) return;
  const used = (movement.history.recorded.distance + movement.history.unrecorded.distance) * scale;
  if (!Number.isFinite(distance) || !Number.isFinite(used) || distance < 0 || used < 0) {
    globalThis.ui?.notifications?.warn("Não foi possível medir o deslocamento deste token.");
    return false;
  }
  if (used + distance <= allowance + 1e-6) return;

  const remaining = Math.max(0, allowance - used);
  globalThis.ui?.notifications?.warn(`Movimentação excedida: restam ${formatDistance(remaining)} m` +
    ` de ${formatDistance(allowance)} m neste turno.`);
  return false;
}

export class NexusMovementToken extends foundry.documents.TokenDocument {
  _shouldRecordMovementHistory() {
    const record = super._shouldRecordMovementHistory();
    // Repositioning by the GM leaves the player's existing allowance untouched.
    if (record && enabled() && limitedCombatant(this) && globalThis.game?.user?.isGM) return false;
    return record;
  }
}

export class NexusMovementCombat extends foundry.documents.Combat {
  async _onStartRound(context) {
    await super._onStartRound(context);
    // Starting or restarting the encounter must not retain an earlier encounter's paths.
    if (enabled() && context.round === 1) await this.clearMovementHistories();
  }

  async _clearMovementHistoryOnStartTurn(combatant, context) {
    if (!enabled()) return super._clearMovementHistoryOnStartTurn(combatant, context);
    // Core clears every combatant each turn. Retain the other tokens' spent movement.
    return this.clearMovementHistories([combatant]);
  }
}

export function registerTokenMovementLimits() {
  const settings = game.settings;
  if (!settings.settings?.has(`${NAMESPACE}.${SETTING}`)) {
    settings.register(NAMESPACE, SETTING, {
      name: "Limitar deslocamento em combate",
      hint: "Limita o deslocamento dos jogadores à movimentação da ficha por turno do personagem. " +
        "Fora do combate e para o mestre, o movimento é livre. Use metros na escala da cena.",
      scope: "world",
      config: true,
      type: Boolean,
      default: true
    });
  }
  if (registrations.has(Hooks)) return;
  registrations.add(Hooks);
  Hooks.on("preMoveToken", checkTokenMovement);
}

const configuring = new WeakSet();
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/gu,
  character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

export function canConfigureCurseTokens(actor) {
  if (!globalThis.game?.user?.isGM || actor?.type !== "curse" || actor.isToken ||
      actor.pack || actor.compendium || !actor.isOwner || typeof actor.update !== "function") return false;
  return typeof actor.canUserModify !== "function" || actor.canUserModify(game.user, "update");
}

function linkedTokens(actor, scene) {
  return (scene?.tokens?.contents ?? []).filter(token => token.actorId === actor.id && token.actorLink === true);
}

/** Native ActorDelta keeps overrides on each token while inheriting unchanged base fields. */
export async function saveCurseTokenMode(actor, { independent, applyToScene = false, scene = null } = {}) {
  if (!canConfigureCurseTokens(actor)) throw new Error("Apenas o mestre pode configurar os tokens da ficha base de uma Maldição.");
  if (typeof independent !== "boolean" || typeof applyToScene !== "boolean") throw new Error("Configuração de tokens inválida.");
  const apply = independent && applyToScene;
  if (apply && (!scene || scene !== globalThis.canvas?.scene || !canvas.ready)) {
    throw new Error("A cena mudou. Abra a configuração novamente para separar os tokens da cena atual.");
  }
  const tokens = apply ? linkedTokens(actor, scene) : [];
  if (tokens.some(token => token.canUserModify && !token.canUserModify(game.user, "update"))) {
    throw new Error("Você não pode alterar todos os tokens vinculados desta cena.");
  }
  const Replacement = globalThis.foundry?.data?.operators?.ForcedReplacement;
  if (tokens.length && (typeof Replacement !== "function" || typeof scene.updateEmbeddedDocuments !== "function")) {
    throw new Error("A atualização dos tokens está indisponível nesta cena.");
  }

  if (actor.prototypeToken.actorLink !== !independent) {
    const updated = await actor.update({ "prototypeToken.actorLink": !independent });
    if (!updated) throw new Error("Não foi possível salvar a configuração dos tokens da Maldição.");
  }
  if (!tokens.length) return { independent, converted: 0, sceneError: null };

  try {
    if (!canConfigureCurseTokens(actor) || canvas.scene !== scene || !canvas.ready) {
      throw new Error("A cena ou a permissão mudou antes de separar os tokens.");
    }
    // Only linked tokens are converted. Start from the currently visible base data,
    // without restoring stale overrides left by an earlier unlink/relink cycle.
    const updates = tokens.filter(token => scene.tokens.get(token.id) === token && token.actorId === actor.id && token.actorLink === true)
      .map(token => ({ _id: token.id, actorLink: false, delta: new Replacement({}) }));
    const updated = updates.length ? await scene.updateEmbeddedDocuments("Token", updates) : [];
    const converted = updated?.filter(token => token.actorLink === false).length ?? 0;
    if (converted !== updates.length) throw new Error("Alguns tokens não confirmaram a separação.");
    return { independent, converted, sceneError: null };
  } catch (sceneError) {
    // Never relink converted tokens on failure: that would discard their separate state.
    const converted = tokens.filter(token => scene.tokens.get(token.id)?.actorLink === false).length;
    return { independent, converted, sceneError };
  }
}

export async function configureCurseTokens(sheet) {
  const actor = sheet.actor;
  const available = () => sheet.actor === actor && sheet.rendered !== false && sheet.isEditable && canConfigureCurseTokens(actor);
  if (!available() || configuring.has(actor)) return;
  configuring.add(actor);
  try {
    const scene = globalThis.canvas?.ready ? canvas.scene : null;
    const count = linkedTokens(actor, scene).length;
    const independent = actor.prototypeToken.actorLink === false;
    const selection = await foundry.applications.api.DialogV2.input({
      window: { title: "Configurar maldição", icon: "fa-solid fa-clone" },
      classes: ["nexus-curse-config"],
      content: '<div class="curse-copies-settings">' +
        `<p><strong>${escapeHTML(actor.name)}</strong> continua sendo a ficha base.</p>` +
        '<label><input type="checkbox" name="independent"' + (independent ? " checked" : "") +
        '> Criar múltiplas cópias com fichas independentes</label>' +
        '<p class="hint">Cada token usa os valores da ficha base. HP, EA e outras alterações feitas em uma cópia ficam só nela. Abra a ficha pelo token para editar essa cópia.</p>' +
        (count ? `<label><input type="checkbox" name="applyToScene"> Separar também os ${count} tokens vinculados desta Maldição na cena atual</label>` : "") +
        '<p class="hint">A opção principal vale para os próximos tokens arrastados para a cena. Cópias já independentes mantêm seus dados; desmarcar não volta a vinculá-las.</p></div>',
      buttons: [{ action: "cancel", label: "Cancelar", type: "button", callback: () => false }],
      ok: { label: "Salvar" }, modal: true, rejectClose: false,
      render(_event, dialog) {
        const main = dialog.element.querySelector('[name="independent"]');
        const apply = dialog.element.querySelector('[name="applyToScene"]');
        if (!apply) return;
        const sync = () => { apply.disabled = !main.checked; };
        main.addEventListener("change", sync);
        sync();
      }
    });
    if (!selection || typeof selection !== "object" || typeof selection.independent !== "boolean" || !available()) return;
    const result = await saveCurseTokenMode(actor, { independent: selection.independent === true,
      applyToScene: selection.applyToScene === true, scene });
    if (result.sceneError) {
      console.warn("Nexus JJK | Configuração salva, mas a separação dos tokens não foi concluída.", result.sceneError);
      ui.notifications.warn("Modo salvo para os próximos tokens. Não foi possível separar todos os tokens da cena; abra a configuração para tentar novamente.");
    } else {
      ui.notifications.info(result.independent
        ? `Maldição configurada com cópias independentes.${result.converted ? ` ${result.converted} token(s) separado(s) nesta cena.` : ""}`
        : "Os próximos tokens desta Maldição compartilharão a ficha base.");
    }
    return result;
  } catch (error) {
    console.error("Nexus JJK | Não foi possível configurar os tokens da Maldição.", error);
    ui.notifications.error(error.message);
  } finally {
    configuring.delete(actor);
  }
}

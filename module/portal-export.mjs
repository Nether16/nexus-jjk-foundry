import { NexusActorSheet } from "./sheets/nexus-actor-sheet.mjs";
import { embedPortalRichText, getPortalRichText, preparePortalSheetMarkup, publicPortalMedia } from "./portal-snapshot-html.mjs";
import { createPortalMedia } from "./portal-media.mjs";
import { publicationCode, publishPortalSnapshot } from "./portal-publish.mjs";
import { APPEARANCE_DEFAULTS, readAppearance, wallpaperURL } from "./sheets/nexus-appearance.mjs";

const ACTOR_TYPES = new Set(["character", "curse", "shikigami"]);
const FALLBACK_IMAGE = "nexus-asset:images/nexus-portrait.webp";
const isVideo = source => /\.mp4(?:$|[?#])/i.test(source || "");

async function portalAppearance(actor, media) {
  const { wallpaper, ...colors } = readAppearance(actor);
  if (wallpaper === APPEARANCE_DEFAULTS.wallpaper) return colors;
  return { ...colors, wallpaper: await media.collect(wallpaperURL(wallpaper), { size: 920 }) };
}

async function safeSheetContext(context, portrait, media) {
  const { actor, isShikigami, items, origin, origins, system, talentSlots } = context;
  const rich = markup => embedPortalRichText(markup, (source, video) => media.collect(source, { size: 720, video }));
  const [originImage, originOptions, talents, attack, equipment, techniques, history, description, effects] = await Promise.all([
    media.collect(origin.image, { size: 460, video: origin.isVideo }),
    Promise.all(origins.map(async choice => ({
      ...choice, video: isVideo(choice.image),
      image: publicPortalMedia(choice.image) ? choice.image : await media.collect(choice.image, { size: 340, video: isVideo(choice.image) })
    }))),
    Promise.all(talentSlots.map(async talent => {
      const choices = await Promise.all((talent.choices ?? []).map(async choice => ({
        ...choice, image: publicPortalMedia(choice.image) ? choice.image : await media.collect(choice.image, { thumbnail: true, size: 120 })
      })));
      const source = (talent.choices ?? []).find(choice => choice.selected)?.image;
      return { ...talent, choices, img: (await media.collect(talent.img, { size: 180 })) ||
        (await media.collect(source, { size: 180 })) || choices.find(choice => choice.selected)?.image };
    })),
    Promise.all(items.attack.map(async item => {
      const img = item.hasCustomImage ? await media.collect(item.img, { size: 160 }) : "";
      return { ...item, img, hasCustomImage: Boolean(img) };
    })),
    Promise.all((isShikigami ? [] : items.equipment).map(async item => ({
      ...item,
      img: (await media.collect(item.img, { size: 240 })) || "nexus-asset:images/nexus-item.webp",
      system: { ...item.system, description: await rich(item.system.description) }
    }))),
    Promise.all(items.technique.map(async item => ({
      ...item,
      system: { ...item.system, description: item.isLearned ? item.system.description : await rich(item.system.description) },
      learnedDescription: await rich(item.learnedDescription),
      visibleLearnedLevels: await Promise.all((item.visibleLearnedLevels ?? []).map(async level => ({
        ...level, content: await rich(level.content)
      })))
    }))),
    rich(system.history), rich(origin.description), rich(origin.effects)
  ]);
  return {
    ...context, actor: { ...actor, img: portrait }, system: { ...system, history },
    origins: originOptions, origin: { ...origin, image: originImage, description, effects },
    talentSlots: talents, items: { attack, equipment, technique: techniques }
  };
}

function recordsFrom(context) {
  const techniques = context.items.technique.map(item => ({
    sourceId: item.id,
    type: "technique",
    name: item.name,
    description: getPortalRichText(item.system.description || item.learnedDescription),
    learned: Boolean(item.isLearned),
    tiers: item.visibleLearnedLevels?.filter(stage => !stage.hiddenInPortal)
      .map(({ value, title }) => `${value} · ${title}`).join("\n") ?? ""
  }));
  const inventory = context.items.equipment.map(item => ({
    sourceId: item.id,
    type: "item",
    name: item.name,
    description: getPortalRichText(item.system.description),
    weapon: item.isWeapon,
    affiliatedWeapon: item.system.isAffiliatedWeapon,
    damage: item.isWeapon ? item.weaponDamage : null,
    totalDamage: item.isWeapon ? item.weaponDamageTotal : null,
    accuracy: item.isWeapon ? item.weaponAccuracy : null
  }));
  return [...techniques, ...inventory];
}

function resourceValue(resource) {
  return { value: Number(resource?.value) || 0, max: Number(resource?.max) || 0 };
}

function folderId(value) {
  return typeof value === "string" ? value : value?.id;
}

function portalFolderId(worldId, id) {
  return `${worldId}:folder:${id}`;
}

export function getPortalActorFolders(worldId, entries) {
  const folders = new Map(entries.filter(folder => folder.type === "Actor").map(folder => [folder.id, folder]));
  return [...folders.values()].map(folder => {
    const parentId = folderId(folder.folder);
    return {
      sourceId: portalFolderId(worldId, folder.id),
      parentSourceId: folders.has(parentId) ? portalFolderId(worldId, parentId) : "",
      name: folder.name
    };
  });
}

async function exportCharacter(actor, users, worldId, render, media) {
  const currentSheet = actor.sheet;
  const sheet = currentSheet instanceof NexusActorSheet ? currentSheet : new NexusActorSheet({ document: actor });
  const context = await sheet.getPortalContext(invoker => users.every(user => invoker.testUserPermission(user, "OBSERVER")));
  const [portrait, appearance] = await Promise.all([
    media.collect(actor.img, { size: 630 }), portalAppearance(actor, media)
  ]);
  const snapshot = await safeSheetContext(context, portrait || FALLBACK_IMAGE, media);
  const template = NexusActorSheet.PARTS.form.template;
  const html = preparePortalSheetMarkup(await render(template, snapshot));
  const { isShikigami, attributes, system } = context;
  return {
    sourceId: `${worldId}:${actor.id}`,
    name: actor.name,
    actorType: actor.type,
    appearance,
    html,
    records: recordsFrom(snapshot),
    level: isShikigami && system.level == null ? null : Number(system.level) || 0,
    xp: isShikigami ? null : { value: Number(system.xp?.value) || 0, max: Number(system.xp?.target) || 0 },
    defense: Number(system.defense) || 0,
    health: resourceValue(system.hp),
    energy: isShikigami ? null : resourceValue(system.ea),
    stats: Object.fromEntries(attributes.map(({ label, value }) => [label, value]))
  };
}

export async function buildFoundryPortalExport() {
  if (!game.user?.isGM) throw new Error("Somente o mestre pode exportar fichas.");
  const render = foundry.applications.handlebars.renderTemplate;
  const players = game.users.contents.filter(user => !user.isGM);
  const worldId = game.world.id;
  const folders = getPortalActorFolders(worldId, game.folders.contents);
  const folderIds = new Set(folders.map(folder => folder.sourceId));
  const characters = [];
  const media = createPortalMedia();
  for (const actor of game.actors.contents) {
    if (!ACTOR_TYPES.has(actor.type)) continue;
    const owners = players.filter(user => actor.testUserPermission(user, "OWNER"));
    if (!owners.length) continue;
    const character = await exportCharacter(actor, owners, worldId, render, media);
    const destination = portalFolderId(worldId, folderId(actor.folder));
    if (folderIds.has(destination)) character.folderSourceId = destination;
    characters.push(character);
  }
  return { format: "nexus-foundry-actors", version: 1, capturedAt: new Date().toISOString(), folders, characters, media: media.files, unavailableMedia: media.unsupported };
}

async function portalSnapshot() {
  const snapshot = await buildFoundryPortalExport();
  if (snapshot.characters.length) return snapshot;
  ui.notifications.warn("Nenhuma ficha com um jogador proprietário para o portal.");
  return null;
}

async function downloadPortalSnapshot() {
  try {
    const snapshot = await portalSnapshot();
    if (!snapshot) return;
    const date = snapshot.capturedAt.slice(0, 10);
    foundry.utils.saveDataToFile(JSON.stringify(snapshot), "application/json", `nexus-fichas-${date}.json`);
    ui.notifications.info(`${snapshot.characters.length} ficha(s) exportada(s) para o portal.`);
  } catch (error) {
    console.error("Nexus JJK | Falha ao exportar fichas para o portal.", error);
    ui.notifications.error("Não foi possível exportar as fichas para o portal.");
  }
}

async function promptPortalPublication() {
  const input = await foundry.applications.api.DialogV2.input({
    window: { title: "Publicar fichas no Portal Nexus" },
    content: '<p>No Portal Nexus, acesse <strong>Área do mestre → Fichas</strong> e escolha <strong>Gerar código de publicação</strong>.</p>' +
      '<div class="form-group"><label for="nexus-publication-code">Código de publicação</label>' +
      '<input id="nexus-publication-code" name="code" type="password" autocomplete="off" spellcheck="false" required autofocus></div>',
    ok: { label: "Publicar fichas", icon: "fa-solid fa-cloud-arrow-up" },
    modal: true,
    rejectClose: false
  });
  if (!input) return;

  let code;
  try {
    code = publicationCode(input.code);
  } catch (error) {
    ui.notifications.error(error.message);
    return;
  }

  let snapshot;
  try {
    snapshot = await portalSnapshot();
  } catch {
    ui.notifications.error("Não foi possível preparar as fichas para publicação.");
    return;
  }
  if (!snapshot) return;
  try {
    const count = await publishPortalSnapshot(snapshot, code);
    if (snapshot.unavailableMedia) ui.notifications.warn("Algumas mídias estavam indisponíveis no Foundry e não puderam ser copiadas.");
    if (count) ui.notifications.info(count === 1 ? "1 ficha publicada no Portal Nexus." : `${count} fichas publicadas no Portal Nexus.`);
    else ui.notifications.info("Nenhuma ficha nova ou atualizada no portal.");
  } catch (error) {
    ui.notifications.error(error.message);
  }
}

export function registerFoundryPortalExport() {
  Hooks.on("renderActorDirectory", (_app, element) => {
    if (!game.user?.isGM || element.querySelector("[data-nexus-portal-export]")) return;
    const actions = [
      ["Publicar fichas no Portal Nexus", promptPortalPublication],
      ["Exportar fichas do portal", downloadPortalSnapshot]
    ];
    const container = element.ownerDocument.createElement("details");
    container.dataset.nexusPortalExport = "";
    container.className = "nexus-portal-export";
    const summary = element.ownerDocument.createElement("summary");
    summary.textContent = "Portal Nexus";
    const menu = element.ownerDocument.createElement("div");
    menu.className = "flexcol";
    const buttons = actions.map(([label, action]) => {
      const button = element.ownerDocument.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", async () => {
        for (const control of buttons) control.disabled = true;
        try {
          await action();
        } catch {
          ui.notifications.error("Não foi possível abrir a publicação de fichas.");
        } finally {
          for (const control of buttons) control.disabled = false;
        }
      });
      return button;
    });
    menu.append(...buttons);
    container.append(summary, menu);
    (element.querySelector(".directory-header") ?? element).append(container);
  });
}

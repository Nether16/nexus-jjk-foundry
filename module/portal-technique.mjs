const MAX_PACKAGE = 24_000_000;
const FILE_EXTENSIONS = new Map([
  ["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"], ["image/gif", "gif"],
  ["video/mp4", "mp4"], ["video/webm", "webm"]
]);
const TEXT_TAGS = new Set(["p", "div", "h2", "h3", "blockquote", "ul", "ol", "li", "span", "strong", "em", "u", "s", "br", "img", "video", "a"]);
const TEXT_STYLES = new Set(["color", "background-color", "font-family", "font-size", "text-align", "font-weight",
  "font-style", "text-decoration", "width", "max-width", "height", "border-left", "padding-left"]);

function prepareTechnique(data) {
  const item = data?.item;
  const description = item?.system?.description;
  if (data?.format !== "nexus-portal-technique" || data.version !== 1 || item?.type !== "technique" ||
      typeof item.name !== "string" || !item.name.trim() || item.name.length > 150 ||
      typeof description !== "string" || description.length > 100_000 || !Array.isArray(data.files) || data.files.length > 40) {
    throw new Error("Selecione uma técnica exportada pelo Portal Nexus.");
  }
  const template = document.createElement("template");
  template.innerHTML = description;
  for (const element of template.content.querySelectorAll("*")) {
    if (!TEXT_TAGS.has(element.localName)) {
      element.remove();
      continue;
    }
    for (const attr of [...element.attributes]) {
      const allowed = attr.name === "style" ||
        (element.localName === "a" && attr.name === "href") ||
        (element.localName === "img" && ["src", "alt"].includes(attr.name)) ||
        (element.localName === "video" && attr.name === "src");
      if (!allowed) element.removeAttribute(attr.name);
    }
    for (const name of Array.from(element.style)) {
      if (!TEXT_STYLES.has(name) || /(?:url|image-set|var)\s*\(/i.test(element.style.getPropertyValue(name))) element.style.removeProperty(name);
    }
    if (element.localName === "a" && !/^(?:https?:\/\/|mailto:|#)/i.test(element.getAttribute("href") || "")) {
      element.removeAttribute("href");
    }
  }
  return { name: item.name.trim(), template };
}

async function importPortalTechnique(file) {
  if (!file?.size || file.size > MAX_PACKAGE) throw new Error("Selecione um arquivo de técnica de até 24 MB.");
  const data = JSON.parse(await file.text());
  const { name, template } = prepareTechnique(data);
  const entries = [...template.content.querySelectorAll("img, video")].map(element => {
    const marker = /^nexus-portal-media:(\d{1,2})$/.exec(element.getAttribute("src") || "");
    const index = marker ? Number(marker[1]) : -1;
    const media = data.files[index];
    const prefix = element.localName === "img" ? "image/" : "video/";
    if (!FILE_EXTENSIONS.has(media?.type) || !media.type.startsWith(prefix) ||
        typeof media.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(media.data)) throw new Error("Uma mídia da técnica está incompleta.");
    return { element, index, media };
  });
  const Picker = foundry.applications.apps.FilePicker.implementation;
  const uploaded = new Map();
  for (const { element, index, media } of entries) {
    if (!uploaded.has(index)) {
      const binary = atob(media.data);
      const content = Uint8Array.from(binary, character => character.charCodeAt(0));
      const fileName = `nexus-tecnica-${foundry.utils.randomID()}.${FILE_EXTENSIONS.get(media.type)}`;
      const image = new File([content], fileName, { type: media.type });
      const result = await Picker.upload("data", "", image, {}, { notify: false });
      if (!result?.path) throw new Error("Não foi possível salvar a mídia na pasta de dados do Foundry.");
      uploaded.set(index, result.path);
    }
    element.setAttribute("src", uploaded.get(index));
    if (element.localName === "video") {
      element.setAttribute("controls", "");
      element.setAttribute("playsinline", "");
    }
  }
  const item = await Item.create({ name, type: "technique", img: "icons/svg/item-bag.svg", system: { description: template.innerHTML } });
  if (!item) throw new Error("Não foi possível criar a técnica.");
  ui.notifications.info(`Técnica ${item.name} importada. Ela está na aba Itens.`);
}

export function registerPortalTechniqueImport() {
  Hooks.on("renderItemDirectory", (_app, element) => {
    if (!game.user?.isGM || element.querySelector("[data-nexus-import-technique]")) return;
    const button = element.ownerDocument.createElement("button");
    button.type = "button";
    button.dataset.nexusImportTechnique = "";
    button.textContent = "Importar técnica do Portal";
    button.addEventListener("click", async () => {
      let selected;
      button.disabled = true;
      try {
        const form = await foundry.applications.api.DialogV2.input({
          window: { title: "Importar técnica do Portal Nexus" },
          content: '<label>Arquivo da técnica<input type="file" name="technique" accept=".json,application/json" required></label>',
          ok: { label: "Importar técnica" }, modal: true, rejectClose: false,
          render: (_event, dialog) => dialog.element.querySelector('input[type="file"]').addEventListener("change", event => {
            selected = event.currentTarget.files[0];
          })
        });
        if (form) await importPortalTechnique(selected);
      } catch (error) {
        ui.notifications.error(error instanceof SyntaxError ? "Arquivo de técnica inválido." : error.message);
      } finally {
        button.disabled = false;
      }
    });
    (element.querySelector(".directory-header") ?? element).append(button);
  });
}

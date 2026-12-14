const HTML_NS = "http://www.w3.org/1999/xhtml";
const FORMATTING_TAGS = new Set(("a b blockquote br caption code col colgroup dd del div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img li mark ol p pre s section small span strong sub sup table tbody td th thead tfoot tr u ul video").split(" "));
const SHEET_TAGS = new Set([...FORMATTING_TAGS, ...("article aside button details header input label main nav option output progress select summary").split(" ")]);
const DROP_TAGS = new Set(("audio canvas embed iframe link math noscript object script style svg template").split(" "));
const DATA_ATTRIBUTES = new Set(["data-popup", "data-popup-panel", "data-detail-type", "data-item-id", "data-item-type", "data-detail-item-id", "data-empty-detail", "data-bar", "data-atributo", "data-label", "data-technique-level", "data-knowledge-id", "data-knowledge-level", "data-technique-stage", "data-knowledge-stage", "data-talent-slot", "data-origin-select", "data-origin-variant"]);
const INTERACTIVE_ACTIONS = new Set(["openPopup", "selectItem"]);
const EDIT_ACTIONS = new Set(["createItem", "deleteItem", "editItemImage", "editImage", "toggleEquipWeapon"]);
const ITEM_TYPES = new Set(["attack", "technique", "equipment"]);
const ACTOR_FIELDS = new Set(["name", "img", "system.history", "system.origin.key", "system.origin.variant"]);
const ATTRIBUTE_FIELD = /^system\.attributes\.(?:forca|destreza|agilidade|vigor|percepcao|inteligencia|jujutsu|fdv)$/;
const ITEM_FIELDS = new Set(["name", "system.description", "system.attack", "system.cost", "system.effect", "system.isWeapon", "system.isAffiliatedWeapon"]);
const OPTION_FIELDS = new Set(["data-origin-description", "data-origin-details", "data-origin-variants", "data-talent-description"]);
const CONSULT_LEVELS = { setTechniqueLevel: ["data-technique-level", "data-technique-stage"], setKnowledgeLevel: ["data-knowledge-level", "data-knowledge-stage"] };
const ASSET_PATH = /^nexus-asset:(?:images\/nexus-(?:portrait|item)\.webp|icons\/(?:Tori|d20Icon)\.webp|journal\/(?:barreira-cortina\.gif|reforco-amaldicoado\.webp))$/;
const FOUND_RASTER = /^\/media\/foundry-[a-f0-9]{64}$/;
const CDN_HOSTS = new Set([
  "cdn.discordapp.com", "media.discordapp.net", "i.imgur.com", "assets.forge-vtt.com", "blob.firecast.com.br",
  "media.tenor.com", "media1.tenor.com", "media.sketchfab.com", "cdna.artstation.com", "cdnb.artstation.com",
  "i.namu.wiki", "i.redd.it", "i.pinimg.com", "i.makeagif.com",
  "c.tenor.com", "static.klipy.com", "static2.klipy.com", "giffiles.alphacoders.com", "res.cloudinary.com",
  "media.giphy.com", "i.giphy.com", "media1.giphy.com", "media2.giphy.com", "media3.giphy.com", "media4.giphy.com",
]);
const SOURCE_IMAGE = /^data:image\/webp;base64,[a-z0-9+/]+={0,2}$/i;
const IDENTIFIER = /^[\w-]{1,120}$/;
const TEXT_STYLES = {
  color: /^(?:#[\da-f]{3,8}|rgba?\([\d.,% /]+\)|[a-z]{1,25})$/i,
  "background-color": /^(?:#[\da-f]{3,8}|rgba?\([\d.,% /]+\)|[a-z]{1,25})$/i,
  "font-size": /^(?:[1-9]\d?(?:\.\d+)?(?:px|pt|%)|[.\d]{1,4}(?:em|rem))$/,
  "font-family": /^[\p{L}\p{N} _,'"-]{1,100}$/u,
  "font-weight": /^(?:normal|bold|[1-9]00)$/,
  "font-style": /^(?:normal|italic|oblique)$/,
  "text-align": /^(?:start|end|left|right|center|justify)$/,
  "text-decoration-line": /^(?:underline|line-through|underline line-through)$/,
};
const IMAGE_STYLES = {
  width: /^(?:auto|\d{1,4}(?:\.\d{1,16})?(?:px|%))$/,
  height: /^(?:auto|\d{1,4}(?:\.\d{1,16})?(?:px|%))$/,
  "max-width": /^(?:\d{1,4}(?:\.\d{1,16})?(?:px|%))$/,
  "object-fit": /^(?:contain|cover|fill|none|scale-down)$/,
  float: /^(?:none|left|right|inline-start|inline-end)$/,
};

export function publicPortalMedia(value) {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && !url.password &&
      (CDN_HOSTS.has(url.hostname) || /^images-ext-\d+\.discordapp\.net$/.test(url.hostname));
  } catch { return false; }
}

// As prévias do Discord podem parar de responder antes da mídia original.
export function discordMediaOrigin(value) {
  if (!publicPortalMedia(value)) return "";
  const proxy = new URL(value);
  if (proxy.hostname === "media.discordapp.net" && proxy.pathname.startsWith("/attachments/")) {
    proxy.hostname = "cdn.discordapp.com";
    for (const key of ["format", "quality", "width", "height"]) proxy.searchParams.delete(key);
    return proxy.href;
  }
  if (!/^images-ext-\d+\.discordapp\.net$/.test(proxy.hostname)) return "";
  const match = /^\/external\/[\w-]+\/https\/([a-z0-9.-]+)(\/.+)$/i.exec(proxy.pathname);
  if (!match || !CDN_HOSTS.has(match[1].toLowerCase())) return "";
  return "https://" + match[1] + match[2];
}

export function originalMediaLink(value) {
  if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u0020\u007f\\]/u.test(value)) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? value : "";
  } catch { return ""; }
}

export function imageAllowed(value) {
  return typeof value === "string" && value.length <= 48000 &&
    (ASSET_PATH.test(value) || SOURCE_IMAGE.test(value) || FOUND_RASTER.test(value) || publicPortalMedia(value));
}

function bundledImage(source) {
  if (ASSET_PATH.test(source)) return source;
  if (/^(?:\/?(?:[^/?#]+\/)*systems\/)?nexus-jjk\/assets\/journal\/barreira-cortina\.gif$/i.test(source)) {
    return "nexus-asset:journal/barreira-cortina.gif";
  }
  if (/^(?:\/?(?:[^/?#]+\/)*systems\/)?nexus-jjk\/assets\/journal\/reforco-amaldicoado\.gif$/i.test(source)) {
    return "nexus-asset:journal/reforco-amaldicoado.webp";
  }
  return "";
}

function legacySheet(fragment) {
  const sheet = fragment.querySelector(".ficha");
  if (!sheet) return fragment;
  for (const child of [...sheet.childNodes]) if (child.nodeType === 3) child.remove();
  fragment.replaceChildren(sheet);
  return fragment;
}

function isActorField(value) {
  return ACTOR_FIELDS.has(value) || ATTRIBUTE_FIELD.test(value);
}

function editingAttribute(tag, name, value) {
  if (name === "data-action") return INTERACTIVE_ACTIONS.has(value) || EDIT_ACTIONS.has(value) || Object.hasOwn(CONSULT_LEVELS, value);
  if (name === "data-actor-field" || (name === "name" && tag === "input")) return isActorField(value);
  if (name === "data-item-field") return ITEM_FIELDS.has(value);
  if (name === "data-edit") return tag === "img" && value === "img";
  if (name === "data-sortable-list" || name === "data-type") return ITEM_TYPES.has(value);
  if (tag === "option" && (name === "data-origin-image" || name === "data-talent-image")) return imageAllowed(value);
  if (tag === "option" && name === "data-origin-video") return value === "true";
  return tag === "option" && OPTION_FIELDS.has(name) && value.length <= 16000;
}

function sanitizeTemplate(fragment, sheet) {
  for (const section of fragment.querySelectorAll(".secret")) section.remove();
  for (const element of [...fragment.querySelectorAll("*")]) {
    if (!fragment.contains(element)) continue;
    const tag = element.localName;
    if (element.namespaceURI !== HTML_NS || DROP_TAGS.has(tag)) {
      element.remove();
      continue;
    }
    if (!(sheet ? SHEET_TAGS : FORMATTING_TAGS).has(tag)) {
      element.replaceWith(...element.childNodes);
      continue;
    }
    const isMedia = tag === "img" || tag === "video";
    const textStyles = FORMATTING_TAGS.has(tag) && element.hasAttribute("style")
      ? Object.entries(isMedia ? IMAGE_STYLES : TEXT_STYLES).flatMap(([key, pattern]) => {
        const value = element.style.getPropertyValue(key);
        return pattern.test(value) ? [[key, value]] : [];
      }) : [];
    for (const { name, value } of [...element.attributes]) {
      const global = name === "title" || name === "lang";
      const cell = (name === "colspan" || name === "rowspan") && IDENTIFIER.test(value);
      const appearance = sheet && (name === "class" || name === "hidden" || name === "open" || name === "role" ||
        name.startsWith("aria-") || (name === "id" && IDENTIFIER.test(value)) ||
        DATA_ATTRIBUTES.has(name) || editingAttribute(tag, name, value));
      const image = isMedia && (name === "alt" || (name === "src" && imageAllowed(value)) ||
        (name === "data-nexus-image-source" && originalMediaLink(value)) ||
        ((name === "width" || name === "height") && /^[1-9]\d{0,3}$/.test(value)));
      const video = tag === "video" && ["autoplay", "loop", "muted", "playsinline", "controls"].includes(name);
      const control = sheet && (
        (tag === "input" && ["type", "value", "checked", "disabled", "readonly"].includes(name)) ||
        (tag === "input" && name === "placeholder" && value.length <= 160) ||
        (tag === "input" && ["min", "max", "step"].includes(name) && /^(?:any|-?\d{1,8}(?:\.\d{1,6})?)$/.test(value)) ||
        (tag === "progress" && ["value", "max"].includes(name)) ||
        (tag === "option" && (["selected", "disabled"].includes(name) || (name === "value" && value.length <= 250))) ||
        (tag === "button" && ["type", "disabled"].includes(name)));
      if (!global && !cell && !appearance && !image && !video && !control) element.removeAttribute(name);
    }
    for (const [key, value] of textStyles) element.style.setProperty(key, value);
    if (tag === "button") {
      element.type = "button";
      const action = element.getAttribute("data-action");
      if (Object.hasOwn(CONSULT_LEVELS, action)) {
        const [level, stage] = CONSULT_LEVELS[action];
        const value = element.getAttribute(level);
        element.disabled = !/^\d{1,2}$/.test(value) || !element.closest("details")?.querySelector(`[${stage}="${value}"]`);
      } else if (!INTERACTIVE_ACTIONS.has(action)) element.disabled = true;
    }
    if (tag === "input") {
      if (!["number", "text", "checkbox"].includes(element.type)) element.remove();
      else if (element.type === "checkbox") element.disabled = true;
      else element.readOnly = true;
      const field = element.getAttribute("name");
      if (field && isActorField(field)) element.setAttribute("data-actor-field", field);
    }
    if (tag === "select") element.disabled = true;
    if (isMedia && !element.hasAttribute("src")) element.remove();
    if (isMedia && publicPortalMedia(element.getAttribute("src"))) element.referrerPolicy = "no-referrer";
  }
}

function richFragment(html, dom) {
  const template = dom.createElement("template");
  template.innerHTML = String(html ?? "");
  for (const section of template.content.querySelectorAll(".secret")) section.remove();
  return template;
}

export async function embedPortalRichText(html, resolveImage, dom = document) {
  const template = richFragment(html, dom);
  for (const image of template.content.querySelectorAll("img[src], video")) {
    const video = image.localName === "video";
    const sources = [image.getAttribute("src")];
    if (video) for (const entry of image.querySelectorAll(":scope > source[src]")) sources.push(entry.getAttribute("src"));
    image.removeAttribute("src");
    for (const source of sources) {
      if (!source?.trim()) continue;
      const embedded = bundledImage(source) || (imageAllowed(source) && !publicPortalMedia(source) ? source : await resolveImage(source, video));
      if (!embedded || !imageAllowed(embedded)) continue;
      const original = originalMediaLink(source);
      if (original && original !== embedded) image.setAttribute("data-nexus-image-source", original);
      image.setAttribute("src", embedded);
      break;
    }
    if (!image.hasAttribute("src")) image.remove();
  }
  sanitizeTemplate(template.content, false);
  return template.innerHTML;
}

export function sanitizePortalRichText(html, dom = document) {
  const template = richFragment(html, dom);
  for (const image of template.content.querySelectorAll("img[src]")) {
    const bundled = bundledImage(image.getAttribute("src"));
    if (bundled) image.setAttribute("src", bundled);
  }
  sanitizeTemplate(template.content, false);
  return template.innerHTML;
}

export function getPortalRichText(html, dom = document) {
  const template = dom.createElement("template");
  template.innerHTML = sanitizePortalRichText(html, dom);
  for (const element of template.content.querySelectorAll("br, p, h1, h2, h3, h4, h5, h6, li, tr, div, blockquote")) {
    element.after(dom.createTextNode("\n"));
  }
  return (template.content.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

export function preparePortalSheetMarkup(html, dom = document) {
  const template = dom.createElement("template");
  template.innerHTML = html;
  const fragment = legacySheet(template.content);
  for (const editor of fragment.querySelectorAll("prose-mirror")) {
    const description = dom.createElement("div");
    description.className = "editor-visual portal-read-text";
    description.setAttribute("aria-label", editor.getAttribute("aria-label") ?? "Descrição");
    for (const field of ["data-item-field", "data-actor-field"]) {
      const name = editor.getAttribute(field);
      if (name && editingAttribute("div", field, name)) description.setAttribute(field, name);
    }
    description.innerHTML = sanitizePortalRichText(editor.getAttribute("value"), dom);
    editor.replaceWith(description);
  }
  for (const element of fragment.querySelectorAll([
    "[data-action='configureShikigami']", "[data-popup='notes']", "[data-popup-panel='notes']"
  ].join(","))) element.remove();
  for (const img of fragment.querySelectorAll("img")) {
    const source = img.getAttribute("src") ?? "";
    if (/^(?:\/?(?:[^/]+\/)*systems\/)?nexus-jjk\/assets\/icons\/Tori\.png$/i.test(source)) {
      img.setAttribute("src", "nexus-asset:icons/Tori.webp");
    }
  }
  sanitizeTemplate(fragment, true);
  return template.innerHTML;
}

export function readPortalSheetMarkup(html, assetUrl, dom = document) {
  const template = dom.createElement("template");
  template.innerHTML = html;
  legacySheet(template.content);
  sanitizeTemplate(template.content, true);
  for (const image of template.content.querySelectorAll('img[src^="nexus-asset:"], video[src^="nexus-asset:"]')) {
    image.setAttribute("src", assetUrl(image.getAttribute("src").slice("nexus-asset:".length)));
  }
  return template.innerHTML;
}

import { publicPortalMedia } from "./portal-snapshot-html.mjs";

const MAX_FILE = 4_200_000;
const MAX_PACKAGE = 90_000_000;
const RASTER = /^image\/(?:gif|jpeg|png|webp|avif)$/;

function base64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

async function downloadImage(source) {
  const url = new URL(source, window.location.href);
  const inline = /^data:image\/(?:gif|jpeg|png|webp|avif);base64,[a-z0-9+/]+=*$/i.test(source) && source.length <= MAX_FILE;
  if (!inline && url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === window.location.origin)) return null;
  const response = await fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(6500) });
  if (!response.ok) return null;
  const mime = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!RASTER.test(mime) && mime !== "video/mp4") return null;
  if (Number(response.headers.get("Content-Length")) > MAX_FILE) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return new Blob(chunks, { type: mime });
      size += value.length;
      if (size > MAX_FILE) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function resizePhoto(blob, side) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.84));
  } finally { bitmap.close(); }
}

export function createPortalMedia() {
  const sources = new Map();
  const downloads = new Map();
  const files = new Map();
  let used = 0;
  let unsupported = 0;

  async function collect(source, { size = 420, thumbnail = false, video = false } = {}) {
    if (typeof source !== "string" || !source || /^(?:icons\/svg\/|.*\/(?:d20Icon|item-bag)\.png$)/i.test(source)) return "";
    const key = source + "\n" + size + ":" + Number(thumbnail) + ":" + Number(video);
    if (!sources.has(key)) sources.set(key, (async () => {
      const external = publicPortalMedia(source) ? source : "";
      try {
        if (!downloads.has(source)) downloads.set(source, downloadImage(source).catch(() => null));
        const original = await downloads.get(source);
        if (original && (original.type !== "video/mp4" || video)) {
          const animated = original.type === "image/gif" || original.type === "image/webp";
          const blob = original.type === "video/mp4" || (animated && !thumbnail) ? original :
            (await resizePhoto(original, size).catch(() => null)) || (original.type === "image/avif" ? null : original);
          if (blob && blob.size <= MAX_FILE && blob.size > 0) {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
            const path = "/media/foundry-" + hash;
            if (!files.has(path) && files.size < 500 && used + Math.ceil(bytes.length / 3) * 4 <= MAX_PACKAGE) {
              const data = base64(bytes);
              files.set(path, { path, data });
              used += data.length;
            }
            if (files.has(path)) return path;
          }
        }
      } catch { /* An unavailable source should not prevent publishing the sheet. */ }
      if (!external && !thumbnail) unsupported++;
      return external;
    })());
    return sources.get(key);
  }

  return { collect, get files() { return [...files.values()]; }, get unsupported() { return unsupported; } };
}

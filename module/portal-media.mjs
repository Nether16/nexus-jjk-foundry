import { discordMediaOrigin, publicPortalMedia } from "./portal-snapshot-html.mjs";

const MAX_FILE = 8_000_000;
const MAX_PACKAGE = 90_000_000;

function base64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

// Match the Portal importer. A CDN may return application/octet-stream for a
// valid GIF, or an HTML error with a successful status and an image MIME type.
function mediaType(bytes) {
  const text = (start, count) => String.fromCharCode(...bytes.subarray(start, start + count));
  if (bytes.length >= 13 && ["GIF87a", "GIF89a"].includes(text(0, 6))) return "image/gif";
  if (bytes.length >= 24 && bytes[0] === 0x89 && text(1, 7) === "PNG\r\n\x1a\n" && text(12, 4) === "IHDR") return "image/png";
  if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 20 && text(0, 4) === "RIFF" && text(8, 4) === "WEBP" &&
      ["VP8 ", "VP8L", "VP8X"].includes(text(12, 4))) return "image/webp";
  if (bytes.length > 20 && /^ftyp(?:avif|avis)$/.test(text(4, 8))) return "image/avif";
  if (bytes.length > 20 && /^ftyp(?:isom|iso[256]|mp4[12]|avc1|M4V |dash)$/.test(text(4, 8))) return "video/mp4";
  if (text(0, 4) === "\x1aE\xdf\xa3" && text(4, 124).includes("\x84webm")) return "video/webm";
  return "";
}

async function downloadImage(source) {
  const url = new URL(source, window.location.href);
  const inline = /^data:image\/(?:gif|jpeg|png|webp|avif);base64,[a-z0-9+/]+=*$/i.test(source) && source.length <= 40 + Math.ceil(MAX_FILE / 3) * 4;
  if (!inline && url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === window.location.origin)) return null;
  const response = await fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(6500) });
  if (!response.ok || Number(response.headers.get("Content-Length")) > MAX_FILE) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        const file = new Blob(chunks);
        const type = mediaType(new Uint8Array(await file.slice(0, 128).arrayBuffer()));
        return type ? file.slice(0, file.size, type) : null;
      }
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

  function download(url) {
    if (!downloads.has(url)) downloads.set(url, downloadImage(url).catch(() => null));
    return downloads.get(url);
  }

  async function collect(source, { size = 420, thumbnail = false, video = false } = {}) {
    if (typeof source !== "string" || !source || /^(?:icons\/svg\/|.*\/(?:d20Icon|item-bag)\.png$)/i.test(source)) return "";
    const key = source + "\n" + size + ":" + Number(thumbnail) + ":" + Number(video);
    if (!sources.has(key)) sources.set(key, (async () => {
      const external = publicPortalMedia(source) ? source : "";
      try {
        let original = await download(source);
        if (!original) {
          const direct = discordMediaOrigin(source);
          if (direct) original = await download(direct);
        }
        if (original && original.type.startsWith("video/") === video) {
          const animated = original.type === "image/gif" || original.type === "image/webp";
          const blob = video || (animated && !thumbnail) ? original :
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

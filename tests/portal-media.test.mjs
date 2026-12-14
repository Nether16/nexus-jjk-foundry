import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createPortalMedia } from "../module/portal-media.mjs";
import { discordMediaOrigin, publicPortalMedia } from "../module/portal-snapshot-html.mjs";

function foundryWindow(context) {
  Object.defineProperty(globalThis, "window", { value: { location: new URL("http://127.0.0.1:30000/game") }, configurable: true });
  context.after(() => { delete globalThis.window; });
}

test("keeps weapon and movement artwork when fetch is blocked or a GIF is too large to embed", async context => {
  context.mock.method(globalThis, "fetch", async url => {
    if (url.hostname === "i.redd.it") return new Response(null, { headers: { "Content-Type": "image/gif", "Content-Length": "9347969" } });
    throw new TypeError("Failed to fetch");
  });
  foundryWindow(context);
  const media = createPortalMedia();
  for (const source of ["https://media1.tenor.com/m/example/move.gif", "https://cdnb.artstation.com/weapon.webp", "https://i.redd.it/move.gif"]) {
    assert.equal(await media.collect(source, { size: 160 }), source);
  }
  assert.equal(media.unsupported, 0);
  assert.equal(await media.collect("https://untrusted.example/item.png"), "");
  assert.equal(media.unsupported, 1);
});

test("published movement GIFs keep their original bytes", async context => {
  const gif = await readFile(new URL("../assets/journal/barreira-cortina.gif", import.meta.url));
  context.mock.method(globalThis, "fetch", async () => new Response(gif, { headers: { "Content-Type": "image/gif" } }));
  foundryWindow(context);
  const media = createPortalMedia();
  const path = await media.collect("https://media.tenor.com/example/move.gif", { size: 160 });
  assert.match(path, /^\/media\/foundry-[a-f0-9]{64}$/);
  assert.equal(media.files[0].path, path);
  assert.deepEqual(Buffer.from(media.files[0].data, "base64"), gif);
});

test("copies the native learned technique GIF above 4.2 MB even with generic MIME, but rejects a mislabeled error page", async context => {
  foundryWindow(context);
  const gif = await readFile(new URL("../assets/journal/anti-dominio-emocao-da-petala-caida.gif", import.meta.url));
  context.mock.method(globalThis, "fetch", async url => url.pathname === "/scene"
    ? new Response(gif, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(gif.length) } })
    : new Response("<html>Unavailable</html>", { headers: { "Content-Type": "image/gif" } }));
  const media = createPortalMedia();
  assert.match(await media.collect("scene"), /^\/media\/foundry-[a-f0-9]{64}$/);
  assert.equal(await media.collect("error.gif"), "");
  assert.equal(media.unsupported, 1);
  assert.equal(media.files.length, 1);
  assert.deepEqual(Buffer.from(media.files[0].data, "base64"), gif);
});

test("retries a failed Discord proxy at a trusted HTTPS origin and reuses one download for the sheet", async context => {
  foundryWindow(context);
  const proxy = "https://images-ext-1.discordapp.net/external/Ab_c-d/https/c.tenor.com/test/tenor.gif?width=200";
  const direct = "https://c.tenor.com/test/tenor.gif";
  const gif = await readFile(new URL("../assets/journal/barreira-cortina.gif", import.meta.url));
  const calls = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url.href, options.credentials]);
    return url.href === direct ? new Response(gif) : new Response(null, { status: 410 });
  });
  const media = createPortalMedia();
  const paths = await Promise.all([media.collect(proxy), media.collect(proxy, { size: 160 }), media.collect(direct)]);
  assert.deepEqual(calls, [[proxy, "same-origin"], [direct, "same-origin"]]);
  assert.equal(media.files.length, 1);
  assert.ok(paths.every(path => path === media.files[0].path));
  assert.equal(discordMediaOrigin("https://media.discordapp.net/attachments/1/2/move.gif?ex=abc&hm=123&width=320&format=webp"),
    "https://cdn.discordapp.com/attachments/1/2/move.gif?ex=abc&hm=123");
  for (const bad of ["/http/c.tenor.com", "/https/c.tenor.com.invalid", "/https/c.tenor.com@untrusted.example", "/https/127.0.0.1"]) {
    assert.equal(discordMediaOrigin(proxy.replace("/https/c.tenor.com", bad)), "");
  }
  for (const host of ["c.tenor.com", "static.klipy.com", "static2.klipy.com", "media.giphy.com", "res.cloudinary.com"]) {
    assert.ok(publicPortalMedia("https://" + host + "/asset.gif"));
    assert.equal(publicPortalMedia("https://" + host + ".example/asset.gif"), false);
  }
});

test("preserves WebM clips for rich text only and rejects streamed files above 8 MB", async context => {
  foundryWindow(context);
  const webm = Buffer.from("1a45dfa39f4286810142f7810142f2810442f381084282847765626d", "hex");
  context.mock.method(globalThis, "fetch", async url => new Response(url.pathname === "/clip.webm"
    ? webm : new Blob([webm, new Uint8Array(8_000_000)])));
  const media = createPortalMedia();
  assert.equal(await media.collect("clip.webm"), "");
  assert.match(await media.collect("clip.webm", { video: true }), /^\/media\/foundry-[a-f0-9]{64}$/);
  assert.equal(await media.collect("big.webm", { video: true }), "");
  assert.equal(media.files.length, 1);
  assert.deepEqual(Buffer.from(media.files[0].data, "base64"), webm);
});

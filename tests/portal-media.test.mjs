import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createPortalMedia } from "../module/portal-media.mjs";

test("keeps weapon and movement artwork when fetch is blocked or a GIF is too large to embed", async context => {
  context.mock.method(globalThis, "fetch", async url => {
    if (url.hostname === "i.redd.it") return new Response(null, { headers: { "Content-Type": "image/gif", "Content-Length": "9347969" } });
    throw new TypeError("Failed to fetch");
  });
  const window = { location: new URL("http://127.0.0.1:30000/game") };
  Object.defineProperty(globalThis, "window", { value: window, configurable: true });
  context.after(() => { delete globalThis.window; });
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
  Object.defineProperty(globalThis, "window", { value: { location: new URL("http://127.0.0.1:30000/game") }, configurable: true });
  context.after(() => { delete globalThis.window; });
  const media = createPortalMedia();
  const path = await media.collect("https://media.tenor.com/example/move.gif", { size: 160 });
  assert.match(path, /^\/media\/foundry-[a-f0-9]{64}$/);
  assert.equal(media.files[0].path, path);
  assert.deepEqual(Buffer.from(media.files[0].data, "base64"), gif);
});

import assert from "node:assert/strict";
import test from "node:test";
import { publicationCode, publishPortalSnapshot } from "../module/portal-publish.mjs";

const code = "ab".repeat(32);
const snapshot = {
  format: "nexus-foundry-actors",
  version: 1,
  capturedAt: "2026-12-05T17:00:00Z",
  characters: [{ sourceId: "mesa:ficha", name: "Feiticeira de teste", html: "<main>Ficha</main>", records: [] }]
};

test("publica o snapshot no Portal Nexus com código temporário e sem sessão do Foundry", async context => {
  const fetch = context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://nexus-jujutsu-rpg.frilledmerit18.chatgpt.site/api/foundry/publish");
    assert.equal(options.method, "POST");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, `Bearer ${code}`);
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(options.body), snapshot);
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ count: 1 });
  });

  assert.equal(await publishPortalSnapshot(snapshot, `  ${code.toUpperCase()}  `), 1);
  assert.equal(fetch.mock.callCount(), 1);
});

test("aceita uma publicação sem fichas novas quando elas foram excluídas no portal", async context => {
  context.mock.method(globalThis, "fetch", async () => Response.json({ count: 0 }));
  assert.equal(await publishPortalSnapshot(snapshot, code), 0);
});

test("recusa um código de publicação malformado antes do envio", async context => {
  const fetch = context.mock.method(globalThis, "fetch", () => assert.fail("A rede não deveria ser chamada"));
  assert.throws(() => publicationCode("00\r\nAuthorization"), /Cole o código/u);
  await assert.rejects(publishPortalSnapshot(snapshot, "poucos caracteres"), /Cole o código/u);
  assert.equal(fetch.mock.callCount(), 0);
});

test("trata código já usado e resposta sem confirmação sem exibir conteúdo do servidor", async context => {
  let reply = Response.json({ error: "<script>mensagem fora do portal</script>" }, { status: 401 });
  context.mock.method(globalThis, "fetch", async () => reply);
  await assert.rejects(publishPortalSnapshot(snapshot, code), /já foi usado ou expirou/u);
  reply = Response.json({ count: -1 });
  await assert.rejects(publishPortalSnapshot(snapshot, code), /não confirmou a publicação/u);
});

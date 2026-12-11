const PORTAL_PUBLISH_URL = "https://nexus-jujutsu-rpg.frilledmerit18.chatgpt.site/api/foundry/publish";
const PUBLICATION_CODE = /^[a-f0-9]{64}$/u;
const MAX_SNAPSHOT = 100_000_000;

export function publicationCode(value) {
  const code = String(value ?? "").trim().toLowerCase();
  if (!PUBLICATION_CODE.test(code)) throw new Error("Cole o código de publicação gerado no Portal Nexus.");
  return code;
}

export function serializePortalSnapshot(snapshot) {
  const body = JSON.stringify(snapshot);
  if (new Blob([body]).size > MAX_SNAPSHOT) throw new Error("O arquivo de fichas ultrapassa o limite de 100 MB do portal.");
  return body;
}

export async function publishPortalSnapshot(snapshot, value) {
  const code = publicationCode(value);
  const body = serializePortalSnapshot(snapshot);
  let response;
  try {
    response = await fetch(PORTAL_PUBLISH_URL, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(8 * 60_000)
    });
  } catch {
    throw new Error("Não foi possível conectar ao Portal Nexus. Confira no portal se as fichas chegaram antes de tentar novamente.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error("O código de publicação é inválido, já foi usado ou expirou. Gere outro no Portal Nexus.");
  }
  if (response.status === 409) {
    throw new Error("Alguém editou o portal durante o envio. Tente publicar novamente.");
  }
  if (response.status === 413) {
    throw new Error("O arquivo de fichas excedeu o tamanho aceito pelo portal.");
  }
  if (!response.ok) throw new Error("O Portal Nexus não aceitou a publicação das fichas.");
  const result = await response.json().catch(() => null);
  if (!Number.isSafeInteger(result?.count) || result.count < 0) {
    throw new Error("O portal não confirmou a publicação. Confira a lista de fichas no Portal Nexus.");
  }
  return result.count;
}

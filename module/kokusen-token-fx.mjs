const active = new Map();
const seen = new Set();
const registrations = new WeakSet();
const duration = 950;
const between = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);

function canSeeMessage(message) {
  const user = globalThis.game?.user;
  if (!user || message?.visible === false || message?.isContentVisible === false) return false;
  if (message?.blind && !user.isGM) return false;
  const recipients = Array.from(message?.whisper ?? [], recipient => recipient?.id ?? recipient);
  const author = message?.author?.id ?? message?.author;
  return !recipients.length || author === user.id || recipients.includes(user.id);
}

function canSeeToken(token) {
  return token && !token.destroyed && !token.isPreview && token.parent && token.visible === true &&
    token.renderable !== false && !token.document?.isSecret &&
    (!token.document?.hidden || globalThis.game?.user?.isGM);
}

function tokenFor(message, view) {
  const speaker = message.speaker ?? {};
  if (speaker.scene && speaker.scene !== view.scene?.id) return null;
  if (speaker.token) {
    const token = view.tokens?.get(speaker.token);
    if (speaker.actor && token?.actor?.id !== speaker.actor) return null;
    return token;
  }
  if (!speaker.actor) return null;
  const matching = (view.tokens?.placeables ?? [])
    .filter(token => !token.isPreview && token.actor?.id === speaker.actor);
  return matching.length === 1 ? matching[0] : null;
}

function lightningPaths(width, height) {
  const angle = between(0, Math.PI * 2);
  const start = Math.min(width, height) * .3;
  const length = Math.max(width, height) * between(.55, .85);
  return [angle, angle + Math.PI + between(-.35, .35)].flatMap(direction => {
    const point = (along, across) => [
      width / 2 + Math.cos(direction) * along - Math.sin(direction) * across,
      height / 2 + Math.sin(direction) * along + Math.cos(direction) * across
    ];
    const path = [point(start, 0)];
    for (let index = 1; index <= 7; index++) {
      const along = start + length * index / 7;
      const across = index === 7 ? 0 : length * between(.06, .17) * (index % 2 ? 1 : -1);
      path.push(point(along, across));
    }
    return [path, [path[4], point(start + length * .72, -length * .25),
      point(start + length * .9, -length * .33)]];
  });
}

function drawLightning(graphics, width, height) {
  graphics.clear();
  const paths = lightningPaths(width, height);
  const scale = Math.max(.5, Math.min(2.5, Math.min(width, height) / 100));
  for (const [width, color, alpha] of [[11, 0xb50920, .22], [5.5, 0xf02a3b, .95], [2.8, 0x080408, 1]]) {
    graphics.lineStyle({ width: width * scale, color, alpha });
    for (const path of paths) {
      graphics.moveTo(...path[0]);
      for (const point of path.slice(1)) graphics.lineTo(...point);
    }
  }
}

/** Plays once on each client receiving a new, visible successful Kokusen result. */
export function playKokusenTokenEffect(message) {
  const state = message?.getFlag?.("nexus-jjk", "criticalEffect") ?? message?.flags?.["nexus-jjk"]?.criticalEffect;
  if (state?.kind !== "result" || state.success !== true || !["kokusen", "sparks"].includes(state.choice)) return false;
  const key = message.uuid ?? message.id;
  if (!key || seen.has(key) || !canSeeMessage(message)) return false;
  const view = globalThis.canvas;
  const ticker = view?.app?.ticker;
  if (!view?.ready || !view.scene || !ticker?.add || !ticker?.remove || !globalThis.PIXI?.Graphics) return false;
  const motion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  if (globalThis.document?.hidden || motion?.matches) return false;
  const token = tokenFor(message, view);
  if (!canSeeToken(token) || typeof token.addChild !== "function" || !(token.w > 0 && token.h > 0)) return false;

  active.get(token)?.();
  let graphics;
  let timeout;
  let tick;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (tick) ticker.remove(tick);
    globalThis.clearTimeout(timeout);
    if (graphics && !graphics.destroyed) {
      graphics.parent?.removeChild(graphics);
      graphics.destroy();
    }
    if (active.get(token) === stop) active.delete(token);
  };
  try {
    graphics = new PIXI.Graphics();
    graphics.name = "nexus-kokusen-token-fx";
    graphics.eventMode = "none";
    graphics.zIndex = 1000000;
    token.addChild(graphics);
    let elapsed = 0;
    let burstAt = 0;
    let nextBurst = between(65, 110);
    drawLightning(graphics, token.w, token.h);
    tick = () => {
      if (view !== globalThis.canvas || !view.ready || view.scene?.id !== token.document?.parent?.id ||
          !canSeeToken(token) || graphics.destroyed || graphics.parent !== token ||
          globalThis.document?.hidden || motion?.matches) return stop();
      const delta = Number(ticker.elapsedMS);
      elapsed += Number.isFinite(delta) && delta > 0 ? delta : 1000 / 60;
      if (elapsed >= duration) return stop();
      if (elapsed >= nextBurst) {
        drawLightning(graphics, token.w, token.h);
        burstAt = elapsed;
        nextBurst = elapsed + between(65, 110);
      }
      const age = elapsed - burstAt;
      graphics.alpha = age < 22 ? 1 : age < 38 ? .25 : age < 58 ? .95 : 0;
    };
    active.set(token, stop);
    ticker.add(tick);
    // Also disposes if the ticker pauses while the browser is in the background.
    timeout = globalThis.setTimeout(stop, duration + 250);
    timeout?.unref?.();
    seen.add(key);
    if (seen.size > 256) seen.delete(seen.values().next().value);
    return true;
  } catch (error) {
    stop();
    console.warn("Nexus JJK | Não foi possível animar o Kokusen no token.", error);
    return false;
  }
}

export function clearKokusenTokenEffects() {
  for (const stop of [...active.values()]) stop();
}

export function registerKokusenTokenEffects() {
  if (registrations.has(Hooks)) return;
  registrations.add(Hooks);
  Hooks.on("createChatMessage", playKokusenTokenEffect);
  Hooks.on("canvasTearDown", clearKokusenTokenEffects);
}

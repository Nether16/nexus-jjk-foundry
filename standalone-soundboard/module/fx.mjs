import { MODULE_ID, MODULE_TITLE, readSoundboardFlag } from "./config.mjs";

const FXMASTER = "fxmaster";
const REGION_FLAG = "soundboardFxLayer";
const OWNED_PREFIX = "apiMacro_nexusSoundboard_";
const REGION_TYPES = {
  particle: "fxmaster.particleEffectsRegion",
  filter: "fxmaster.filterEffectsRegion"
};

function getApi() {
  const module = globalThis.game?.modules?.get(FXMASTER);
  return module?.active ? module.api?.effects ?? globalThis.FXMASTER?.api?.effects : null;
}

function getEffects(config = {}) {
  if (config.kind && config.type) return [config];
  if (config.effects) return config.effects;
  return [
    ...(config.particles ?? []).map(effect => ({ ...effect, kind: "particle" })),
    ...(config.filters ?? []).map(effect => ({ ...effect, kind: "filter" }))
  ];
}

function getParameters(kind, type) {
  const registered = globalThis.CONFIG?.fxmaster;
  const effects = kind === "particle" ? registered?.particleEffects : registered?.filterEffects;
  const effectClass = effects?.[type];
  if (!Object.hasOwn(REGION_TYPES, kind) || typeof type !== "string" || (effects && !effectClass)) {
    throw new Error(`Efeito FXMaster indisponível: ${type}`);
  }
  return effectClass?.parameters ?? {};
}

function layerPrefix(id) {
  const key = Array.from(new TextEncoder().encode(String(id)), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${OWNED_PREFIX}Layer_${key}_`;
}

function withOwnedIds(effects, prefix) {
  return effects.map(({ kind, type, options }, index) => {
    getParameters(kind, type);
    const suffix = kind === "particle" ? "p" : "f";
    return { id: `${prefix}${index}_${suffix}`, kind, type, options: { ...options } };
  });
}

function ownedIds(scene, flag, prefix) {
  return Object.keys(scene.getFlag(FXMASTER, flag) ?? {}).filter(id => id.startsWith(prefix));
}

async function removeSceneEffects(api, scene, prefix) {
  if (!api) return;
  const particles = ownedIds(scene, "effects", prefix);
  const filters = ownedIds(scene, "filters", prefix);
  if (particles.length || filters.length) await api.stop({ scene, particles, filters, skipFading: true });
}

function applyRegionOptions(system, type, effectOptions, parameters) {
  system[`${type}_enabled`] = true;
  for (const [option, value] of Object.entries(effectOptions ?? {})) {
    const parameter = parameters[option];
    if (!parameter || parameter.sceneOnly) continue;
    const key = `${type}_${option}`;
    if (parameter.type === "color" && value && typeof value === "object") {
      system[key] = value.value;
      system[`${key}_apply`] = Boolean(value.apply);
    } else if (parameter.type === "range-dual" && value && typeof value === "object") {
      if (value.min !== undefined) system[`${key}_min`] = String(value.min);
      if (value.max !== undefined) system[`${key}_max`] = String(value.max);
    } else {
      system[key] = parameter.type === "number-infinity" ? String(value) : value;
    }
  }
}

async function getRegionBehaviors(config, scene, prefix) {
  const definitions = config.regionUuid ? [config, ...(config.regions ?? [])] : config.regions ?? [];
  const regions = new Map();
  for (const definition of definitions) {
    const region = scene.regions.get(definition.regionUuid) ?? await globalThis.fromUuid?.(definition.regionUuid);
    if (region?.documentName !== "Region" || region.parent?.id !== scene.id) {
      throw new Error("Região de FXMaster indisponível na cena atual.");
    }
    const effects = definition.type && !definition.kind && Array.isArray(definition.effects)
      ? definition.effects.map(effect => ({ ...effect, kind: effect.kind ?? definition.type }))
      : getEffects(definition);
    const behaviors = regions.get(region) ?? new Map();
    for (const { kind, type, options } of effects) {
      const behaviorType = REGION_TYPES[kind];
      const parameters = getParameters(kind, type);
      const behavior = behaviors.get(kind) ?? {
        type: behaviorType,
        name: MODULE_TITLE,
        system: { events: [] },
        flags: { [MODULE_ID]: { [REGION_FLAG]: prefix } }
      };
      applyRegionOptions(behavior.system, type, options, parameters);
      behaviors.set(kind, behavior);
    }
    regions.set(region, behaviors);
  }
  return regions;
}

async function clearOwnedEffects(api, prefix, scenes) {
  for (const scene of scenes) {
    await removeSceneEffects(api, scene, prefix);
    for (const region of scene.regions ?? []) {
      const owned = region.behaviors.filter(behavior => {
        const owner = readSoundboardFlag(behavior, REGION_FLAG);
        return typeof owner === "string" && owner.startsWith(prefix);
      });
      if (owned.length) await region.deleteEmbeddedDocuments("RegionBehavior", owned.map(behavior => behavior.id));
    }
  }
}

function cueDuration(config, effects) {
  const timedShakeSeconds = Math.max(0, ...effects.map(effect => effect.type === "screenShake"
    ? Number(effect.options.duration ?? 1.5) : 0));
  const duration = Number(config.durationMs ?? (timedShakeSeconds ? timedShakeSeconds * 1000 : 500));
  return Number.isFinite(duration) ? Math.min(30000, Math.max(100, duration)) : 500;
}

export function createFxEngine() {
  let pending = Promise.resolve();
  const cueTimers = new Set();

  function enqueue(operation) {
    const next = pending.then(operation);
    pending = next.catch(() => {});
    return next;
  }

  function startLayer(id, config, scene = globalThis.canvas?.scene) {
    return enqueue(async () => {
      const api = getApi();
      if (!api || !scene || !config) return false;

      const prefix = layerPrefix(id);
      const effects = config.regionUuid ? [] : withOwnedIds(getEffects(config), prefix);
      const regions = await getRegionBehaviors(config, scene, prefix);
      const scenes = new Map(Array.from(globalThis.game?.scenes ?? [], item => [item.id, item]));
      scenes.set(scene.id, scene);
      await clearOwnedEffects(api, prefix, scenes.values());

      try {
        if (effects.length) await api.play({ scene, effects, skipFading: Boolean(config.skipFading) });
        for (const [region, behaviors] of regions) {
          if (behaviors.size) await region.createEmbeddedDocuments("RegionBehavior", [...behaviors.values()]);
        }
      } catch (error) {
        try {
          await clearOwnedEffects(api, prefix, scenes.values());
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], "Falha ao restaurar o efeito de FXMaster.");
        }
        throw error;
      }
      return effects.length > 0 || regions.size > 0;
    });
  }

  function stopLayer(id) {
    return enqueue(() => clearOwnedEffects(getApi(), layerPrefix(id), globalThis.game?.scenes ?? []));
  }

  function stopAll() {
    return enqueue(() => {
      for (const timer of cueTimers) clearTimeout(timer);
      cueTimers.clear();
      return clearOwnedEffects(getApi(), OWNED_PREFIX, globalThis.game?.scenes ?? []);
    });
  }

  function trigger(config, scene = globalThis.canvas?.scene) {
    return enqueue(async () => {
      const api = getApi();
      if (!api || !scene || !config) return false;

      const prefix = `${OWNED_PREFIX}Cue_${globalThis.foundry.utils.randomID()}_`;
      const effects = withOwnedIds(getEffects(config), prefix);
      if (effects.length) {
        const duration = cueDuration(config, effects);
        await api.play({ scene, effects, skipFading: true });
        const timer = setTimeout(() => {
          cueTimers.delete(timer);
          void enqueue(() => removeSceneEffects(api, scene, prefix)).catch(error => console.warn("Nexus | FXMaster", error));
        }, duration);
        cueTimers.add(timer);
      }

      if (config.macroUuid) {
        const macro = await globalThis.fromUuid?.(config.macroUuid);
        if (macro?.documentName !== "Macro" || !macro.canExecute) throw new Error("Macro de FXMaster indisponível.");
        await macro.execute();
      }
      return effects.length > 0 || Boolean(config.macroUuid);
    });
  }

  return { startLayer, stopLayer, trigger, stopAll };
}

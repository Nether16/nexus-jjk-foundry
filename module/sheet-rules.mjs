import { getAttributeMax, getXpTarget, NEXUS_ATTRIBUTES, NEXUS_ORIGINS, NEXUS_TALENTS } from "./config.mjs";
import { getCurseOrigin } from "./curse-config.mjs";

export const numericRuleValue = value => Number(value) || 0;

export function getSheetDefense(attributes) {
  return 10 + numericRuleValue(attributes.agilidade) + Math.floor(numericRuleValue(attributes.vigor) / 2);
}

export function isEditableAttribute(value, level, isShikigami = false) {
  return Number.isInteger(value) && value >= 0 && (isShikigami || value <= getAttributeMax(level));
}

export function calculateCharacterSheet({ level, attributes, origin, selectedTalents, hp, ea, actorType, originConfig }) {
  level = numericRuleValue(level);
  const config = originConfig ?? (actorType === "curse" ? getCurseOrigin(origin?.key) : NEXUS_ORIGINS[origin?.key] ?? NEXUS_ORIGINS.feiticeiro);
  const bonuses = config.alts?.[origin?.variant]?.bonuses;
  const hpBase = config.hpMultiplier === 100 ? 200 : 100;
  const eaBase = config.eaMultiplier === 100 ? 200 : 100;
  const extraHpPerLevel = (bonuses?.hpMultiplier ?? config.hpMultiplier) - config.hpMultiplier;
  const talents = new Set(selectedTalents);
  const talentEAPerLevel = NEXUS_TALENTS.reduce((total, talent) => total + (talents.has(talent.name) ? talent.eaPerLevel ?? 0 : 0), 0);
  const hpMax = hpBase + level * config.hpMultiplier + numericRuleValue(attributes.vigor) * 25 +
    (bonuses?.hpInitial ?? 0) + Math.max(level - 1, 0) * extraHpPerLevel;
  const eaMax = config.hasEA ? eaBase + level * (config.eaMultiplier + talentEAPerLevel) + numericRuleValue(attributes.jujutsu) * 10 : 0;
  const spent = Object.keys(NEXUS_ATTRIBUTES).reduce((total, key) => total + numericRuleValue(attributes[key]), 0);
  return {
    hpMax, eaMax, hp: Math.min(Math.max(numericRuleValue(hp), 0), hpMax), ea: Math.min(Math.max(numericRuleValue(ea), 0), eaMax),
    movement: 9 + numericRuleValue(attributes.agilidade), defense: getSheetDefense(attributes),
    attributePoints: 10 + level * 5 - spent, attributeMax: getAttributeMax(level), xpTarget: getXpTarget(level),
  };
}

export function calculateShikigamiSheet({ level, attributes, hp }) {
  const hpMax = 50 + 25 * Math.max(numericRuleValue(level) - 1, 0) + numericRuleValue(attributes.vigor) * 25;
  return { hpMax, hp: Math.min(Math.max(numericRuleValue(hp), 0), hpMax), defense: getSheetDefense(attributes) };
}

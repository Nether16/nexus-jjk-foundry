import { NEXUS_MAX_LEVEL, NEXUS_ORIGINS } from "./config.mjs";
import { NEXUS_KNOWLEDGE } from "./knowledge.mjs";
import { getCurseOrigin } from "./curse-config.mjs";
import { getShikigamiLevel } from "./shikigami.mjs";
import { calculateCharacterSheet, calculateShikigamiSheet } from "./sheet-rules.mjs";

const {
  BooleanField,
  FilePathField,
  HTMLField,
  NumberField,
  SchemaField,
  StringField
} = foundry.data.fields;

const numberField = (initial = 0, options = {}) => new NumberField({
  required: true,
  nullable: false,
  initial,
  ...options
});

const stringField = (initial = "") => new StringField({
  required: true,
  nullable: false,
  initial
});

export class NexusCharacterData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ienes: stringField(),
      organization: stringField(),
      grade: stringField(),
      level: numberField(1, { integer: true, min: 0, max: NEXUS_MAX_LEVEL }),
      xp: new SchemaField({
        value: numberField(0, { integer: true, min: 0 }),
        target: numberField(100, { integer: true, min: 0, persisted: false })
      }),
      attributes: new SchemaField({
        forca: numberField(0, { integer: true }),
        destreza: numberField(0, { integer: true }),
        agilidade: numberField(0, { integer: true }),
        vigor: numberField(0, { integer: true }),
        percepcao: numberField(0, { integer: true }),
        inteligencia: numberField(0, { integer: true }),
        jujutsu: numberField(0, { integer: true }),
        fdv: numberField(0, { integer: true })
      }),
      hp: new SchemaField({
        value: numberField(150, { integer: true, min: 0 }),
        max: numberField(150, { integer: true, min: 0, persisted: false })
      }),
      ea: new SchemaField({
        value: numberField(150, { integer: true, min: 0 }),
        max: numberField(150, { integer: true, min: 0, persisted: false })
      }),
      movement: numberField(9, { integer: true, persisted: false }),
      defense: numberField(10, { integer: true, persisted: false }),
      attributePoints: numberField(15, { integer: true, persisted: false }),
      attributeMax: numberField(5, { integer: true, min: 0, persisted: false }),
      equippedWeaponId: stringField(),
      origin: new SchemaField({
        key: stringField("feiticeiro"),
        variant: stringField(),
        image: new FilePathField({
          blank: true,
          categories: ["IMAGE", "VIDEO"]
        }),
        description: new HTMLField({ initial: "" }),
        effects: new HTMLField({ initial: "" })
      }),
      knowledgeLevels: new SchemaField(Object.fromEntries(
        Object.keys(NEXUS_KNOWLEDGE).map(key => [
          key,
          numberField(0, { integer: true, min: 0, max: 3 })
        ])
      )),
      history: new HTMLField({ initial: "" }),
      notes: new HTMLField({ initial: "" })
    };
  }

  _getOriginConfig() {
    return NEXUS_ORIGINS[this.origin.key] ?? NEXUS_ORIGINS.feiticeiro;
  }

  prepareDerivedData() {
    super.prepareDerivedData();

    const selectedTalents = Array.from(this.parent?.type === "character" ? this.parent.items ?? [] : [])
      .filter(item => item.type === "talent").map(item => item.name);
    const derived = calculateCharacterSheet({
      level: this.level, attributes: this.attributes, origin: this.origin, selectedTalents,
      hp: this.hp.value, ea: this.ea.value, originConfig: this._getOriginConfig(),
    });
    this.hp.max = derived.hpMax;
    this.hp.value = derived.hp;
    this.ea.max = derived.eaMax;
    this.ea.value = derived.ea;
    this.movement = derived.movement;
    this.defense = derived.defense;
    this.attributePoints = derived.attributePoints;
    this.attributeMax = derived.attributeMax;
    this.xp.target = derived.xpTarget;
  }
}

/** Ator visual: nome, retrato e token usam os campos nativos do Foundry. */
export class NexusTokenData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {};
  }
}

/** Shikigami mantém somente seus atributos físicos e recursos próprios. */
export class NexusShikigamiData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      level: numberField(null, { nullable: true, integer: true, min: 0, persisted: false }),
      invokerId: stringField(),
      attributes: new SchemaField({
        forca: numberField(0, { integer: true, min: 0 }),
        destreza: numberField(0, { integer: true, min: 0 }),
        agilidade: numberField(0, { integer: true, min: 0 }),
        vigor: numberField(0, { integer: true, min: 0 })
      }),
      hp: new SchemaField({
        value: numberField(50, { integer: true, min: 0 }),
        max: numberField(50, { integer: true, min: 0, persisted: false })
      }),
      movement: numberField(null, { nullable: true, min: 0 }),
      defense: numberField(10, { integer: true, persisted: false }),
      notes: new HTMLField({ initial: "" })
    };
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    this.level = getShikigamiLevel({ type: "shikigami", system: this });
    const derived = calculateShikigamiSheet({ level: this.level, attributes: this.attributes, hp: this.hp.value });
    this.hp.max = derived.hpMax;
    this.hp.value = derived.hp;
    this.defense = derived.defense;
  }
}

/** Compartilha a ficha base, usando os graus e multiplicadores das maldições. */
export class NexusCurseData extends NexusCharacterData {
  static defineSchema() {
    const schema = super.defineSchema();
    schema.origin = new SchemaField({
      key: stringField("grau4"),
      variant: stringField(),
      image: new FilePathField({ blank: true, categories: ["IMAGE", "VIDEO"] }),
      description: new HTMLField({ initial: "" }),
      effects: new HTMLField({ initial: "" })
    });
    schema.hp = new SchemaField({
      value: numberField(150, { integer: true, min: 0 }),
      max: numberField(175, { integer: true, min: 0, persisted: false })
    });
    schema.ea = new SchemaField({
      value: numberField(150, { integer: true, min: 0 }),
      max: numberField(175, { integer: true, min: 0, persisted: false })
    });
    return schema;
  }

  _getOriginConfig() {
    return getCurseOrigin(this.origin.key);
  }
}

export class NexusItemData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: new HTMLField({ initial: "" }),
      attack: stringField(),
      cost: stringField(),
      effect: stringField(),
      isWeapon: new BooleanField({ required: true, nullable: true, initial: null }),
      isAffiliatedWeapon: new BooleanField({ required: true, nullable: false, initial: false }),
      weaponDamage: numberField(0, { min: 0 }),
      quantity: numberField(1, { integer: true, min: 0 }),
      locked: new BooleanField({ required: true, nullable: false, initial: false })
    };
  }
}

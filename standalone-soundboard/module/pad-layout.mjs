const DEFAULT_COLUMNS = 5;
export const MAX_COLUMNS = 10;
const MAX_ROWS = 1000;
export const DEFAULT_GROUP_COLOR = "#bd5866";

const bottom = item => item.y + item.h;
const right = item => item.x + item.w;
const validColumns = value => Number.isInteger(value) && value >= 1 && value <= MAX_COLUMNS;
const overlaps = (a, b) => a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y && right(inner) <= right(outer) && bottom(inner) <= bottom(outer);
const groupAllows = (group, pad) => !overlaps(group, pad) || contains(group, pad);
const own = (object, id) => object && Object.hasOwn(object, id) ? object[id] : undefined;

export function normalizeGroupColor(value) {
  if (typeof value !== "string" || value.length !== 7 || !/^#[0-9a-f]{6}$/i.test(value)) return DEFAULT_GROUP_COLOR;
  return value.toLowerCase();
}

function inBounds(item, columns, rows) {
  return item && [item.x, item.y, item.w, item.h].every(Number.isSafeInteger) && item.x >= 0 && item.y >= 0
    && item.w >= 1 && item.h >= 1 && right(item) <= columns && bottom(item) <= rows;
}

function firstOpenRect(layout, w, h, limit = Infinity) {
  const obstacles = [...layout.groups, ...Object.values(layout.pads)];
  const maxY = Math.min(limit - h, layoutRowCount(layout));
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x + w <= layout.columns; x++) {
      const rect = { x, y, w, h };
      if (!obstacles.some(obstacle => overlaps(rect, obstacle))) return rect;
    }
  }
  return null;
}

export function createPadLayout(board, columns = DEFAULT_COLUMNS) {
  const saved = board.padLayout;
  columns = validColumns(saved?.columns) ? saved.columns : validColumns(columns) ? columns : DEFAULT_COLUMNS;
  const groups = [];
  const groupIds = new Set();
  for (const group of Array.isArray(saved?.groups) ? saved.groups : []) {
    if (!inBounds(group, columns, MAX_ROWS) || typeof group.id !== "string" || !group.id || groupIds.has(group.id)
      || groups.some(other => overlaps(group, other))) continue;
    const { id, name, color, x, y, w, h } = group;
    groups.push({ id, name: typeof name === "string" && name.trim() ? name.trim().slice(0, 48) : "Grupo", color: normalizeGroupColor(color), x, y, w, h });
    groupIds.add(id);
  }

  const ids = new Set(board.pads.map(pad => pad.id));
  const pads = new Map();
  const occupied = new Set();
  const cells = function* ({ x, y, w, h }) {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) yield row * columns + col;
    }
  };
  for (const id of ids) {
    const rect = own(saved?.pads, id);
    if (!inBounds(rect, columns, MAX_ROWS + ids.size) || !groups.every(group => groupAllows(group, rect))) continue;
    const indices = [...cells(rect)];
    if (indices.some(index => occupied.has(index))) continue;
    const { x, y, w, h } = rect;
    pads.set(id, { x, y, w, h });
    indices.forEach(index => occupied.add(index));
  }

  for (const group of groups) for (const index of cells(group)) occupied.add(index);
  let index = 0;
  for (const id of ids) {
    if (pads.has(id)) continue;
    while (occupied.has(index)) index++;
    pads.set(id, { x: index % columns, y: Math.floor(index / columns), w: 1, h: 1 });
    index++;
  }
  return { columns, pads: Object.fromEntries(pads), groups };
}

export function layoutRowCount(layout) {
  return [...layout.groups, ...Object.values(layout.pads)].reduce((rows, item) => Math.max(rows, bottom(item)), 1);
}

export function findOpenPadSlot(layout) {
  return firstOpenRect(layout, 1, 1);
}

export function addLayoutGroup(layout, { id, name, color }) {
  if (typeof id !== "string" || !id || typeof name !== "string" || !name.trim() || layout.groups.some(group => group.id === id)) return null;
  const rect = firstOpenRect(layout, Math.min(2, layout.columns), 2, MAX_ROWS);
  return rect ? { ...layout, groups: [...layout.groups, { id, name: name.trim().slice(0, 48), color: normalizeGroupColor(color), ...rect }] } : null;
}

function updatePad(layout, id, rect, allowSwap = false) {
  const pads = Object.entries(layout.pads);
  const withinGrid = item => inBounds(item, layout.columns, MAX_ROWS + pads.length);
  const fitsGroups = item => layout.groups.every(group => groupAllows(group, item));
  if (!withinGrid(rect)) return null;

  const occupied = pads.filter(([otherId, other]) => otherId !== id && overlaps(rect, other));
  if (!occupied.length) return fitsGroups(rect) ? { ...layout, pads: { ...layout.pads, [id]: rect } } : null;
  if (!allowSwap || occupied.length > 1) return null;

  const [[otherId, other]] = occupied;
  const origin = layout.pads[id];
  const moved = { ...rect, x: other.x, y: other.y };
  const displaced = { ...other, x: origin.x, y: origin.y };
  if (!withinGrid(moved) || !withinGrid(displaced) || !fitsGroups(moved) || !fitsGroups(displaced)
    || overlaps(moved, displaced)) return null;
  if (pads.some(([key, pad]) => key !== id && key !== otherId && (overlaps(moved, pad) || overlaps(displaced, pad)))) return null;

  return { ...layout, pads: { ...layout.pads, [id]: moved, [otherId]: displaced } };
}

function updateGroup(layout, prior, next, movePads) {
  if (!inBounds(next, layout.columns, MAX_ROWS) || layout.groups.some(other => other !== prior && overlaps(next, other))) return null;
  const groups = layout.groups.map(other => other === prior ? next : other);
  const pads = Object.entries(layout.pads);
  if (!movePads) return pads.every(([, pad]) => groupAllows(next, pad)) ? { ...layout, groups } : null;

  const moving = new Map(pads.filter(([, pad]) => contains(prior, pad)).map(([id, pad]) => [id, {
    ...pad, x: pad.x + next.x - prior.x, y: pad.y + next.y - prior.y,
  }]));
  const moved = [...moving.values()];
  const staying = pads.filter(([id]) => !moving.has(id));
  for (const [, pad] of staying) {
    if (!groupAllows(next, pad) || moved.some(other => overlaps(pad, other))) return null;
  }
  return { ...layout, groups, pads: Object.fromEntries([...staying, ...moving]) };
}

export function moveLayoutItem(layout, type, id, x, y) {
  if (type === "pad") {
    const pad = own(layout.pads, id);
    return pad ? updatePad(layout, id, { ...pad, x, y }, true) : null;
  }
  if (type !== "group") return null;
  const group = layout.groups.find(item => item.id === id);
  return group ? updateGroup(layout, group, { ...group, x, y }, true) : null;
}

export function resizeLayoutItem(layout, type, id, w, h) {
  if (type === "pad") {
    const pad = own(layout.pads, id);
    return pad ? updatePad(layout, id, { ...pad, w, h }) : null;
  }
  if (type !== "group") return null;
  const group = layout.groups.find(item => item.id === id);
  return group ? updateGroup(layout, group, { ...group, w, h }, false) : null;
}

export function changeLayoutColumns(layout, columns) {
  if (!validColumns(columns) || [...layout.groups, ...Object.values(layout.pads)].some(item => right(item) > columns)) return null;
  return { ...layout, columns };
}

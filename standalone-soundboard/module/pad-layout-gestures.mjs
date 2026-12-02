import { moveLayoutItem, resizeLayoutItem } from "./pad-layout.mjs";

const HANDLE = "[data-layout-type][data-layout-id][data-layout-gesture]";
const ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};

function operation(handle, layout) {
  if (!layout || !handle) return null;
  const { layoutType: type, layoutId: id, layoutGesture: gesture } = handle.dataset;
  if (gesture !== "move" && gesture !== "resize") return null;
  const item = type === "pad" && Object.hasOwn(layout.pads, id) ? layout.pads[id]
    : type === "group" ? layout.groups.find(group => group.id === id) : null;
  return item ? { handle, layout, type, id, gesture, item } : null;
}

function destination({ layout, item, gesture }, dx, dy, visibleRows) {
  const target = { ...item };
  if (gesture === "move") {
    target.x += dx;
    target.y += dy;
    if (visibleRows) {
      target.x = Math.max(0, Math.min(layout.columns - item.w, target.x));
      target.y = Math.max(0, Math.min(visibleRows - item.h, target.y));
    }
  } else {
    target.w += dx;
    target.h += dy;
    if (visibleRows) {
      target.w = Math.max(1, Math.min(layout.columns - item.x, target.w));
      target.h = Math.max(1, Math.min(visibleRows - item.y, target.h));
    }
  }
  return target;
}

function apply({ layout, type, id, gesture, item }, target) {
  if (gesture === "move") {
    if (item.x === target.x && item.y === target.y) return layout;
    return moveLayoutItem(layout, type, id, target.x, target.y);
  }
  if (item.w === target.w && item.h === target.h) return layout;
  return resizeLayoutItem(layout, type, id, target.w, target.h);
}

function pointerPosition(root, event) {
  const bounds = root.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function edgeSpeed(position, start, end) {
  const edge = Math.min(34, (end - start) / 3);
  if (position < start + edge) return -Math.min(18, Math.ceil((start + edge - position) / 2));
  if (position > end - edge) return Math.min(18, Math.ceil((position - end + edge) / 2));
  return 0;
}

export function bindLayoutGestures(root, { getLayout, commit }, options = {}) {
  let drag;

  function cancel() {
    const active = drag;
    if (!active) return;
    drag = null;
    root.classList.remove("is-layout-dragging");
    active.preview.hidden = true;
    active.window.cancelAnimationFrame(active.frame);
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId);
  }

  function targetFor(active, event) {
    const position = pointerPosition(root, event);
    return destination(active,
      Math.round((position.x - active.start.x) / active.columnStep),
      Math.round((position.y - active.start.y) / active.rowStep),
      active.visibleRows);
  }

  function paint(active, event) {
    const target = targetFor(active, event);
    const next = apply(active, target);
    const { preview } = active;
    const rect = active.type === "pad" && next ? next.pads[active.id] : target;
    preview.style.gridColumn = `${rect.x + 1} / span ${rect.w}`;
    preview.style.gridRow = `${rect.y + 1} / span ${rect.h}`;
    preview.classList.toggle("is-invalid", !next);
    preview.hidden = next === active.layout;
  }

  function scrollAtEdges(active) {
    active.frame = null;
    if (drag !== active) return;
    if (getLayout() !== active.layout) return cancel();
    const { clientX, clientY } = active.point;
    const { gridScroll, mainScroll } = active;
    let scrolled = false;
    if (gridScroll && gridScroll.scrollWidth > gridScroll.clientWidth) {
      const { left, right, top, bottom } = gridScroll.getBoundingClientRect();
      if (clientY >= top && clientY <= bottom) {
        const prior = gridScroll.scrollLeft;
        gridScroll.scrollLeft += edgeSpeed(clientX, left, right);
        scrolled ||= gridScroll.scrollLeft !== prior;
      }
    }
    if (mainScroll && mainScroll.scrollHeight > mainScroll.clientHeight) {
      const { left, right } = gridScroll?.getBoundingClientRect() ?? root.getBoundingClientRect();
      if (clientX >= left && clientX <= right) {
        const { top, bottom } = mainScroll.getBoundingClientRect();
        const prior = mainScroll.scrollTop;
        mainScroll.scrollTop += edgeSpeed(clientY, top, bottom);
        scrolled ||= mainScroll.scrollTop !== prior;
      }
    }
    if (scrolled) {
      paint(active, active.point);
      active.frame = active.window.requestAnimationFrame(() => scrollAtEdges(active));
    }
  }

  root.addEventListener("pointerdown", event => {
    if (drag || event.button !== 0 || event.isPrimary === false) return;
    const active = operation(event.target.closest?.(HANDLE), getLayout());
    if (!active) return;
    const preview = root.querySelector(":scope > [data-layout-preview]");
    const view = root.ownerDocument.defaultView;
    const style = view.getComputedStyle(root);
    const columnStep = Number.parseFloat(style.gridTemplateColumns) + (Number.parseFloat(style.columnGap) || 0);
    const rowStep = Number.parseFloat(style.gridAutoRows) + (Number.parseFloat(style.rowGap) || 0);
    const visibleRows = style.gridTemplateRows.trim().split(/\s+/).length;
    if (!preview || !(columnStep > 0) || !(rowStep > 0)) return;
    event.preventDefault();
    active.handle.focus({ preventScroll: true });
    active.handle.setPointerCapture(event.pointerId);
    drag = { ...active, pointerId: event.pointerId, start: pointerPosition(root, event), columnStep, rowStep, visibleRows, preview,
      window: view, gridScroll: root.closest(".nx-pad-grid-scroll"), mainScroll: root.closest(".nx-main"), frame: null };
    root.classList.add("is-layout-dragging");
  }, options);

  root.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (getLayout() !== drag.layout) return cancel();
    const active = drag;
    active.point = { clientX: event.clientX, clientY: event.clientY };
    paint(active, event);
    active.frame ??= active.window.requestAnimationFrame(() => scrollAtEdges(active));
  }, options);

  root.addEventListener("pointerup", event => {
    const active = drag;
    if (!active || event.pointerId !== active.pointerId) return;
    const target = getLayout() === active.layout ? targetFor(active, event) : null;
    const next = target && apply(active, target);
    cancel();
    if (next && next !== active.layout) commit(next, active.type, active.id, active.gesture);
  }, options);

  for (const type of ["pointercancel", "lostpointercapture"]) {
    root.addEventListener(type, event => {
      if (drag?.pointerId === event.pointerId) cancel();
    }, options);
  }

  root.addEventListener("keydown", event => {
    const active = operation(event.target.closest?.(HANDLE), getLayout());
    if (!active) return;
    if (drag && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return cancel();
    }
    if (drag || !Object.hasOwn(ARROWS, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const [dx, dy] = ARROWS[event.key];
    const next = apply(active, destination(active, dx, dy));
    if (next && next !== active.layout) commit(next, active.type, active.id, active.gesture);
  }, options);

  options.signal?.addEventListener("abort", cancel, { once: true });
  return cancel;
}

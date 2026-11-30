type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown> & { class?: string; style?: string; html?: string };

export function h(tag: string, attrs: Attrs | null = null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'html') el.innerHTML = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}
function append(el: HTMLElement, c: Child) {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) { for (const x of c) append(el, x); return; }
  el.append(c instanceof Node ? c : document.createTextNode(String(c)));
}
export function icon(svg: string, cls = '') {
  return h('span', { class: cls, style: 'display:inline-flex', html: svg });
}
export function bar(frac: number, color: string, w?: number) {
  return h('div', { class: 'bar', style: w ? `width:${w}px` : '' }, h('i', { style: `width:${Math.max(0, Math.min(1, frac)) * 100}%;background:${color}` }));
}
export function lvl(n: number, max: number) {
  return h('span', { class: 'lvl' }, Array.from({ length: max }, (_, i) => h('i', { class: i < n ? 'on' : '' })));
}
export function initials(nome: string) {
  const w = nome.replace(/^(Regno|Repubblica|Impero|Lega|Città|Polis|Tribù) (di |d’|del |dell’|della )?/i, '').split(/[\s’']/).filter(Boolean);
  return (w[0]?.[0] ?? '?').toUpperCase();
}

// ——— schede a tendina: si trascinano verso il basso per chiuderle (o ridurle), verso l'alto per espanderle ———
export interface SheetOpts { onClose: () => void; collapsible?: () => boolean; isCollapsed?: () => boolean; setCollapsed?: (v: boolean) => void }
export function sheetDrag(el: HTMLElement, o: SheetOpts) {
  let start: { y: number; id: number; t: number; grab: boolean } | null = null, dy = 0;
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('.grab, .panel-head, .cimg-wrap, .peek-head')) return;
    if (t.closest('button, select, input, a')) return;
    start = { y: e.clientY, id: e.pointerId, t: performance.now(), grab: !!t.closest('.grab, .peek-head') }; dy = 0;
    el.style.transition = 'none';
    try { el.setPointerCapture(e.pointerId); } catch { /* niente */ }
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    dy = e.clientY - start.y;
    if (Math.abs(dy) > 6) el.classList.add('dragging');
    const canUp = !!o.collapsible?.() && !!o.isCollapsed?.();
    el.style.transform = `translateY(${dy > 0 ? dy : canUp ? Math.max(dy, -60) * 0.5 : 0}px)`;
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const fast = performance.now() - start.t < 250, onGrab = start.grab;
    start = null;
    el.classList.remove('dragging');
    el.style.transition = 'transform .18s ease-out';
    el.style.transform = '';
    const coll = !!o.collapsible?.();
    if (Math.abs(dy) < 6) {
      // tocco sulla maniglia: espande o riduce
      if (coll && onGrab) o.setCollapsed?.(!o.isCollapsed?.());
      return;
    }
    if (dy > 70 || (fast && dy > 30)) {
      if (coll && !o.isCollapsed?.()) o.setCollapsed?.(true);
      else { el.style.transform = 'translateY(110%)'; setTimeout(() => o.onClose(), 160); }
    } else if (dy < -30 && coll && o.isCollapsed?.()) o.setCollapsed?.(false);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
export function grab() { return h('div', { class: 'grab' }, h('i')); }

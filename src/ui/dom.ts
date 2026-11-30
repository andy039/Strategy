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
const EASE = 'cubic-bezier(.22,.8,.24,1)';
export function sheetDrag(el: HTMLElement, o: SheetOpts) {
  let start: { y: number; id: number; t: number; grab: boolean } | null = null, dy = 0, raf = 0;
  let last: { y: number; t: number }[] = [];
  // cambio di altezza animato: la scheda scivola dalla posizione di prima a quella nuova
  const flip = (fn: () => void) => {
    const before = el.getBoundingClientRect().top;
    el.style.transform = '';
    fn();
    const after = el.getBoundingClientRect().top;
    const d = before - after;
    if (Math.abs(d) > 1) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'translateY(0)' }], { duration: 300, easing: EASE });
  };
  const setCollapsed = (v: boolean) => flip(() => o.setCollapsed?.(v));
  const close = () => {
    const cur = el.getBoundingClientRect().top;
    el.style.transform = '';
    const base = el.getBoundingClientRect().top;
    const a = el.animate([{ transform: `translateY(${cur - base}px)`, opacity: 1 }, { transform: `translateY(${window.innerHeight - base}px)`, opacity: 0.6 }], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    a.onfinish = () => o.onClose();
  };
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('.grab, .panel-head, .cimg-wrap, .peek-head')) return;
    if (t.closest('button, select, input, a')) return;
    start = { y: e.clientY, id: e.pointerId, t: performance.now(), grab: !!t.closest('.grab, .peek-head') }; dy = 0;
    last = [{ y: e.clientY, t: performance.now() }];
    for (const a of el.getAnimations()) a.cancel();
    try { el.setPointerCapture(e.pointerId); } catch { /* niente */ }
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    dy = e.clientY - start.y;
    last.push({ y: e.clientY, t: performance.now() }); if (last.length > 6) last.shift();
    if (Math.abs(dy) > 4) el.classList.add('dragging');
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const canUp = !!o.collapsible?.() && !!o.isCollapsed?.();
      // verso l'alto: resistenza elastica
      const off = dy > 0 ? dy : canUp ? -Math.sqrt(-dy) * 6 : -Math.sqrt(-dy) * 2;
      el.style.transform = `translateY(${off}px)`;
    });
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const onGrab = start.grab;
    start = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    el.classList.remove('dragging');
    const a = last[0], b = last[last.length - 1];
    const vel = a && b && b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0; // px/ms
    const coll = !!o.collapsible?.();
    const snapBack = () => {
      const cur = el.getBoundingClientRect().top;
      el.style.transform = '';
      const base = el.getBoundingClientRect().top;
      if (Math.abs(cur - base) > 1) el.animate([{ transform: `translateY(${cur - base}px)` }, { transform: 'translateY(0)' }], { duration: 260, easing: EASE });
    };
    if (Math.abs(dy) < 5) {
      el.style.transform = '';
      // tocco sulla maniglia: espande o riduce
      if (coll && onGrab) setCollapsed(!o.isCollapsed?.());
      return;
    }
    if (dy > 80 || vel > 0.5) {
      if (coll && !o.isCollapsed?.()) setCollapsed(true);
      else close();
    } else if ((dy < -30 || vel < -0.5) && coll && o.isCollapsed?.()) setCollapsed(false);
    else snapBack();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return { setCollapsed, close };
}
export function grab() { return h('div', { class: 'grab' }, h('i')); }

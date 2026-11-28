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

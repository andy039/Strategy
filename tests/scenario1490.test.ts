import { describe, expect, it } from 'vitest';
import { inAmerica } from '../src/core/map';
import { tick } from '../src/core/sim';
import { createState, FREE } from '../src/core/state';
import { formatDate } from '../src/core/util';

describe('scenario 1490', () => {
  it('nazioni, data e scoperta dell’America con le colonie', () => {
    const s = createState('genova', 7, '1490');
    expect(formatDate(0, s.anno0!)).toBe('1 Gennaio 1490 d.C.');
    const vive = Object.values(s.nazioni).filter((n) => n.viva && !n.libera);
    expect(vive.length).toBeGreaterThan(70);
    for (const id of ['spagna', 'genova', 'ottomani', 'ming', 'aztechi', 'inca', 'moscovia']) expect(s.nazioni[id]).toBeTruthy();
    expect(s.nazioni.genova.tech).toContain('nav_oceanica');
    const counts: Record<string, number> = {};
    for (const p of Object.values(s.province)) counts[p.owner] = (counts[p.owner] ?? 0) + 1;
    console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}:${v}`).join(' '), 'libere', counts[FREE]);
    expect(s.scoperte?.america).toBe(false);
    for (let i = 0; i < 360 * 4; i++) { tick(s); s.eventi = []; }
    expect(s.scoperte?.america).toBe(true);
    const colonie = Object.values(s.province).filter((p) => inAmerica(p.id) && !inAmerica(s.nazioni[p.owner]?.capitale ?? p.id) && p.owner !== FREE);
    console.log('colonie americane', colonie.length, [...new Set(colonie.map((p) => p.owner))].join(','));
    expect(colonie.length).toBeGreaterThan(0);
  });
});

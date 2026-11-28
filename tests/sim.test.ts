import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/state';
import { tick } from '../src/core/sim';
import { totalMen } from '../src/core/util';

describe('simulazione del mondo', () => {
  it('gira per 6 anni senza errori e resta coerente', () => {
    const s = createState('roma', 12345);
    const t0 = performance.now();
    for (let i = 0; i < 360 * 6; i++) {
      tick(s);
      if (s.eventi.length) s.eventi = [];
    }
    const ms = performance.now() - t0;
    const alive = Object.values(s.nazioni).filter((n) => n.viva && !n.ribelle && !n.libera).length;
    const men = s.armate.filter((a) => a.kind === 'terra').reduce((t, a) => t + totalMen(a.units), 0);
    const tech = Object.values(s.nazioni).reduce((t, n) => t + n.tech.length, 0);
    console.log(`6 anni in ${ms.toFixed(0)} ms — nazioni vive ${alive}, guerre ${s.guerre.length}, armate ${s.armate.length}, uomini ${Math.round(men)}, tecnologie ${tech}`);
    console.log(s.log.slice(-20).map((l) => l.testo).join('\n'));
    for (const p of Object.values(s.province)) {
      expect(s.nazioni[p.owner]).toBeTruthy();
      expect(s.nazioni[p.controller]).toBeTruthy();
      expect(Number.isFinite(p.pop)).toBe(true);
    }
    for (const n of Object.values(s.nazioni)) { expect(Number.isFinite(n.oro)).toBe(true); for (const v of Object.values(n.beni)) expect(Number.isFinite(v)).toBe(true); }
    for (const a of s.armate) for (const v of Object.values(a.units)) expect(Number.isFinite(v)).toBe(true);
    expect(alive).toBeGreaterThan(60);
  });
});

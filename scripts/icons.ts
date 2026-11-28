// Genera le icone Android dell'app (globo stilizzato su fondo scuro).
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
const res = path.resolve(import.meta.dirname, '../android/app/src/main/res');
const sizes: Record<string, number> = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
function draw(size: number, round: boolean, fg = false) {
  const c = createCanvas(size, size), g = c.getContext('2d');
  const s = size;
  if (!fg) {
    g.fillStyle = '#0f1b2d';
    if (round) { g.beginPath(); g.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); g.fill(); } else { g.beginPath(); g.roundRect(0, 0, s, s, s * 0.22); g.fill(); }
  }
  const r = fg ? s * 0.28 : s * 0.34;
  g.save(); g.translate(s / 2, s / 2);
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fillStyle = '#2b6cb0'; g.fill();
  g.clip();
  g.fillStyle = '#e9c46a';
  g.beginPath(); g.ellipse(-r * 0.25, -r * 0.15, r * 0.45, r * 0.32, -0.4, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#c8323c';
  g.beginPath(); g.ellipse(r * 0.35, r * 0.3, r * 0.35, r * 0.22, 0.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#6a994e';
  g.beginPath(); g.ellipse(r * 0.45, -r * 0.45, r * 0.3, r * 0.18, 0.2, 0, Math.PI * 2); g.fill();
  g.restore();
  g.strokeStyle = '#e5ecf5'; g.lineWidth = Math.max(1.5, s * 0.03);
  g.beginPath(); g.arc(s / 2, s / 2, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.ellipse(s / 2, s / 2, r * 1.45, r * 0.42, -0.35, 0, Math.PI * 2); g.stroke();
  return c.encode('png');
}
for (const [d, sz] of Object.entries(sizes)) {
  const dir = path.join(res, `mipmap-${d}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), await draw(sz, false));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), await draw(sz, true));
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), await draw(Math.round(sz * 2.25), false, true));
}
const bg = path.join(res, 'values/ic_launcher_background.xml');
if (fs.existsSync(bg)) fs.writeFileSync(bg, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0F1B2D</color>\n</resources>\n');
console.log('icone generate');

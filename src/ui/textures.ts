import * as THREE from 'three';

/** Procedural textures (no external assets), sized to real dimensions. */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}
const tex = (c: HTMLCanvasElement, srgb = true) => {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

/**
 * Perforated door alpha: hexagonal hole field inside a solid frame.
 * 512 × 1792 px over 0.56 × 1.96 m → ~1.1 mm per px; 5 mm holes on 8 mm pitch.
 */
export function doorAlpha(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 1792);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 1792);
  g.fillStyle = '#000';
  const pitch = 8, r = 2.6;
  for (let y = 70, row = 0; y < 1792 - 70; y += pitch * 0.866, row++) {
    for (let x = 40 + (row % 2 ? pitch / 2 : 0); x < 512 - 40; x += pitch) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Latch zone stays solid.
  g.fillStyle = '#fff';
  g.fillRect(440, 760, 50, 280);
  return tex(c, false);
}

/** Door finish: dark powder-coated steel with a faint pressed edge. */
export function doorColor(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 448);
  g.fillStyle = '#23272c';
  g.fillRect(0, 0, 128, 448);
  g.strokeStyle = '#30353b';
  g.lineWidth = 3;
  g.strokeRect(5, 5, 118, 438);
  return tex(c);
}

/**
 * Rack front behind the door: 42U rails with unit marks, a 1U ToR switch
 * with QSFP cages, blanking panels and eight 4U GPU nodes with drive bays.
 */
export function serverFace(): THREE.CanvasTexture {
  const W = 512, H = 1792;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#0d0f11';
  g.fillRect(0, 0, W, H);
  const rail = 30, uH = (H - 40) / 42;
  g.fillStyle = '#2b3036';
  g.fillRect(0, 0, rail, H);
  g.fillRect(W - rail, 0, rail, H);
  g.fillStyle = '#7c858e';
  g.font = '15px sans-serif';
  for (let u = 0; u <= 42; u++) {
    const y = 20 + u * uH;
    g.fillRect(rail - (u % 5 === 0 ? 12 : 6), y, u % 5 === 0 ? 12 : 6, 1.5);
    if (u % 5 === 0 && u > 0 && u < 42) g.fillText(String(42 - u + 1), 2, y - 3);
    // cage-nut holes
    g.fillStyle = '#16191c';
    g.fillRect(8, y + uH * 0.3, 6, 6);
    g.fillRect(W - 14, y + uH * 0.3, 6, 6);
    g.fillStyle = '#7c858e';
  }
  const unit = (u0: number, n: number) => ({ y: 20 + u0 * uH + 1, h: n * uH - 2 });
  // ToR switch at U41 (1U) with 32 QSFP cages.
  const sw = unit(1, 1);
  g.fillStyle = '#25292e';
  g.fillRect(rail + 2, sw.y, W - 2 * rail - 4, sw.h);
  for (let p = 0; p < 32; p++) {
    g.fillStyle = '#0a0b0c';
    g.fillRect(rail + 14 + p * 13.2, sw.y + 6, 10, sw.h - 12);
  }
  // Management switch U40 (1U), blanking U36–U39.
  const mg = unit(2, 1);
  g.fillStyle = '#2a2e33';
  g.fillRect(rail + 2, mg.y, W - 2 * rail - 4, mg.h);
  for (let p = 0; p < 24; p++) { g.fillStyle = '#121416'; g.fillRect(rail + 40 + p * 14, mg.y + 9, 10, mg.h - 18); }
  for (let b = 3; b < 8; b++) {
    const bl = unit(b, 1);
    g.fillStyle = '#1b1e22';
    g.fillRect(rail + 2, bl.y, W - 2 * rail - 4, bl.h);
    g.fillStyle = '#23272c';
    for (let k = 0; k < 30; k++) g.fillRect(rail + 20 + k * 14, bl.y + bl.h / 2 - 1, 8, 2);
  }
  // Eight 4U GPU nodes: U2..U33.
  for (let n = 0; n < 8; n++) {
    const nd = unit(8 + n * 4, 4);
    g.fillStyle = '#1f2327';
    g.fillRect(rail + 2, nd.y, W - 2 * rail - 4, nd.h);
    // honeycomb intake
    g.fillStyle = '#121416';
    for (let yy = nd.y + 10; yy < nd.y + nd.h - 10; yy += 7) {
      for (let xx = rail + 20 + ((yy / 7) % 2 ? 3 : 0); xx < W - rail - 150; xx += 7) g.fillRect(xx, yy, 4, 4);
    }
    // NVMe bays
    for (let b = 0; b < 4; b++) {
      g.fillStyle = '#2d3238';
      g.fillRect(W - rail - 140 + b * 30, nd.y + 10, 26, nd.h - 20);
      g.fillStyle = '#4b525a';
      g.fillRect(W - rail - 136 + b * 30, nd.y + nd.h - 22, 18, 4);
    }
    // ears / handles
    g.fillStyle = '#3a4048';
    g.fillRect(rail + 4, nd.y + 6, 8, nd.h - 12);
    g.fillRect(W - rail - 12, nd.y + 6, 8, nd.h - 12);
  }
  // 1U PDU-fed power shelf at U1.
  const ps = unit(41, 1);
  g.fillStyle = '#26292d';
  g.fillRect(rail + 2, ps.y, W - 2 * rail - 4, ps.h);
  return tex(c);
}

/** Raised-floor tile, 600 mm. Perforated variant for cold aisles. */
export function floorTile(perforated = false): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = perforated ? '#9fa5ab' : '#a9aeb3';
  g.fillRect(0, 0, 256, 256);
  if (perforated) {
    g.fillStyle = '#5c6268';
    for (let y = 22; y < 236; y += 9) for (let x = 22; x < 236; x += 9) g.fillRect(x, y, 5, 5);
  } else {
    // subtle speckle of a high-pressure laminate
    for (let i = 0; i < 1800; i++) { g.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.04)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  }
  g.strokeStyle = '#6f757b';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, 253, 253);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Breaker panel / PDU display face. */
export function pduFace(energised: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(256, 640);
  g.fillStyle = '#b9bec4';
  g.fillRect(0, 0, 256, 640);
  g.fillStyle = energised ? '#1e3546' : '#1a1c1f';
  g.fillRect(64, 60, 128, 64);
  g.fillStyle = energised ? '#7fd1f2' : '#3b4046';
  g.font = '22px monospace';
  g.fillText(energised ? '415V 63A' : '---- ---', 76, 102);
  for (let r = 0; r < 12; r++) for (let k = 0; k < 4; k++) {
    g.fillStyle = '#8d939a';
    g.fillRect(40 + k * 46, 170 + r * 34, 36, 24);
    g.fillStyle = energised ? '#2f3a44' : '#5a5f65';
    g.fillRect(52 + k * 46, 176 + r * 34, 12, 12);
  }
  return tex(c);
}

/** Cooling unit grille. */
export function grille(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  g.fillStyle = '#c3c7cb';
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = '#7e848a';
  for (let y = 40; y < 472; y += 8) g.fillRect(20, y, 216, 3);
  const t = tex(c);
  return t;
}

/** Floor decal for a bay outline with its ID. */
export function bayDecal(id: string, available: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(128, 256);
  g.strokeStyle = available ? '#49c2e9' : '#c9d0d6';
  g.lineWidth = 4;
  g.setLineDash(available ? [12, 8] : [6, 6]);
  g.strokeRect(6, 6, 116, 244);
  g.fillStyle = available ? '#49c2e9' : '#c9d0d6';
  g.font = '600 32px sans-serif';
  g.textAlign = 'center';
  g.fillText(id, 64, 136);
  g.font = '17px sans-serif';
  g.fillText(available ? 'available' : 'vacated', 64, 166);
  return tex(c);
}

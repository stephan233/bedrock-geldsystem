// Gutscheine (Kristall 500 $, Geldkoffer 100.000 $): benutzen = einlösen,
// am Geldautomaten alle auf einmal einlösen.

import { GUTSCHEINE } from "./config.js";
import { buchen, stand, fmt, fehler, inventar } from "./konto.js";

export const istGutschein = (typeId) => GUTSCHEINE[typeId] !== undefined;

const text = (g, n) => `${n} ${n > 1 ? g.mehrzahl : g.name}`;

/** Gutschein in der Hand einlösen: einer, beim Schleichen der ganze Stapel. */
export function einloesenInHand(p) {
  const inv = inventar(p);
  const slot = p.selectedSlotIndex;
  const s = inv.getItem(slot);
  const g = s && GUTSCHEINE[s.typeId];
  if (!g) return;
  const n = p.isSneaking ? s.amount : 1;
  if (n === s.amount) inv.setItem(slot, undefined);
  else {
    s.amount -= n;
    inv.setItem(slot, s);
  }
  buchen(p, n * g.wert);
  p.sendMessage(`§b${text(g, n)} eingelöst: §a+${fmt(n * g.wert)}§b. Kontostand: ${fmt(stand(p))}`);
}

/** Zählt alle Gutscheine im Inventar: { anzahl, wert } */
export function gutscheineZaehlen(p) {
  const inv = inventar(p);
  let anzahl = 0;
  let wert = 0;
  for (let i = 0; i < (inv?.size ?? 0); i++) {
    const s = inv.getItem(i);
    const g = s && GUTSCHEINE[s.typeId];
    if (!g) continue;
    anzahl += s.amount;
    wert += s.amount * g.wert;
  }
  return { anzahl, wert };
}

/** Am Geldautomaten: alle Gutscheine im Inventar in Bargeld umtauschen. */
export function alleEinloesen(p) {
  const inv = inventar(p);
  const zaehler = {};
  let wert = 0;
  for (let i = 0; i < (inv?.size ?? 0); i++) {
    const s = inv.getItem(i);
    const g = s && GUTSCHEINE[s.typeId];
    if (!g) continue;
    zaehler[s.typeId] = (zaehler[s.typeId] ?? 0) + s.amount;
    wert += s.amount * g.wert;
    inv.setItem(i, undefined);
  }
  if (wert === 0) return fehler(p, "Du hast keine Kristalle oder Geldkoffer dabei.");
  buchen(p, wert);
  const teile = Object.entries(zaehler).map(([id, n]) => text(GUTSCHEINE[id], n));
  p.sendMessage(`§b${teile.join(" und ")} eingelöst: §a+${fmt(wert)}§b. Kontostand: ${fmt(stand(p))}`);
}

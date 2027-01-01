// Kleine Bilder, die vom Spieler wegfliegen (Geld_RP/particles). Je Art höchstens einmal pro Sekunde,
// damit viele Buchungen hintereinander (Abbauen, Truhen-Shops) nichts überladen. Braucht kein anderes Modul.

import { system } from "@minecraft/server";

export const KEULE = "geld:hungerkeule";
export const HERZ = "geld:herz";
export const SCHEIN_PLUS = "geld:schein_plus";
export const SCHEIN_MINUS = "geld:schein_minus";

const zuletzt = new Map(); // „Spieler-ID Art“ → Tick

/** Blickrichtung in der Ebene: 0 = Süden, 90 = Westen. */
export function blickrichtung(p) {
  const w = (p.getRotation().y * Math.PI) / 180;
  return { x: -Math.sin(w), z: Math.cos(w) };
}

export function fliege(p, art) {
  const key = `${p.id} ${art}`;
  if (system.currentTick - (zuletzt.get(key) ?? -99) < 20) return;
  if (zuletzt.size > 400) zuletzt.clear();
  zuletzt.set(key, system.currentTick);
  try {
    const { x, y, z } = p.location;
    const v = blickrichtung(p); // ein Stück vor dem Spieler, damit er es auch selbst sieht
    p.dimension.spawnParticle(art, { x: x + v.x * 0.9, y: y + 1.1, z: z + v.z * 0.9 });
  } catch {
    // nur Zierde, z. B. Gegend noch nicht geladen
  }
}

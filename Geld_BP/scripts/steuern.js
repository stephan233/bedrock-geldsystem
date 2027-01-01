// Steuern: Operator oder Präsident stellt 0–10.000 $ pro Minecraft-Tag ein. Bei jedem Tageswechsel zahlt jeder,
// der an diesem Tag online war, den Satz (oder was er noch hat) in die Staatskasse.

import { world, system } from "@minecraft/server";
import { STEUER_MAX } from "./config.js";
import { ladeJson, speichereJson, ladeZahl, speichereZahl, ref, abbuchenBis, onlineSpieler, fehler, fmt } from "./konto.js";

const K_STEUER = "geld:steuer";
export const K_KASSE = "geld:kasse";
const K_TAG = "geld:tag";
const K_GESEHEN = "geld:gesehen";

export const steuersatz = () => ladeZahl(K_STEUER, 0);
export const kasse = () => ladeZahl(K_KASSE, 0);
export const setzeKasse = (n) => speichereZahl(K_KASSE, Math.max(0, Math.floor(n)));

/** Neue Steuer festlegen und allen sagen. Rechte prüft der Aufrufer. */
export function setzeSteuer(p, betrag) {
  if (!(betrag >= 0 && betrag <= STEUER_MAX)) return fehler(p, `Steuer muss zwischen 0 und ${STEUER_MAX} $ liegen (0 = aus).`);
  speichereZahl(K_STEUER, betrag);
  const text = betrag === 0 ? "§eSteuern abgeschafft." : `§eNeue Steuer: ${fmt(betrag)} pro Minecraft-Tag an die Staatskasse.`;
  for (const s of world.getAllPlayers()) s.sendMessage(text);
}

function pruefen() {
  const alt = world.getDynamicProperty(K_GESEHEN);
  let gesehen = ladeJson(world, K_GESEHEN);
  for (const p of world.getAllPlayers()) gesehen[p.id] = ref(p);

  const tag = world.getDay();
  const letzter = world.getDynamicProperty(K_TAG);
  if (typeof letzter !== "number" || tag < letzter) {
    world.setDynamicProperty(K_TAG, tag);
  } else if (tag > letzter) {
    const satz = steuersatz();
    if (satz > 0) {
      let summe = 0;
      for (const r of Object.values(gesehen)) {
        const b = abbuchenBis(r, satz);
        summe += b;
        onlineSpieler(r.id)?.sendMessage(`§7Neuer Tag – Steuer: §c-${fmt(b)}§7 an die Staatskasse.`);
      }
      setzeKasse(kasse() + summe);
    }
    world.setDynamicProperty(K_TAG, tag);
    gesehen = {};
    for (const p of world.getAllPlayers()) gesehen[p.id] = ref(p);
  }

  const neu = JSON.stringify(gesehen);
  if (neu !== alt) speichereJson(world, K_GESEHEN, gesehen);
}

export function initSteuern() {
  system.runInterval(pruefen, 100); // alle 5 Sekunden
}

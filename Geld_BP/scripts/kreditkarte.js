// Kreditkarte des Bankdirektors: Geldautomat anklicken = drehen (automat.js), in der Luft benutzen = zur Bank teleportieren.
// Wo die Bank steht, legen Bankdirektor oder Operatoren in der Bank-Verwaltung fest.
//
// Speicher (Welt): bank:standort { x, y, z, dim }

import { system, world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { NAMEN } from "./namen.js";
import { fehler, ladeJson, speichereJson, TAG_SPERRE_TP, zeige } from "./konto.js";
import { istBankdirektor } from "./berufe.js";
import { istGefangen } from "./gefaengnis.js";

const K_STANDORT = `${NAMEN.speicher}:standort`;
const gedreht = new Map(); // Spieler-ID → Tick, damit ein Klick auf den Automaten nicht auch das Menü öffnet

export const merkeDrehung = (p) => gedreht.set(p.id, system.currentTick);

export function standortFestlegen(p) {
  const { x, y, z } = p.location;
  speichereJson(world, K_STANDORT, { x, y, z, dim: p.dimension.id });
  p.sendMessage(`§aStandort der Bank festgelegt: genau hier. Der Bankdirektor kommt mit der Kreditkarte hierher.`);
}

export async function karteBenutzen(p) {
  if (system.currentTick - (gedreht.get(p.id) ?? -100) < 10) return;
  if (!istBankdirektor(p)) return fehler(p, "Die Kreditkarte funktioniert nur beim Bankdirektor.");
  const f = new ActionFormData()
    .title("§6Kreditkarte")
    .body("Geldautomaten drehst du, indem du sie mit der Karte in der Hand anklickst.")
    .button("§2Zur Bank teleportieren")
    .button("Abbrechen");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection !== 0) return;
  const o = ladeJson(world, K_STANDORT, null);
  if (!o) return fehler(p, `Es ist noch kein Standort festgelegt. Stell dich in die Bank und wähle /${NAMEN.verwaltung} → Standort der Bank hier festlegen.`);
  if (!istBankdirektor(p)) return fehler(p, "Du bist nicht mehr Bankdirektor.");
  if (istGefangen(p)) return fehler(p, "Im Gefängnis geht das nicht.");
  if (p.hasTag(TAG_SPERRE_TP)) return fehler(p, "Ein Operator hat dir das Teleportieren gesperrt.");
  p.teleport({ x: o.x, y: o.y, z: o.z }, { dimension: world.getDimension(o.dim) });
  p.sendMessage("§aWillkommen in der Bank!");
}

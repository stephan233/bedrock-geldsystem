// Gefängnis: Operator legt mit /gefaengnis den Ort fest. Verurteilte werden dorthin teleportiert und
// zurückgeholt, sobald sie sich zu weit entfernen. Die Zeit läuft nur, während sie online sind.
//
// Speicher (Welt): geld:gefaengnis { x, y, z, dim }, geld:haft { <id>: { name, rest (Sekunden), zurueck } }

import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { GERICHT } from "./config.js";
import { laufendeStrafen, strafeBeenden } from "./strafen.js";
import { fehler, istOperator, ladeJson, speichereJson, onlineSpieler, zeige } from "./konto.js";

const K_ORT = "geld:gefaengnis";
const K_HAFT = "geld:haft";
const TAKT = 2; // Sekunden

let haft = {};
const speichern = () => speichereJson(world, K_HAFT, haft);
const ort = () => ladeJson(world, K_ORT, null);
export const gefaengnisBereit = () => ort() !== null;
export const istGefangen = (p) => haft[p.id] !== undefined;

const hier = (p) => ({ x: p.location.x, y: p.location.y, z: p.location.z, dim: p.dimension.id });
const bringe = (p, o) => p.teleport({ x: o.x, y: o.y, z: o.z }, { dimension: world.getDimension(o.dim) });

function zeit(s) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function einsperren(id, name, minuten) {
  haft[id] = { name, rest: (haft[id]?.rest ?? 0) + minuten * 60, zurueck: haft[id]?.zurueck };
  speichern();
  const p = onlineSpieler(id);
  if (p) bewachen(p, haft[id], ort());
}

function bewachen(p, h, o) {
  if (!o) return;
  const l = p.location;
  const r = GERICHT.gefaengnisRadius;
  const drin = p.dimension.id === o.dim && Math.abs(l.x - o.x) <= r && Math.abs(l.y - o.y) <= r && Math.abs(l.z - o.z) <= r;
  if (!h.zurueck) {
    h.zurueck = hier(p);
    speichern();
  }
  if (!drin) bringe(p, o);
}

function freilassen(id) {
  const h = haft[id];
  if (!h) return;
  const p = onlineSpieler(id);
  if (!p) {
    h.rest = 0; // kommt beim nächsten Einloggen frei
    return speichern();
  }
  delete haft[id];
  speichern();
  if (h.zurueck) bringe(p, h.zurueck);
  p.sendMessage("§aDu bist wieder frei.");
}

let lauf = 0;
function wache() {
  if (Object.keys(haft).length === 0) return;
  const o = ort();
  for (const p of world.getAllPlayers()) {
    const h = haft[p.id];
    if (!h) continue;
    try {
      h.rest -= TAKT;
      if (h.rest <= 0) {
        freilassen(p.id);
        continue;
      }
      bewachen(p, h, o);
      p.onScreenDisplay.setActionBar(`§cGefängnis: noch ${zeit(h.rest)}`);
    } catch (e) {
      console.warn(`[Geldsystem] Gefängnis ${p.name}: ${e}`);
    }
  }
  if (++lauf % 5 === 0) speichern();
}

/** /gefaengnis */
export async function gefaengnisMenue(p) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const o = ort();
  const ids = Object.keys(haft);
  const strafen = laufendeStrafen();
  const f = new ActionFormData()
    .title("§cGefängnis")
    .body(
      [
        o ? `Ort: ${Math.floor(o.x)}, ${Math.floor(o.y)}, ${Math.floor(o.z)} (${o.dim.replace("minecraft:", "")})` : "§eEs gibt noch kein Gefängnis. Stell dich in die Zelle und leg den Ort fest.",
        `§7Gefangene dürfen sich ${GERICHT.gefaengnisRadius} Blöcke in jede Richtung bewegen.`,
        ids.length ? "§fGefangene anklicken = freilassen." : "§7Niemand sitzt ein.",
        strafen.length ? "§fExil und Sperren anklicken = beenden." : "",
      ].join("\n")
    )
    .button("§6Gefängnis hier festlegen");
  for (const id of ids) f.button(`${haft[id].name}\n§8noch ${zeit(haft[id].rest)} – freilassen`);
  for (const s of strafen) f.button(`${s.name}\n§8${s.art === "exil" ? "Exil" : "Sperre"}, noch ${s.rest} – beenden`);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  if (r.selection === 0) {
    speichereJson(world, K_ORT, hier(p));
    return p.sendMessage("§aGefängnis festgelegt: genau hier.");
  }
  const s = strafen[r.selection - 1 - ids.length];
  if (s) {
    strafeBeenden(s.id, s.art);
    return p.sendMessage(`§a${s.name}: ${s.art === "exil" ? "Exil" : "Sperre"} beendet${onlineSpieler(s.id) ? "" : " (wirkt beim nächsten Einloggen)"}.`);
  }
  const id = ids[r.selection - 1];
  const name = haft[id]?.name;
  freilassen(id);
  if (name) p.sendMessage(`§a${name} ist frei.`);
}

export function initGefaengnis() {
  haft = ladeJson(world, K_HAFT);
  system.runInterval(wache, TAKT * 20);
}

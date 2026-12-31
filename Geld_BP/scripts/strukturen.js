// Strukturen: Koordinaten von Dörfern, Tempeln usw. kaufen. Man bekommt die nächste, die man noch nicht hat, auf Wunsch mit Karte.
// Die Karte zeigt in der Hand Richtung und Entfernung. Ein Pack kann Strukturen nicht selbst suchen, deshalb stehen die Orte in
// strukturen_daten.js (für jede Welt eigene, siehe README). Ist die Datei leer, gibt es den Menüpunkt nicht.
//
// Speicher (Spieler): geld:funde [{ t: Typ, x, z }] · Karte: geld:ziel (JSON wie ein Fund)

import { ItemStack, system, world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { KARTE_PREIS, STRUKTUREN } from "./config.js";
import { ORTE } from "./strukturen_daten.js";
import { abbuchen, fehler, fmt, geldGesperrt, gibStack, inventar, ladeJson, speichereJson, stand, zeige } from "./konto.js";

export const KARTE = "geld:schatzkarte";
const K_FUNDE = "geld:funde";
const DA = 40; // Blöcke bis „Du bist da“
const DIMENSIONEN = { overworld: "Oberwelt", nether: "Nether", the_end: "Ende" };

const typen = Object.keys(STRUKTUREN).filter((t) => (ORTE[t] ?? "").length > 0);
export const gibtStrukturen = () => typen.length > 0;

const gelesen = {};
/** ORTE[typ] ist kurz gespeichert: "x,z x,z …" */
const orte = (t) => (gelesen[t] ??= ORTE[t].split(" ").map((s) => {
  const [x, z] = s.split(",").map(Number);
  return { x, z };
}));

const dimVon = (p) => p.dimension.id.replace("minecraft:", "");
const funde = (p) => ladeJson(p, K_FUNDE, []);

/** Wo der Spieler in der Dimension der Struktur stünde. */
function standort(p, dim) {
  const jetzt = dimVon(p);
  const { x, z } = p.location;
  if (jetzt === dim) return { x, z };
  if (jetzt === "overworld" && dim === "nether") return { x: x / 8, z: z / 8 };
  if (jetzt === "nether" && dim === "overworld") return { x: x * 8, z: z * 8 };
  return { x: 0, z: 0 };
}
const weit = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function naechste(p, t) {
  const hier = standort(p, STRUKTUREN[t].dim);
  const hat = new Set(funde(p).filter((f) => f.t === t).map((f) => `${f.x},${f.z}`));
  let best;
  let d = Infinity;
  for (const o of orte(t)) {
    const n = weit(o, hier);
    if (n < d && !hat.has(`${o.x},${o.z}`)) [best, d] = [o, n];
  }
  return best && { ...best, d };
}

const rund = (d) => Math.max(100, Math.round(d / 100) * 100).toLocaleString("en-US").replace(/,/g, ".");
const ortText = (f) => `${f.x} / ${f.z} (${DIMENSIONEN[STRUKTUREN[f.t].dim]})`;

export async function strukturenMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const f = new ActionFormData().title("Strukturen").body(`Kontostand: §a${fmt(stand(p))}§r\nDu bekommst die Koordinaten der nächsten bekannten Struktur, die du noch nicht gekauft hast. Mit Karte kostet es ${fmt(KARTE_PREIS)} mehr.`);
  const hat = funde(p);
  f.button(`§3Meine Strukturen\n§8${hat.length} gekauft`);
  for (const t of typen) f.button(`${STRUKTUREN[t].name}\n§2${fmt(STRUKTUREN[t].preis)}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  if (r.selection === 0) return meine(p, zurueck);
  const t = typen[r.selection - 1];
  return t ? angebot(p, t, zurueck) : zurueck?.(p);
}

async function angebot(p, t, zurueck) {
  const s = STRUKTUREN[t];
  const o = naechste(p, t);
  if (!o) {
    fehler(p, `Du hast schon alle bekannten Orte für ${s.name}.`);
    return strukturenMenue(p, zurueck);
  }
  const f = new ActionFormData()
    .title(s.name)
    .body(`Die nächste ist etwa §e${rund(o.d)} Blöcke§r entfernt (${DIMENSIONEN[s.dim]}).\n§7Die Höhe ist nicht bekannt.`)
    .button(`§2Koordinaten kaufen\n§8${fmt(s.preis)}`)
    .button(`§2Koordinaten und Karte\n§8${fmt(s.preis + KARTE_PREIS)}`)
    .button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  if (r.selection === 2) return strukturenMenue(p, zurueck);
  const mitKarte = r.selection === 1;
  const preis = s.preis + (mitKarte ? KARTE_PREIS : 0);
  if (!abbuchen(p, preis)) return fehler(p, `Zu wenig Geld: Das kostet ${fmt(preis)}, du hast ${fmt(stand(p))}.`);
  const fund = { t, x: o.x, z: o.z };
  speichereJson(p, K_FUNDE, [...funde(p), fund]);
  if (mitKarte) gibStack(p, karte(fund));
  p.sendMessage(`§a${s.name}: §e${ortText(fund)}§a. Steht auch unter Strukturen → Meine Strukturen.`);
}

async function meine(p, zurueck) {
  const liste = funde(p);
  const f = new ActionFormData().title("Meine Strukturen").body(liste.length ? `Anklicken = Karte dazu kaufen (${fmt(KARTE_PREIS)})` : "Du hast noch keine gekauft.");
  for (const x of liste) f.button(`${STRUKTUREN[x.t]?.name ?? x.t}\n§8${STRUKTUREN[x.t] ? ortText(x) : ""}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  const x = liste[r.selection];
  if (!x || !STRUKTUREN[x.t]) return strukturenMenue(p, zurueck);
  const q = new ActionFormData().title(STRUKTUREN[x.t].name).body(ortText(x)).button(`§2Karte kaufen\n§8${fmt(KARTE_PREIS)}`).button("§7« Zurück");
  const rq = await zeige(q, p);
  if (!rq || rq.canceled) return undefined;
  if (rq.selection !== 0) return meine(p, zurueck);
  if (!abbuchen(p, KARTE_PREIS)) return fehler(p, `Zu wenig Geld: Die Karte kostet ${fmt(KARTE_PREIS)}, du hast ${fmt(stand(p))}.`);
  gibStack(p, karte(x));
  p.sendMessage("§aKarte bekommen. Nimm sie in die Hand, dann zeigt sie dir den Weg.");
}

// ---------- Karte ----------

function karte(fund) {
  const s = new ItemStack(KARTE, 1);
  s.setDynamicProperty("geld:ziel", JSON.stringify(fund));
  s.nameTag = `§rKarte: ${STRUKTUREN[fund.t].name}`;
  s.setLore([`§7${ortText(fund)}`]);
  return s;
}

const RICHTUNG = ["↑ geradeaus", "→ vorne rechts", "→ rechts", "→ hinten rechts", "↓ hinter dir", "← hinten links", "← links", "← vorne links"];

/** Text für die Anzeige über der Schnellleiste. */
export function wegweiser(p, stack) {
  let z;
  try {
    z = JSON.parse(String(stack.getDynamicProperty("geld:ziel")));
  } catch {
    return undefined;
  }
  const s = STRUKTUREN[z?.t];
  if (!s) return undefined;
  if (dimVon(p) !== s.dim) return `§e${s.name}§f: liegt in einer anderen Welt (${DIMENSIONEN[s.dim]})`;
  const d = weit(z, p.location);
  if (d <= DA) return `§a${s.name}: Du bist da! §7Such auch über und unter dir.`;
  // Blickrichtung: 0 = Süden (+z), 90 = Westen (-x)
  const ziel = (Math.atan2(-(z.x - p.location.x), z.z - p.location.z) * 180) / Math.PI;
  const winkel = (((ziel - p.getRotation().y) % 360) + 360) % 360;
  return `§e${s.name}§f: ${RICHTUNG[Math.round(winkel / 45) % 8]} §7· §f${Math.round(d)} Blöcke`;
}

export function initStrukturen() {
  system.runInterval(() => {
    for (const p of world.getAllPlayers()) {
      try {
        const s = inventar(p)?.getItem(p.selectedSlotIndex);
        const text = s?.typeId === KARTE ? wegweiser(p, s) : undefined;
        if (text) p.onScreenDisplay.setActionBar(text);
      } catch {
        // Spieler gerade beim Ein-/Ausloggen
      }
    }
  }, 8);
}

// Strafen auf Zeit aus einem Urteil: Sperre (kein Teleportieren, kein Geldsystem) und Exil (weit weg, dazu die Sperre).
// Die Zeit läuft nur, während der Spieler online ist. Im Gefängnis ruht das Exil. Operatoren beenden Strafen mit /gefaengnis.
//
// Speicher (Welt): geld:strafen { <id>: { name, neu, tags: [Tag], sperre: Sekunden, exil: { rest, ort: { x, y, z }, zurueck } } }
//   tags = Sperr-Tags, die diese Strafe gesetzt hat. Tags von Operatoren (/sperre) bleiben danach stehen.

import { system, world } from "@minecraft/server";
import { GERICHT } from "./config.js";
import { istGefangen } from "./gefaengnis.js";
import { ladeJson, onlineSpieler, speichereJson, TAG_SPERRE_GELD, TAG_SPERRE_TP } from "./konto.js";

const K_STRAFEN = "geld:strafen";
const TAKT = 2; // Sekunden
const OBEN = 300; // Höhe, in der der Spieler wartet, bis die Gegend geladen ist
const GEFAEHRLICH = /lava|magma|cactus|powder_snow|fire/;

let strafen = {};
const speichern = () => speichereJson(world, K_STRAFEN, strafen);
const zeit = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

function eintrag(id, name) {
  const s = (strafen[id] ??= { name, tags: [] });
  s.neu = true; // Tags beim nächsten Takt setzen, auch wenn der Spieler gerade offline ist
  return s;
}

export function sperren(id, name, minuten) {
  const s = eintrag(id, name);
  s.sperre = (s.sperre ?? 0) + minuten * 60;
  speichern();
}

export function verbannen(id, name, minuten) {
  const s = eintrag(id, name);
  s.exil = { ...s.exil, rest: (s.exil?.rest ?? 0) + minuten * 60 };
  speichern();
}

/** Ein Operator hat Tags selbst gesetzt oder entfernt: Die Strafe fasst sie nicht mehr an. */
export function tagsUebernommen(id, tags) {
  const s = strafen[id];
  if (!s) return;
  s.tags = s.tags.filter((t) => !tags.includes(t));
  s.neu = false;
  speichern();
}

/** Für das Menü der Operatoren: [{ id, name, art, rest }] */
export const laufendeStrafen = () =>
  Object.entries(strafen).flatMap(([id, s]) => [
    ...(s.exil ? [{ id, name: s.name, art: "exil", rest: zeit(s.exil.rest) }] : []),
    ...(s.sperre !== undefined ? [{ id, name: s.name, art: "sperre", rest: zeit(s.sperre) }] : []),
  ]);

/** Endet beim nächsten Takt, in dem der Spieler online ist. */
export function strafeBeenden(id, art) {
  const s = strafen[id];
  if (art === "exil" && s?.exil) s.exil.rest = 0;
  if (art === "sperre" && s?.sperre !== undefined) s.sperre = 0;
  speichern();
}

/** Sucht festen Boden in der Nähe. undefined = noch nichts geladen; Wasser nur, wenn es nichts anderes gibt. */
function landeplatz(d, ort) {
  let wasser;
  let ungeladen = false;
  for (const dx of [0, 16, -16, 32, -32])
    for (const dz of [0, 16, -16, 32, -32]) {
      try {
        const b = d.getTopmostBlock({ x: ort.x + dx, z: ort.z + dz });
        if (!b) ungeladen = true;
        else if (b.typeId.includes("water")) wasser ??= b;
        else if (!GEFAEHRLICH.test(b.typeId)) return b;
      } catch {
        ungeladen = true;
      }
    }
  return ungeladen ? undefined : wasser;
}

function imExil(p, e) {
  const welt = world.getDimension("minecraft:overworld");
  if (e.rest <= 0) return heimholen(p, e);
  if (!e.ort) {
    const { x, y, z } = p.location;
    e.zurueck = { x, y, z, dim: p.dimension.id };
    e.ort = { x: Math.floor(x) + GERICHT.exilAbstand, z: Math.floor(z) + GERICHT.exilAbstand };
    speichern();
  }
  if (e.ort.y === undefined) {
    const b = landeplatz(welt, e.ort);
    if (b) {
      e.ort = { x: b.location.x + 0.5, y: b.location.y + 1, z: b.location.z + 0.5 };
      speichern();
      p.teleport(e.ort, { dimension: welt });
      p.sendMessage(`§cDu bist im Exil, weit weg von zu Hause. Danach kommst du von selbst zurück.`);
    } else {
      p.addEffect("slow_falling", 200, { amplifier: 0 });
      p.addEffect("resistance", 200, { amplifier: 4 });
      p.teleport({ x: e.ort.x + 0.5, y: OBEN, z: e.ort.z + 0.5 }, { dimension: welt });
    }
    return undefined;
  }
  e.rest -= TAKT;
  if (e.rest <= 0) return heimholen(p, e);
  const l = p.location;
  const r = GERICHT.exilRadius;
  if (p.dimension.id !== welt.id || Math.abs(l.x - e.ort.x) > r || Math.abs(l.z - e.ort.z) > r) p.teleport(e.ort, { dimension: welt });
  return undefined;
}

function heimholen(p, e) {
  delete strafen[p.id].exil;
  speichern();
  if (e.zurueck) p.teleport({ x: e.zurueck.x, y: e.zurueck.y, z: e.zurueck.z }, { dimension: world.getDimension(e.zurueck.dim) });
  p.sendMessage("§aDein Exil ist vorbei.");
}

function takt(p, s) {
  if ((p.getComponent("minecraft:health")?.currentValue ?? 1) <= 0) return; // erst nach dem Wiedererscheinen
  if (s.neu) {
    for (const t of [TAG_SPERRE_TP, TAG_SPERRE_GELD]) {
      if (p.hasTag(t)) continue;
      p.addTag(t);
      s.tags.push(t);
    }
    s.neu = false;
    speichern();
  }
  const gefangen = istGefangen(p);
  if (s.exil && !gefangen) imExil(p, s.exil);
  if (s.sperre !== undefined) {
    s.sperre -= TAKT;
    if (s.sperre <= 0) delete s.sperre;
  }
  if (!s.exil && s.sperre === undefined) {
    for (const t of s.tags) p.removeTag(t);
    delete strafen[p.id];
    speichern();
    p.sendMessage("§aDeine Sperre ist vorbei.");
  } else if (!gefangen) {
    p.onScreenDisplay.setActionBar(s.exil ? `§cExil: noch ${zeit(s.exil.rest)}` : `§cSperre: noch ${zeit(s.sperre)}`);
  }
}

let lauf = 0;
function wache() {
  const ids = Object.keys(strafen);
  if (ids.length === 0) return;
  for (const id of ids) {
    const p = onlineSpieler(id);
    if (!p) continue;
    try {
      takt(p, strafen[id]);
    } catch (e) {
      console.warn(`[Geldsystem] Strafe ${p.name}: ${e}`);
    }
  }
  if (++lauf % 5 === 0) speichern();
}

export function initStrafen() {
  strafen = ladeJson(world, K_STRAFEN);
  system.runInterval(wache, TAKT * 20);
}

// Gefängnis: Operatoren legen mit /gefaengnis eine oder mehrere Zellen fest. Verurteilte werden dorthin teleportiert und
// zurückgeholt, sobald sie sich zu weit entfernen. Die Zeit läuft nach der echten Uhr, also auch offline.
// Gefangene tragen Handschellen im Brustplatz. Was sie dort anhatten, wird verwahrt und kommt bei der Entlassung zurück.
//
// Speicher (Welt): geld:gefaengnis [{ nr, name, x, y, z, dim }] (früher ein einzelner Ort)
//   geld:haft { <id>: { name, bis (Zeit in ms), zelle: nr, zurueck, sachen } } (früher rest in Sekunden statt bis)
//   geld:besuch { <id>: { ziel, name, bis, zurueck } } genehmigte und laufende Besuche
//   Struktur geld:haft_<id>: verwahrte Rüstung

import { world, system, EquipmentSlot, ItemLockMode, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { GERICHT } from "./config.js";
import { laufendeStrafen, strafeBeenden } from "./strafen.js";
import { mitLager } from "./gruppentruhe.js";
import { fehler, gibStack, istOperator, ladeJson, saubererText, speichereJson, onlineSpieler, TAG_SPERRE_TP, zeige } from "./konto.js";

const K_ORT = "geld:gefaengnis";
const K_HAFT = "geld:haft";
const K_BESUCH = "geld:besuch";
export const HANDSCHELLEN = "geld:handschellen";
export const TAG_MINUTEN = 20; // ein Minecraft-Tag in echter Zeit
const TAKT = 2; // Sekunden

let haft = {};
let besuche = {};
const speichern = () => speichereJson(world, K_HAFT, haft);
const speichereBesuche = () => speichereJson(world, K_BESUCH, besuche);
const lager = (id) => `geld:haft_${String(id).replace(/[^0-9a-zA-Z]/g, "_")}`;

function zellen() {
  const v = ladeJson(world, K_ORT, []);
  return Array.isArray(v) ? v : [{ nr: 1, name: "Zelle 1", ...v }];
}
export const gefaengnisBereit = () => zellen().length > 0;
export const istGefangen = (p) => haft[p.id] !== undefined;
export const gefangene = () => Object.entries(haft).filter(([, h]) => h.bis > Date.now()).map(([id, h]) => ({ id, name: h.name }));

const hier = (p) => ({ x: p.location.x, y: p.location.y, z: p.location.z, dim: p.dimension.id });
const bringe = (p, o) => p.teleport({ x: o.x, y: o.y, z: o.z }, { dimension: world.getDimension(o.dim) });

/** Echte Zeit als Text. */
export function dauer(minuten) {
  const m = Math.max(1, Math.ceil(minuten));
  if (m >= 2880) return `${Math.round(m / 1440)} Tage`;
  const h = Math.floor(m / 60);
  return h ? `${h} Std.${m % 60 ? ` ${m % 60} Min.` : ""}` : `${m} Min.`;
}
const restText = (bis) => dauer((bis - Date.now()) / 60000);

// ---------- Haft ----------

/** Zelle des Gefangenen. Gibt es sie nicht mehr, kommt er in die mit den wenigsten Gefangenen. */
function zelleVon(h) {
  const alle = zellen();
  const da = alle.find((z) => z.nr === h.zelle);
  if (da || alle.length === 0) return da;
  const belegt = (z) => Object.values(haft).filter((x) => x.zelle === z.nr).length;
  const z = alle.reduce((a, b) => (belegt(b) < belegt(a) ? b : a));
  h.zelle = z.nr;
  speichern();
  return z;
}

export function einsperren(id, name, minuten) {
  const h = haft[id];
  haft[id] = { ...h, name, bis: Math.max(Date.now(), h?.bis ?? 0) + minuten * 60000 };
  speichern();
  const p = onlineSpieler(id);
  if (p) bewachen(p, haft[id]);
}

function bewachen(p, h) {
  const o = zelleVon(h);
  if (!o) return;
  const l = p.location;
  const r = GERICHT.gefaengnisRadius;
  const drin = p.dimension.id === o.dim && Math.abs(l.x - o.x) <= r && Math.abs(l.y - o.y) <= r && Math.abs(l.z - o.z) <= r;
  if (!h.zurueck) {
    h.zurueck = hier(p);
    speichern();
  }
  if (!drin) return bringe(p, o); // Handschellen erst beim nächsten Takt: Die Zelle ist dann geladen
  fesseln(p, h);
}

function fesseln(p, h) {
  const k = p.getComponent("minecraft:equippable");
  const an = k?.getEquipment(EquipmentSlot.Chest);
  if (!k || an?.typeId === HANDSCHELLEN) return;
  if (an && an.lockMode === ItemLockMode.none) {
    if (h.sachen) gibStack(p, an);
    else {
      mitLager(p.dimension, p.location, undefined, lager(p.id), (c) => c.setItem(0, an));
      h.sachen = true;
      speichern();
    }
  } // Amtskleidung ist gesperrt und wird später von selbst neu ausgeteilt
  const s = new ItemStack(HANDSCHELLEN, 1);
  s.lockMode = ItemLockMode.slot;
  s.keepOnDeath = true;
  k.setEquipment(EquipmentSlot.Chest, s);
}

function entfesseln(p, h) {
  const k = p.getComponent("minecraft:equippable");
  const sache = h.sachen ? mitLager(p.dimension, p.location, lager(p.id), undefined, (c) => c.getItem(0)?.clone()) : undefined;
  if (k?.getEquipment(EquipmentSlot.Chest)?.typeId === HANDSCHELLEN) k.setEquipment(EquipmentSlot.Chest, undefined);
  if (!h.sachen) return;
  if (sache && k && !k.getEquipment(EquipmentSlot.Chest)) k.setEquipment(EquipmentSlot.Chest, sache);
  else if (sache) gibStack(p, sache);
  delete h.sachen;
  world.structureManager.delete(lager(p.id));
}

function freilassen(id) {
  const h = haft[id];
  if (!h) return;
  const p = onlineSpieler(id);
  if (!p) {
    h.bis = 0; // kommt beim nächsten Einloggen frei
    return speichern();
  }
  entfesseln(p, h); // klappt das nicht, bleibt der Eintrag und der nächste Takt versucht es wieder
  delete haft[id];
  speichern();
  if (h.zurueck) bringe(p, h.zurueck);
  p.sendMessage("§aDu bist wieder frei.");
}

// ---------- Besuch ----------

/** Ein Antrag wurde genehmigt (antraege.js). */
export function besuchErlauben(id, ziel) {
  besuche[id] = { ...besuche[id], ziel: ziel.id, name: ziel.name };
  speichereBesuche();
}
/** undefined, { laeuft, name } */
export const besuchVon = (p) => (besuche[p.id] ? { laeuft: besuche[p.id].bis !== undefined, name: besuche[p.id].name } : undefined);

export function besuchStarten(p) {
  const b = besuche[p.id];
  if (!b || b.bis !== undefined) return undefined;
  if (istGefangen(p)) return fehler(p, "Du sitzt selbst im Gefängnis.");
  if (p.hasTag(TAG_SPERRE_TP)) return fehler(p, "Das Teleportieren ist dir gerade gesperrt.");
  const h = haft[b.ziel];
  const o = h && h.bis > Date.now() ? zelleVon(h) : undefined;
  if (!o) {
    delete besuche[p.id];
    speichereBesuche();
    return fehler(p, `${b.name} ist nicht mehr im Gefängnis.`);
  }
  b.zurueck = hier(p);
  b.bis = Date.now() + GERICHT.besuchMinuten * 60000;
  speichereBesuche();
  bringe(p, o);
  return p.sendMessage(`§aDu besuchst ${b.name}. §fNach ${GERICHT.besuchMinuten} Minuten kommst du von selbst zurück, früher geht es unter Shop → Beantragen und Anklage → Beantragen.`);
}

export function besuchBeenden(p) {
  const b = besuche[p.id];
  if (b?.bis === undefined) return;
  delete besuche[p.id];
  speichereBesuche();
  if (!istGefangen(p)) bringe(p, b.zurueck);
  p.sendMessage("§7Dein Besuch im Gefängnis ist vorbei.");
}

// ---------- Wache ----------

function wache() {
  if (Object.keys(haft).length === 0 && Object.keys(besuche).length === 0) return;
  for (const p of world.getAllPlayers()) {
    const h = haft[p.id];
    const b = besuche[p.id];
    if (!h && b?.bis === undefined) continue;
    if ((p.getComponent("minecraft:health")?.currentValue ?? 1) <= 0) continue; // erst nach dem Wiedererscheinen
    try {
      if (b?.bis !== undefined) {
        if (h || b.bis <= Date.now()) besuchBeenden(p);
        else p.onScreenDisplay.setActionBar(`§7Besuch: noch ${restText(b.bis)}`);
      }
      if (!h) continue;
      if (h.bis <= Date.now()) {
        freilassen(p.id);
        continue;
      }
      p.onScreenDisplay.setActionBar(`§cGefängnis: noch ${restText(h.bis)}`);
      bewachen(p, h);
    } catch (e) {
      console.warn(`[Geldsystem] Gefängnis ${p.name}: ${e}`);
    }
  }
}

// ---------- Menü der Operatoren ----------

/** /gefaengnis */
export async function gefaengnisMenue(p) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const alle = zellen();
  const ids = Object.keys(haft);
  const strafen = laufendeStrafen();
  const f = new ActionFormData().title("§cGefängnis").body(
    [
      alle.length ? "" : "§eEs gibt noch keine Zelle. Stell dich hinein und leg sie fest.",
      `§7Gefangene dürfen sich ${GERICHT.gefaengnisRadius} Blöcke in jede Richtung bewegen. Neue kommen in die Zelle mit den wenigsten Gefangenen. Die Zeit läuft auch offline.`,
      ids.length ? "§fGefangene anklicken = freilassen oder verlegen." : "§7Niemand sitzt ein.",
      strafen.length ? "§fExil und Sperren anklicken = beenden." : "",
    ]
      .filter(Boolean)
      .join("\n")
  );
  const tun = [];
  const knopf = (text, t) => {
    f.button(text);
    tun.push(t);
  };
  knopf("§6Neue Zelle hier festlegen", () => neueZelle(p));
  for (const id of ids) knopf(`${haft[id].name}\n§8${haft[id].bis > Date.now() ? `noch ${restText(haft[id].bis)}` : "kommt beim nächsten Einloggen frei"}`, () => gefangenerMenue(p, id));
  for (const s of strafen)
    knopf(`${s.name}\n§8${s.art === "exil" ? "Exil" : "Sperre"}, noch ${s.rest} – beenden`, () => {
      strafeBeenden(s.id, s.art);
      p.sendMessage(`§a${s.name}: ${s.art === "exil" ? "Exil" : "Sperre"} beendet${onlineSpieler(s.id) ? "" : " (wirkt beim nächsten Einloggen)"}.`);
    });
  for (const z of alle) knopf(`§3${z.name}\n§8${Math.floor(z.x)}, ${Math.floor(z.y)}, ${Math.floor(z.z)} (${z.dim.replace("minecraft:", "")})`, () => zelleMenue(p, z.nr));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return tun[r.selection]?.();
}

async function neueZelle(p) {
  const ort = hier(p);
  const nr = Math.max(0, ...zellen().map((z) => z.nr)) + 1;
  const r = await zeige(new ModalFormData().title("Neue Zelle").textField("Gefangene stehen dann genau hier.\n\nName", `Zelle ${nr}`, { defaultValue: `Zelle ${nr}` }).submitButton("Festlegen"), p);
  if (!r || r.canceled || !istOperator(p)) return;
  const name = saubererText(r.formValues?.[0], 24) || `Zelle ${nr}`;
  speichereJson(world, K_ORT, [...zellen(), { nr, name, ...ort }]);
  p.sendMessage(`§a${name} ist festgelegt: genau hier.`);
}

async function zelleMenue(p, nr) {
  const z = zellen().find((x) => x.nr === nr);
  if (!z) return;
  const drin = Object.values(haft).filter((h) => h.zelle === nr).map((h) => h.name);
  const r = await zeige(
    new ActionFormData().title(z.name).body(drin.length ? `Hier sitzen: ${drin.join(", ")}` : "§7Diese Zelle ist leer.").button("Hierher verlegen\n§8Die Zelle ist dann, wo du gerade stehst").button("§cZelle löschen").button("§7« Zurück"),
    p
  );
  if (!r || r.canceled || !istOperator(p)) return;
  if (r.selection === 0) {
    speichereJson(world, K_ORT, zellen().map((x) => (x.nr === nr ? { ...x, ...hier(p) } : x)));
    return p.sendMessage(`§a${z.name} ist jetzt genau hier.`);
  }
  if (r.selection === 1) {
    const rest = zellen().filter((x) => x.nr !== nr);
    if (rest.length === 0 && Object.keys(haft).length > 0) return fehler(p, "Das ist die letzte Zelle, und es sitzt noch jemand ein.");
    speichereJson(world, K_ORT, rest);
    return p.sendMessage(`§7${z.name} gelöscht.`);
  }
  return gefaengnisMenue(p);
}

async function gefangenerMenue(p, id) {
  const h = haft[id];
  if (!h) return;
  const andere = zellen().filter((z) => z.nr !== h.zelle);
  const f = new ActionFormData()
    .title(h.name)
    .body(h.bis > Date.now() ? `Noch ${restText(h.bis)} (${Math.ceil((h.bis - Date.now()) / 60000 / TAG_MINUTEN)} Minecraft-Tage)` : "Kommt beim nächsten Einloggen frei.")
    .button("§2Freilassen");
  for (const z of andere) f.button(`Verlegen: ${z.name}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined || !istOperator(p) || haft[id] !== h) return;
  if (r.selection === 0) {
    freilassen(id);
    return p.sendMessage(`§a${h.name} ist frei${onlineSpieler(id) ? "" : " (wirkt beim nächsten Einloggen)"}.`);
  }
  const z = andere[r.selection - 1];
  if (!z) return gefaengnisMenue(p);
  h.zelle = z.nr;
  speichern();
  const da = onlineSpieler(id);
  if (da) bringe(da, z);
  p.sendMessage(`§a${h.name} sitzt jetzt in: ${z.name}.`);
}

export function initGefaengnis() {
  haft = ladeJson(world, K_HAFT);
  besuche = ladeJson(world, K_BESUCH);
  for (const h of Object.values(haft)) {
    if (h.rest === undefined) continue; // aus einer Fassung vor 2.3.0
    h.bis = Date.now() + h.rest * 1000;
    delete h.rest;
  }
  system.runInterval(wache, TAKT * 20);
}

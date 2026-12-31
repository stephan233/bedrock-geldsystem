// Gruppentruhe: eine „zweite“ Endertruhe, auf die mehrere Spieler zugreifen. Schleichen + Klick auf eine Endertruhe.
// Jeder kann eine eigene anlegen und bestimmt, wer daran darf. Das Fenster der Endertruhe selbst kann ein Pack
// nicht erweitern, deshalb läuft Hineinlegen und Herausnehmen über Menüs.
//
// Speicher: geld:gruppen (Welt) { nr, truhen: { <Besitzer-ID>: { name, nr, mit: [ID], ablage, n } } }
// Der Inhalt liegt als Struktur in der Welt (geld:gruppe_<nr>_a/_b): Ein unsichtbares Lager-Wesen mit 27 Plätzen wird
// kurz geladen, geändert, neu gespeichert und zur Probe gelesen. Erst wenn das stimmt, gilt die neue Fassung. So
// bleiben auch Verzauberungen und Shulkerkisten erhalten. Alles passiert im selben Tick, daher ohne Verdoppeln.

import { system, StructureSaveMode, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { istImClan } from "./clans.js";
import { bekannteSpieler, fehler, gibStack, inventar, itemName, ladeJson, onlineSpieler, speichereJson, zeige } from "./konto.js";

const K_GRUPPEN = "geld:gruppen";
const LAGER = "geld:lager";
export const PLAETZE = 27;

const laden = () => ladeJson(world, K_GRUPPEN, { nr: 0, truhen: {} });
const darf = (g, besitzer, p) => besitzer === p.id || g?.mit.includes(p.id) || (g?.clan !== undefined && istImClan(p.id, g.clan));
const meine = (p) => Object.entries(laden().truhen).filter(([id, g]) => darf(g, id, p));

// ---------- Lager ----------

const inhalt = (c) => Array.from({ length: PLAETZE }, (_, i) => c.getItem(i));
const kennung = (s) => (s ? `${s.typeId}*${s.amount}*${s.nameTag ?? ""}` : "");

/**
 * Öffnet die Ablage, lässt `tun(container)` sie ändern und speichert unter `neu`.
 * Ohne `neu` wird nur gelesen. Wirft, wenn etwas nicht stimmt – dann gilt die alte Ablage weiter.
 */
export function mitLager(dimension, location, ablage, neu, tun) {
  const ecke = { x: Math.floor(location.x), y: dimension.heightRange.max - 2, z: Math.floor(location.z) };
  const mitte = { x: ecke.x + 0.5, y: ecke.y, z: ecke.z + 0.5 };
  const wesen = () => dimension.getEntities({ type: LAGER, location: mitte, maxDistance: 2 });
  const aufraeumen = () => wesen().forEach((e) => e.remove());
  const lies = (id) => {
    world.structureManager.place(id, dimension, ecke, { includeBlocks: false, includeEntities: true });
    const c = wesen()[0]?.getComponent("minecraft:inventory")?.container;
    if (!c) throw new Error("Lager nicht lesbar");
    return c;
  };
  aufraeumen();
  try {
    let c;
    if (ablage) c = lies(ablage);
    else c = dimension.spawnEntity(LAGER, mitte).getComponent("minecraft:inventory").container;
    const ergebnis = tun(c);
    if (!neu) return ergebnis;
    const soll = inhalt(c).map(kennung).join("|");
    if (world.structureManager.get(neu)) world.structureManager.delete(neu);
    world.structureManager.createFromWorld(neu, dimension, ecke, ecke, { includeBlocks: false, includeEntities: true, saveMode: StructureSaveMode.World });
    aufraeumen();
    if (inhalt(lies(neu)).map(kennung).join("|") !== soll) throw new Error("Lager nicht richtig gespeichert");
    return ergebnis;
  } finally {
    aufraeumen();
  }
}

/** Ändert den Inhalt einer Gruppentruhe. Erst nach Erfolg läuft `danach` (Items beim Spieler geben oder nehmen). */
function aendern(p, besitzer, tun, danach) {
  const d = laden();
  const g = d.truhen[besitzer];
  if (!darf(g, besitzer, p)) return fehler(p, "Auf diese Gruppentruhe darfst du nicht mehr zugreifen.");
  const alt = g.ablage;
  const neu = `geld:gruppe_${g.nr}_${alt?.endsWith("_a") ? "b" : "a"}`;
  let ergebnis;
  try {
    ergebnis = mitLager(p.dimension, p.location, alt, neu, (c) => {
      const e = tun(c);
      g.n = inhalt(c).filter(Boolean).length;
      return e;
    });
  } catch (e) {
    console.warn(`[Geldsystem] Gruppentruhe ${g.nr}: ${e}`);
    fehler(p, "Das hat nicht geklappt. Es wurde nichts verändert.");
    return undefined;
  }
  g.ablage = neu;
  speichereJson(world, K_GRUPPEN, d);
  danach(ergebnis);
  if (alt) world.structureManager.delete(alt);
  return ergebnis;
}

function lesen(p, g) {
  if (!g.ablage) return [];
  return mitLager(p.dimension, p.location, g.ablage, undefined, (c) => inhalt(c).map((s, platz) => ({ s: s?.clone(), platz })).filter((x) => x.s));
}

// ---------- Menüs ----------

const zeile = (s) => ({ rawtext: [{ text: `${s.amount}× ` }, s.nameTag ? { text: s.nameTag } : itemName(s)] });

export async function gruppenMenue(p) {
  const liste = meine(p);
  const f = new ActionFormData()
    .title("§5Gruppentruhen")
    .body("Eine Gruppentruhe teilst du mit anderen. Du erreichst sie an jeder Endertruhe: schleichen und anklicken.\n§7Deine normale Endertruhe öffnest du wie immer ohne Schleichen.");
  for (const [id, g] of liste) f.button(`${id === p.id ? "§2Meine Gruppentruhe" : `§5Truhe von ${g.name}`}\n§8${g.n} von ${PLAETZE} Plätzen belegt`);
  const eigene = liste.some(([id]) => id === p.id);
  if (!eigene) f.button("§2Eigene Gruppentruhe anlegen");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  const wahl = liste[r.selection];
  if (wahl) return truheMenue(p, wahl[0]);
  const d = laden();
  if (!d.truhen[p.id]) {
    d.truhen[p.id] = { name: p.name, nr: ++d.nr, mit: [], n: 0 };
    speichereJson(world, K_GRUPPEN, d);
  }
  return mitgliederMenue(p);
}

export async function truheMenue(p, besitzer) {
  const g = laden().truhen[besitzer];
  if (!darf(g, besitzer, p)) return fehler(p, "Auf diese Gruppentruhe darfst du nicht mehr zugreifen.");
  let drin;
  try {
    drin = lesen(p, g);
  } catch (e) {
    console.warn(`[Geldsystem] Gruppentruhe ${g.nr}: ${e}`);
    return fehler(p, "Die Gruppentruhe lässt sich hier gerade nicht öffnen. Versuch es gleich nochmal.");
  }
  const namen = bekannteSpieler().filter((x) => g.mit.includes(x.id)).map((x) => x.name);
  /** @type {import("@minecraft/server").RawMessage[]} */
  const text = [{ text: `§7Zugriff: ${[g.name, ...namen].join(", ")}\n\n` }];
  if (drin.length === 0) text.push({ text: "§fDie Truhe ist leer." });
  for (const { s } of drin) text.push({ text: "§f" }, ...zeile(s).rawtext, { text: "\n" });
  const f = new ActionFormData().title(besitzer === p.id ? "§2Meine Gruppentruhe" : `§5Truhe von ${g.name}`).body({ rawtext: text });
  const knoepfe = [];
  const knopf = (t, tun) => {
    f.button(t);
    knoepfe.push(tun);
  };
  knopf("§2Hineinlegen", () => hineinlegen(p, besitzer));
  if (drin.length > 0) knopf("§6Herausnehmen", () => herausnehmen(p, besitzer, drin));
  if (besitzer === p.id) knopf("Wer darf zugreifen?", () => mitgliederMenue(p));
  if (besitzer === p.id && drin.length === 0) knopf("§cGruppentruhe auflösen", () => aufloesen(p));
  knopf("§7« Zurück", () => gruppenMenue(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function hineinlegen(p, besitzer) {
  const inv = inventar(p);
  const meins = [];
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s && s.lockMode === "none") meins.push({ s: s.clone(), platz: i });
  }
  if (meins.length === 0) return fehler(p, "Du hast nichts dabei, was du hineinlegen kannst.");
  const f = new ModalFormData().title("Hineinlegen");
  for (const { s } of meins) f.toggle(zeile(s), { defaultValue: false });
  f.submitButton("§2Hineinlegen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return;
  // Nur, was noch unverändert an seinem Platz liegt
  const wahl = meins.filter((x, i) => r.formValues[i] === true && kennung(inv.getItem(x.platz)) === kennung(x.s));
  if (wahl.length === 0) return truheMenue(p, besitzer);
  aendern(
    p,
    besitzer,
    (c) =>
      wahl.map((x) => {
        const s = inv.getItem(x.platz);
        return { platz: x.platz, menge: s.amount, rest: c.addItem(s.clone())?.amount ?? 0 };
      }),
    (gelegt) => {
      let voll = false;
      for (const { platz, menge, rest } of gelegt) {
        if (rest === menge) voll = true;
        else if (rest === 0) inv.setItem(platz, undefined);
        else {
          const s = inv.getItem(platz);
          s.amount = rest;
          inv.setItem(platz, s);
          voll = true;
        }
      }
      if (voll) p.sendMessage("§eDie Gruppentruhe ist voll. Der Rest bleibt bei dir.");
    }
  );
  return truheMenue(p, besitzer);
}

async function herausnehmen(p, besitzer, drin) {
  const f = new ModalFormData().title("Herausnehmen");
  for (const { s } of drin) f.toggle(zeile(s), { defaultValue: false });
  f.submitButton("§6Herausnehmen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return;
  const wahl = drin.filter((_, i) => r.formValues[i] === true);
  if (wahl.length === 0) return truheMenue(p, besitzer);
  if (inventar(p).emptySlotsCount < wahl.length) {
    fehler(p, `Du brauchst ${wahl.length} freie Plätze im Inventar.`);
    return truheMenue(p, besitzer);
  }
  aendern(
    p,
    besitzer,
    (c) => {
      const raus = [];
      for (const x of wahl) {
        const s = c.getItem(x.platz);
        if (kennung(s) !== kennung(x.s)) continue; // hat inzwischen jemand anderes genommen
        raus.push(s.clone());
        c.setItem(x.platz, undefined);
      }
      return raus;
    },
    (raus) => {
      for (const s of raus) gibStack(p, s);
      if (raus.length < wahl.length) p.sendMessage("§eEin Teil war schon weg.");
    }
  );
  return truheMenue(p, besitzer);
}

async function mitgliederMenue(p) {
  const g = laden().truhen[p.id];
  if (!g) return;
  const andere = bekannteSpieler().filter((x) => x.id !== p.id);
  if (andere.length === 0) {
    p.sendMessage("§aDeine Gruppentruhe ist angelegt. Es gibt noch keine anderen Spieler, die du eintragen kannst.");
    return truheMenue(p, p.id);
  }
  const f = new ModalFormData().title("Wer darf zugreifen?");
  for (const x of andere) f.toggle(x.name, { defaultValue: g.mit.includes(x.id) });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return;
  const d = laden();
  const jetzt = d.truhen[p.id];
  if (!jetzt) return;
  const vorher = jetzt.mit;
  jetzt.name = p.name;
  jetzt.mit = andere.filter((_, i) => r.formValues[i] === true).map((x) => x.id);
  speichereJson(world, K_GRUPPEN, d);
  for (const id of jetzt.mit) {
    if (!vorher.includes(id)) onlineSpieler(id)?.sendMessage(`§a${p.name} teilt eine Gruppentruhe mit dir: Endertruhe §eschleichen + anklicken§a.`);
  }
  return truheMenue(p, p.id);
}

function aufloesen(p) {
  const d = laden();
  const g = d.truhen[p.id];
  if (!g) return;
  if (g.n > 0) return fehler(p, "Nimm erst alles heraus.");
  delete d.truhen[p.id];
  speichereJson(world, K_GRUPPEN, d);
  if (g.ablage) world.structureManager.delete(g.ablage);
  p.sendMessage("§7Deine Gruppentruhe ist aufgelöst.");
}

// ---------- Clantruhe (clans.js): Schlüssel „clan:<Nr>“, Zugriff haben alle Mitglieder ----------

export function clantruheAnlegen(nr, name) {
  const d = laden();
  d.truhen[`clan:${nr}`] = { name: `Clan ${name}`, nr: ++d.nr, clan: nr, mit: [], n: 0 };
  speichereJson(world, K_GRUPPEN, d);
}

/** false, wenn noch etwas drin ist. */
export function clantruheAufloesen(nr) {
  const d = laden();
  const g = d.truhen[`clan:${nr}`];
  if (!g) return true;
  if (g.n > 0) return false;
  delete d.truhen[`clan:${nr}`];
  speichereJson(world, K_GRUPPEN, d);
  if (g.ablage) world.structureManager.delete(g.ablage);
  return true;
}

export function initGruppentruhe() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.block.typeId !== "minecraft:ender_chest") return;
    const p = ev.player;
    if (!p.isSneaking) {
      if (ev.isFirstEvent) system.run(() => p.isValid && p.onScreenDisplay.setActionBar("§7Gruppentruhe: schleichen + anklicken"));
      return;
    }
    ev.cancel = true;
    if (ev.isFirstEvent) system.run(() => gruppenMenue(p));
  });
}

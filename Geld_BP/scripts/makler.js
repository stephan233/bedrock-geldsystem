// Makler (kaufbarer Beruf): Spieler beauftragen ihn, ein Item oder einen Bereich zu verkaufen. Nimmt er den Auftrag an,
// steht das Angebot unter „Angebote der Makler“ für alle bereit. Beim Verkauf bekommt er MAKLER.anteil Prozent.
// Werbetafeln dazu: werbetafel.js. Kleidung (Hemd und Krawatte): ausstattung.js.
//
// Speicher (Welt): geld:auftragNr, geld:auftrag:<Nr> { von, makler, preis, text, status: anfrage|angebot|abholen, item?: { name, schluessel, anzahl, extra }, bereich?: Nr }
// Items liegen bis zum Verkauf als Struktur geld:makler_<Nr> in der Welt (mitLager in gruppentruhe.js), Verzauberungen bleiben.

import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { MAKLER } from "./config.js";
import { hinweis } from "./bank.js";
import { angebotBereich, bereich, eigeneBereiche, erloes, groesse, lage, sichereBereich } from "./bereiche.js";
import { gewerbeVon } from "./berufe.js";
import { mitLager } from "./gruppentruhe.js";
import { tafelnAbnehmen, tafelnMenue } from "./werbetafel.js";
import { abbuchen, bekannteSpieler, fehler, fmt, geldGesperrt, gibStack, inventar, istOperator, ladeJson, ladeZahl, onlineSpieler, ref, saubererText, speichereJson, speichereZahl, stand, zeige } from "./konto.js";

const K_NR = "geld:auftragNr";
const K_AUFTRAG = "geld:auftrag:";
const B = "§3[Makler]§f";
const MAX_PREIS = 1000000000;
export const istMakler = (p) => gewerbeVon(p) === "makler";

let alle; // Nr → Auftrag
function auftraege() {
  if (!alle) {
    alle = new Map();
    for (const k of world.getDynamicPropertyIds()) {
      const a = k.startsWith(K_AUFTRAG) ? ladeJson(world, k, null) : null;
      if (a) alle.set(Number(k.slice(K_AUFTRAG.length)), a);
    }
  }
  return alle;
}
function sichern(nr, a) {
  if (a) auftraege().set(nr, a);
  else auftraege().delete(nr);
  speichereJson(world, K_AUFTRAG + nr, a);
}
const suche = (test) => [...auftraege()].filter(([, a]) => test(a));
export const angeboteVon = (p) => suche((a) => a.status === "angebot" && a.makler.id === p.id);
const lager = (nr) => `geld:makler_${nr}`;

/** Bezeichnung als Text-Teile: Item-Namen übersetzt das Spiel. */
function teile(a) {
  if (!a.item) return [{ text: bereich(a.bereich)?.name ?? "Bereich (gelöscht)" }];
  return [{ text: `${a.item.anzahl}× ` }, a.item.name ? { text: a.item.name } : { translate: a.item.schluessel }];
}
/** Kurzer Text ohne Übersetzung, für Hinweise. */
const kurz = (a) => (a.item ? `${a.item.anzahl}× ${a.item.name || a.item.typ}` : `„${bereich(a.bereich)?.name ?? "Bereich"}“`);
export const angebotText = (nr) => {
  const a = auftraege().get(nr);
  return a?.status === "angebot" ? `${kurz(a)} – ${fmt(a.preis)}` : undefined;
};

/** @param {[any, () => any][]} eintraege */
async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}
const knopf = (a, zusatz) => ({ rawtext: [...teile(a), { text: `\n§2${fmt(a.preis)}§8${zusatz}` }] });

// ---------- Übersicht ----------

export async function maklerMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const wieder = () => maklerMenue(p, zurueck);
  const meine = suche((a) => a.von.id === p.id);
  const offen = suche((a) => a.makler.id === p.id && a.status === "anfrage").length;
  /** @type {[any, () => any][]} */
  const e = [];
  if (istMakler(p)) {
    e.push([`§3Mein Büro\n§8${offen} neue Aufträge`, () => buero(p, wieder)]);
    e.push(["§3Werbetafeln\n§8aufstellen und abnehmen", () => tafelnMenue(p, wieder)]);
  }
  e.push([`§2Angebote der Makler\n§8${suche((a) => a.status === "angebot").length} Stück`, () => angebote(p, wieder)]);
  e.push([`§9Makler beauftragen\n§8ab ${fmt(MAKLER.mindestpreis)}, er bekommt ${MAKLER.anteil} %`, () => beauftragen(p, wieder)]);
  if (meine.length > 0) e.push([`Meine Aufträge\n§8${meine.length} Stück`, () => meineAuftraege(p, wieder)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  return menue(p, "§3Makler", `Kontostand: §a${fmt(stand(p))}§r\n§7Ein Makler verkauft Items und Grundstücke für dich.`, e);
}

const STATUS = { anfrage: "wartet auf den Makler", angebot: "wird angeboten", abholen: "bitte abholen" };

function meineAuftraege(p, zurueck) {
  const wieder = () => meineAuftraege(p, zurueck);
  /** @type {[any, () => any][]} */
  const e = suche((a) => a.von.id === p.id).map(([nr, a]) => [knopf(a, ` · ${STATUS[a.status]}`), () => meiner(p, nr, wieder)]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "Meine Aufträge", "", e);
}

function meiner(p, nr, zurueck) {
  const a = auftraege().get(nr);
  if (a?.von.id !== p.id) return fehler(p, "Diesen Auftrag gibt es nicht mehr.");
  return menue(p, "Auftrag", { rawtext: [...teile(a), { text: `\nMakler: ${a.makler.name}\nPreis: ${fmt(a.preis)}\nStand: ${STATUS[a.status]}` }] }, [
    [a.item ? "§2Zurückholen" : "§cAuftrag beenden", () => zurueckholen(p, nr)],
    ["§7« Zurück", zurueck],
  ]);
}

function lies(p, nr) {
  try {
    return mitLager(p.dimension, p.location, lager(nr), undefined, (c) => c.getItem(0)?.clone());
  } catch (e) {
    console.warn(`[Geldsystem] Makler-Auftrag ${nr}: ${e}`);
    return undefined;
  }
}

/** Item aus dem Lager an den Spieler geben. false (mit Meldung), wenn es nicht geht. Dann bleibt alles, wie es war. */
function ausgeben(p, nr, vorher = () => true) {
  if (inventar(p).emptySlotsCount < 1) return fehler(p, "Mach erst einen Platz im Inventar frei."), false;
  const s = lies(p, nr);
  if (!s) return fehler(p, "Das hat nicht geklappt. Es wurde nichts verändert, versuch es gleich noch einmal."), false;
  if (!vorher()) return false;
  sichern(nr, undefined);
  world.structureManager.delete(lager(nr));
  gibStack(p, s);
  return true;
}

function zurueckholen(p, nr) {
  const a = auftraege().get(nr);
  if (a?.von.id !== p.id) return fehler(p, "Diesen Auftrag gibt es nicht mehr.");
  if (a.item) {
    if (!ausgeben(p, nr)) return undefined;
  } else {
    bereichFrei(a);
    sichern(nr, undefined);
  }
  p.sendMessage(`${B} Der Auftrag ist beendet.${a.item ? " Du hast dein Item zurück." : ""}`);
  if (a.status !== "abholen") hinweis(a.makler.id, `${p.name} hat den Auftrag ${kurz(a)} beendet.`, B);
  return undefined;
}

function bereichFrei(a) {
  const c = bereich(a.bereich);
  if (c?.verkauf?.makler) sichereBereich(a.bereich, { ...c, verkauf: undefined });
}

/** Makler lehnt ab oder gibt zurück: Items holt der Kunde ab. */
function zurueckAnKunden(nr, grund) {
  const a = auftraege().get(nr);
  if (!a || a.status === "abholen") return;
  if (a.item) sichern(nr, { ...a, status: "abholen" });
  else {
    bereichFrei(a);
    sichern(nr, undefined);
  }
  hinweis(a.von.id, `${grund}: ${kurz(a)}.${a.item ? " Hol es ab mit §e/makler§f → Meine Aufträge." : ""}`, B);
}

/** Der Bereich ist verkauft oder gelöscht, der Auftrag damit erledigt. */
export const auftragErledigt = (nr) => sichern(nr, undefined);

/** Wer den Beruf wechselt, gibt alle Aufträge zurück und nimmt seine Werbetafeln ab. */
export function maklerAufgeben(p) {
  for (const [nr] of suche((a) => a.makler.id === p.id)) zurueckAnKunden(nr, `${p.name} ist kein Makler mehr`);
  tafelnAbnehmen(p.id);
}

// ---------- Beauftragen ----------

function beauftragen(p, zurueck) {
  if (suche((a) => a.von.id === p.id).length >= MAKLER.maxAuftraege) return fehler(p, `Du hast schon ${MAKLER.maxAuftraege} Aufträge laufen.`);
  const makler = bekannteSpieler().filter((x) => x.id !== p.id && gewerbeVon(x) === "makler");
  if (makler.length === 0) return fehler(p, "Gerade gibt es keinen anderen Makler. Den Beruf kann man kaufen: Shop → Kaufen → Berufe.");
  /** @type {[any, () => any][]} */
  const e = makler.map((x) => [`${x.name}\n§8${onlineSpieler(x.id) ? "§2online" : "offline"}`, () => was(p, x, zurueck)]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "Welcher Makler?", `Du nennst den Preis (ab ${fmt(MAKLER.mindestpreis)}). Beim Verkauf bekommt der Makler ${MAKLER.anteil} %, du den Rest.`, e);
}

function was(p, makler, zurueck) {
  const s = inventar(p).getItem(p.selectedSlotIndex);
  /** @type {[any, () => any][]} */
  const e = [];
  if (s && s.lockMode === "none") e.push([{ rawtext: [{ text: `§2In deiner Hand:§r ${s.amount}× ` }, s.nameTag ? { text: s.nameTag } : { translate: s.localizationKey }] }, () => auftragItem(p, makler, s)]);
  for (const [nr, c] of eigeneBereiche(p)) if (!c.verkauf && !suche((a) => a.bereich === nr).length) e.push([`§6${c.name}\n§8dein Bereich`, () => auftragBereich(p, makler, nr)]);
  const leer = e.length === 0;
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "Was soll er verkaufen?", leer ? "Nimm das Item in die Hand, das du verkaufen willst, oder sichere mit /claim einen Bereich." : "Items gibst du dem Makler sofort mit. Du kannst sie jederzeit zurückholen.", e);
}

/** Fragt Preis und Beschreibung ab: { preis, text } oder undefined. */
async function preisFrage(p) {
  const f = new ModalFormData()
    .title("Auftrag an den Makler")
    .textField(`Preis in $ (mindestens ${fmt(MAKLER.mindestpreis)})`, "z. B. 5000")
    .textField("Beschreibung (freiwillig)", "z. B. wie neu!")
    .submitButton("Beauftragen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const preis = Number(String(r.formValues[0] ?? "").replace(/[.\s$]/g, "") || NaN);
  if (!Number.isInteger(preis) || preis < MAKLER.mindestpreis || preis > MAX_PREIS) return fehler(p, `Der Preis muss mindestens ${fmt(MAKLER.mindestpreis)} sein.`), undefined;
  return { preis, text: saubererText(r.formValues[1], 100) };
}

function neuerAuftrag(p, makler, daten, nr) {
  sichern(nr, { von: ref(p), makler: { id: makler.id, sb: makler.sb, name: makler.name }, status: "anfrage", ...daten });
  p.sendMessage(`${B} §aAuftrag an ${makler.name} geschickt. §fDein Stand: §e/makler`);
  hinweis(makler.id, `${p.name} hat einen Auftrag für dich. Ansehen: §e/makler§f → Mein Büro`, B);
}
function naechsteNr() {
  const nr = ladeZahl(K_NR, 0) + 1;
  speichereZahl(K_NR, nr);
  return nr;
}

async function auftragItem(p, makler, gesehen) {
  const w = await preisFrage(p);
  if (!w) return undefined;
  const inv = inventar(p);
  const slot = p.selectedSlotIndex;
  const s = inv.getItem(slot);
  if (!s || s.typeId !== gesehen.typeId || s.amount !== gesehen.amount || s.nameTag !== gesehen.nameTag) return fehler(p, "Du hast das Item nicht mehr in der Hand.");
  const nr = naechsteNr();
  try {
    mitLager(p.dimension, p.location, undefined, lager(nr), (c) => c.setItem(0, s));
  } catch (e) {
    console.warn(`[Geldsystem] Makler-Auftrag ${nr}: ${e}`);
    return fehler(p, "Das hat nicht geklappt. Du hast dein Item noch.");
  }
  inv.setItem(slot, undefined);
  const vz = s.getComponent("minecraft:enchantable")?.getEnchantments?.() ?? [];
  const extra = vz.map((x) => `${x.type.id.replace("minecraft:", "")} ${x.level}`).join(", ");
  const name = saubererText(s.nameTag, 40);
  return neuerAuftrag(p, makler, { ...w, item: { typ: s.typeId.replace(/^\w+:/, ""), name, schluessel: s.localizationKey, anzahl: s.amount, extra } }, nr);
}

async function auftragBereich(p, makler, nr) {
  const w = await preisFrage(p);
  if (!w) return undefined;
  const c = bereich(nr);
  if (!c || c.von.id !== p.id || c.verkauf || suche((a) => a.bereich === nr).length) return fehler(p, "Dieser Bereich lässt sich gerade nicht verkaufen.");
  return neuerAuftrag(p, makler, { ...w, bereich: nr }, naechsteNr());
}

// ---------- Büro des Maklers ----------

function buero(p, zurueck) {
  if (!istMakler(p)) return fehler(p, "Nur für Makler.");
  const wieder = () => buero(p, zurueck);
  const liste = suche((a) => a.makler.id === p.id && a.status !== "abholen").sort(([, a], [, b]) => (a.status === b.status ? 0 : a.status === "anfrage" ? -1 : 1));
  /** @type {[any, () => any][]} */
  const e = liste.map(([nr, a]) => [knopf(a, a.status === "anfrage" ? ` · §6neu, von ${a.von.name}` : ` · im Angebot, von ${a.von.name}`), () => bearbeiten(p, nr, wieder)]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "§3Mein Büro", liste.length ? `Bei jedem Verkauf bekommst du ${MAKLER.anteil} %.` : "Du hast noch keine Aufträge.", e);
}

function einzelheiten(a) {
  const c = a.item ? undefined : bereich(a.bereich);
  return { rawtext: [...teile(a), { text: `${a.item?.extra ? `\n§bVerzaubert: ${a.item.extra}§r` : ""}${c ? `\n${groesse(c)}\n${lage(c)}` : ""}\n\nVerkäufer: ${a.von.name}\nMakler: ${a.makler.name}\nPreis: §a${fmt(a.preis)}§r${a.text ? `\n\n„${a.text}“` : ""}` }] };
}

function bearbeiten(p, nr, zurueck) {
  const a = auftraege().get(nr);
  if (!a || a.makler.id !== p.id || a.status === "abholen") return fehler(p, "Diesen Auftrag gibt es nicht mehr.");
  /** @type {[any, () => any][]} */
  const e = [];
  if (a.status === "anfrage") e.push(["§2Annehmen und anbieten", () => annehmen(p, nr, zurueck)]);
  e.push([a.status === "anfrage" ? "§cAblehnen" : "§cAn den Kunden zurückgeben", () => {
    const jetzt = auftraege().get(nr);
    if (jetzt?.makler.id === p.id) zurueckAnKunden(nr, `${p.name} ${jetzt.status === "anfrage" ? "hat deinen Auftrag abgelehnt" : "gibt deinen Auftrag zurück"}`);
    return zurueck();
  }]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "Auftrag", einzelheiten(a), e);
}

function annehmen(p, nr, zurueck) {
  const a = auftraege().get(nr);
  if (!a || a.makler.id !== p.id || a.status !== "anfrage" || !istMakler(p)) return fehler(p, "Diesen Auftrag gibt es nicht mehr.");
  if (!a.item) {
    const c = bereich(a.bereich);
    if (!c || c.von.id !== a.von.id || c.verkauf) {
      zurueckAnKunden(nr, "Der Bereich lässt sich gerade nicht verkaufen");
      return fehler(p, "Der Bereich ist nicht mehr zu haben, der Auftrag ist erledigt.");
    }
    sichereBereich(a.bereich, { ...c, verkauf: { preis: a.preis, makler: a.makler, auftrag: nr } });
  }
  sichern(nr, { ...a, status: "angebot" });
  p.sendMessage(`${B} §a${kurz(a)} ist jetzt im Angebot. §fTipp: Stell eine Werbetafel auf oder schreib §e/werbung§f.`);
  hinweis(a.von.id, `${p.name} bietet ${kurz(a)} jetzt für ${fmt(a.preis)} an.`, B);
  return zurueck();
}

// ---------- Angebote ----------

function angebote(p, zurueck) {
  const wieder = () => angebote(p, zurueck);
  /** @type {[any, () => any][]} */
  const e = suche((a) => a.status === "angebot").map(([nr, a]) => [knopf(a, a.item ? "" : " · Grundstück"), () => angebot(p, nr, wieder)]);
  const leer = e.length === 0;
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "§2Angebote der Makler", leer ? "Gerade gibt es keine Angebote." : `Kontostand: §a${fmt(stand(p))}`, e);
}

/** Ein Angebot zeigen, auch von einer Werbetafel aus. */
export function angebot(p, nr, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const a = auftraege().get(nr);
  if (a?.status !== "angebot") return fehler(p, "Dieses Angebot gibt es nicht mehr.");
  if (!a.item) return angebotBereich(p, a.bereich, zurueck);
  /** @type {[any, () => any][]} */
  const e = [];
  if (a.von.id !== p.id) e.push([`§2Kaufen für ${fmt(a.preis)}`, () => kaufen(p, nr, a.preis)]);
  if (istOperator(p)) e.push(["§cAngebot entfernen (Operator)", () => zurueckAnKunden(nr, "Ein Operator hat dein Angebot entfernt")]);
  e.push([zurueck ? "§7« Zurück" : "Schließen", zurueck ?? (() => undefined)]);
  return menue(p, "Angebot", einzelheiten(a), e);
}

function kaufen(p, nr, gesehen) {
  const a = auftraege().get(nr);
  if (a?.status !== "angebot" || a.preis !== gesehen) return fehler(p, "Dieses Angebot gibt es nicht mehr.");
  const bezahlt = () => abbuchen(p, a.preis) || (fehler(p, `Zu wenig Geld: ${fmt(a.preis)}, du hast ${fmt(stand(p))}.`), false);
  if (!ausgeben(p, nr, bezahlt)) return undefined;
  const anteil = erloes(a.von, a.makler, a.preis);
  p.sendMessage(`${B} §aGekauft: ${kurz(a)} für ${fmt(a.preis)}. Kontostand: ${fmt(stand(p))}`);
  hinweis(a.von.id, `${p.name} hat ${kurz(a)} für ${fmt(a.preis)} gekauft: §a+${fmt(a.preis - anteil)}§f (Makler: ${fmt(anteil)})`, B);
  hinweis(a.makler.id, `${kurz(a)} ist verkauft, dein Anteil: §a+${fmt(anteil)}`, B);
  return undefined;
}

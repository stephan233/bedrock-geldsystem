// Bank: Konten mit Zinsen, Geldautomaten, Kredite, Fristverlängerung, Pfändung.
//
// Speicher (Welt-Eigenschaften, Vorsilbe „bank“ = NAMEN.speicher):
//   bank:bank            Kontostand der Bank
//   bank:kunde:<id>      { name, sb, konten: [{ nr, stand, abh: { tag, summe } }], tage }
//                      abh = heute schon abgehoben (Limit gilt pro Konto)
//   bank:kredite         { <id>: { name, sb, betrag, offen, start, frist, antrag } }
//   bank:pfand           { <id>: true }  Items werden beim nächsten Einloggen gepfändet
//   bank:hinweise        { <id>: [text] } Nachrichten für Spieler, die offline waren
//   bank:staatskredit    was die Bank der Staatskasse schuldet
//   bank:staatsregeln    { gesperrt, zins, frist, bis } bis = Minecraft-Tag, ab dem von selbst abgebucht wird
//   bank:meldungen       { n, liste: [{ n, t }] } für Admins und Bankbeauftragte

import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { BANK, SHOP, verkaufspreis } from "./config.js";
import { NAMEN } from "./namen.js";
import {
  stand, buchen, abbuchen, abbuchenBis, fmt, fehler, zeige, ref, onlineSpieler, istOperator,
  ladeJson, speichereJson, ladeZahl, speichereZahl, inventar, geldGesperrt, merkeSpieler, bekannteSpieler, saubererText,
} from "./konto.js";
import { kasse, setzeKasse } from "./steuern.js";
import { gutscheineZaehlen, alleEinloesen } from "./gutscheine.js";
import { offeneAntraege, antraegeVerwaltung } from "./antraege.js";
import { istBankdirektor, istBuergermeister } from "./berufe.js";
import { standortFestlegen } from "./kreditkarte.js";

export const TAG_BEAUFTRAGT = `${NAMEN.speicher}_beauftragt`;
const K_BANK = `${NAMEN.speicher}:bank`;
const K_INIT = `${NAMEN.speicher}:init`;
const K_KREDITE = `${NAMEN.speicher}:kredite`;
const K_PFAND = `${NAMEN.speicher}:pfand`;
const K_HINWEISE = `${NAMEN.speicher}:hinweise`;
const K_MELDUNGEN = `${NAMEN.speicher}:meldungen`;
const K_VERWEIGERT = `${NAMEN.speicher}:verweigert`; // { <id>: { name, grund, von } }
const K_KREDITZINS = `${NAMEN.speicher}:kreditzins`; // Prozent, einmalig beim Aufnehmen
const K_STAAT = `${NAMEN.speicher}:staatskredit`;
const K_STAATSREGELN = `${NAMEN.speicher}:staatsregeln`;
const K_TAG = `${NAMEN.speicher}:tag`;
const K_GESEHEN = `${NAMEN.speicher}:gesehen`;
const K_GELESEN = `${NAMEN.speicher}:gelesen`; // Spieler-Eigenschaft: letzte gelesene Meldung
const B = `§2${BANK.kurz}§r`;

const heute = () => world.getDay();
export const bankStand = () => ladeZahl(K_BANK, 0);
const setzeBank = (n) => speichereZahl(K_BANK, Math.max(0, Math.floor(n)));
/** /pay bank: Spieler zahlt Bargeld an die Bank. */
export function anBankZahlen(p, betrag) {
  if (!abbuchen(p, betrag)) return false;
  setzeBank(bankStand() + betrag);
  melde(`${p.name} hat ${fmt(betrag)} an die Bank gezahlt.`);
  return true;
}
export const istBankler = (p) => istOperator(p) || p.hasTag(TAG_BEAUFTRAGT) || istBankdirektor(p);

// ---------- Kunden ----------

function ladeKunde(id, name = "?") {
  const k = ladeJson(world, `${NAMEN.speicher}:kunde:${id}`, null) ?? { name, konten: [], tage: 0 };
  return k;
}
function speichereKunde(id, k) {
  speichereJson(world, `${NAMEN.speicher}:kunde:${id}`, k);
}
function kundeVon(p) {
  const k = ladeKunde(p.id, p.name);
  k.name = p.name;
  k.sb = p.scoreboardIdentity?.id ?? k.sb;
  return k;
}
const summeKonten = (k) => k.konten.reduce((s, x) => s + x.stand, 0);

/** Für Operatoren (zugriff.js): Konten ansehen und ändern. Geändert wird nur, wenn der Stand noch `alt` ist. */
export const bankkonten = (id) => ladeKunde(id).konten;
export function setzeBankkonto(id, nr, alt, neu) {
  const k = ladeKunde(id);
  const kt = k.konten.find((x) => x.nr === nr);
  if (kt?.stand !== alt) return false;
  kt.stand = neu;
  speichereKunde(id, k);
  return true;
}

function alleKundenIds() {
  return world
    .getDynamicPropertyIds()
    .filter((x) => x.startsWith(`${NAMEN.speicher}:kunde:`))
    .map((x) => x.slice(`${NAMEN.speicher}:kunde:`.length));
}

// ---------- Meldungen ----------

/** Meldung an Admins und Bank; `antrag`: auch an Bürgermeister. */
export function melde(text, antrag = false) {
  const m = ladeJson(world, K_MELDUNGEN, { n: 0, liste: [] });
  m.n += 1;
  m.liste.push({ n: m.n, t: `§7[Tag ${heute()}]§f ${text}` });
  m.liste = m.liste.slice(-30);
  speichereJson(world, K_MELDUNGEN, m);
  for (const p of world.getAllPlayers()) {
    if (!istBankler(p)) {
      if (antrag && istBuergermeister(p)) p.sendMessage(`${B} §e${text}`);
      continue;
    }
    p.sendMessage(`${B} §e${text}`);
    p.setDynamicProperty(K_GELESEN, m.n);
  }
}

/** Nachricht an einen Spieler; ist er offline, bekommt er sie beim nächsten Einloggen. */
export function hinweis(id, text, absender = B) {
  const p = onlineSpieler(id);
  if (p) return p.sendMessage(`${absender} ${text}`);
  const h = ladeJson(world, K_HINWEISE);
  (h[id] ??= []).push(absender === B ? text : { absender, text });
  speichereJson(world, K_HINWEISE, h);
}

const kredite = () => ladeJson(world, K_KREDITE);
const speichereKredite = (k) => speichereJson(world, K_KREDITE, k);

// ---------- Einloggen ----------

export function bankLogin(p) {
  const h = ladeJson(world, K_HINWEISE);
  if (h[p.id]) {
    for (const t of h[p.id]) p.sendMessage(typeof t === "string" ? `${B} ${t}` : `${t.absender} ${t.text}`);
    delete h[p.id];
    speichereJson(world, K_HINWEISE, h);
  }
  const pf = ladeJson(world, K_PFAND);
  if (pf[p.id]) {
    delete pf[p.id];
    speichereJson(world, K_PFAND, pf);
    const wert = pfaendeItems(p);
    setzeBank(bankStand() + wert);
    p.sendMessage(`${B} §cGepfändet: Items aus deinem Inventar im Wert von ${fmt(wert)}.`);
    melde(`Pfändung bei ${p.name}: Items im Wert von ${fmt(wert)} an die Bank.`);
  }
  if (istBankler(p)) {
    system.runTimeout(() => adminInfo(p), 60);
  }
}

function adminInfo(p) {
  if (!p.isValid) return;
  const m = ladeJson(world, K_MELDUNGEN, { n: 0, liste: [] });
  const gelesen = Number(p.getDynamicProperty(K_GELESEN) ?? 0);
  const neu = m.liste.filter((x) => x.n > gelesen);
  const kr = Object.values(kredite());
  const antraege = kr.filter((x) => x.antrag).length;
  const zeilen = [
    `${B} §6--- ${BANK.name}: Lage ---`,
    `§fBank: §a${fmt(bankStand())}§f · Kredite: §e${kr.length}§f (offen ${fmt(kr.reduce((s, x) => s + x.offen, 0))})`,
    antraege > 0 ? `§eOffene Anträge auf mehr Zeit: ${antraege} – bearbeiten mit §6/antraege` : "§7Keine offenen Anträge auf mehr Zeit.",
  ];
  const offen = offeneAntraege();
  if (offen.length > 0) {
    zeilen.push(`§eOffene Anträge (Beantragen): ${offen.length} – §6/antraege`);
    for (const a of offen.slice(0, 5)) zeilen.push(`§7- #${a.nr} ${a.name}: ${a.art === "automat" ? "Geldautomat" : a.text}`);
  }
  if (neu.length > 0) zeilen.push("§6Neu seit deinem letzten Besuch:", ...neu.map((x) => x.t));
  p.sendMessage(zeilen.join("\n"));
  p.setDynamicProperty(K_GELESEN, m.n);
}

// ---------- Tageswechsel: Zinsen und Fristen ----------

function tagesPruefung() {
  let gesehen = ladeJson(world, K_GESEHEN);
  const alt = JSON.stringify(gesehen);
  for (const p of world.getAllPlayers()) gesehen[p.id] = 1;

  const tag = heute();
  const letzter = world.getDynamicProperty(K_TAG);
  if (typeof letzter !== "number" || tag < letzter) {
    world.setDynamicProperty(K_TAG, tag);
  } else if (tag > letzter) {
    world.setDynamicProperty(K_TAG, tag);
    for (const id of Object.keys(gesehen)) zinsTag(id);
    for (const [id, kr] of Object.entries(kredite())) if (tag > kr.frist) pfaende(id);
    staatAbbuchen();
    gesehen = {};
    for (const p of world.getAllPlayers()) gesehen[p.id] = 1;
  }
  if (JSON.stringify(gesehen) !== alt) speichereJson(world, K_GESEHEN, gesehen);
}

function zinsTag(id) {
  const k = ladeJson(world, `${NAMEN.speicher}:kunde:${id}`, null);
  if (!k || k.konten.length === 0) return;
  k.tage = (k.tage ?? 0) + 1;
  if (k.tage % BANK.zinsAlleTage === 0) {
    let summe = 0;
    for (const kt of k.konten) {
      const z = Math.min(Math.floor(kt.stand / 100) * BANK.zinsProHundert, bankStand() - summe);
      if (z > 0) {
        kt.stand += z;
        summe += z;
      }
    }
    if (summe > 0) {
      setzeBank(bankStand() - summe);
      hinweis(id, `§aZinsen: +${fmt(summe)} auf deine Konten.`);
    }
    if (bankStand() <= 0) melde("Die Bank hat kein Geld mehr für Zinsen!");
  }
  speichereKunde(id, k);
}

/** Frist verpasst: Bargeld, alle Konten und wertvolle Items gehen an die Bank. */
function pfaende(id) {
  const alle = kredite();
  const kr = alle[id];
  if (!kr) return;
  const k = ladeKunde(id, kr.name);
  let summe = summeKonten(k);
  for (const kt of k.konten) kt.stand = 0;
  speichereKunde(id, k);
  summe += abbuchenBis({ id, sb: kr.sb ?? k.sb }, 2000000000);
  const p = onlineSpieler(id);
  let items = 0;
  if (p) items = pfaendeItems(p);
  else {
    const pf = ladeJson(world, K_PFAND);
    pf[id] = true;
    speichereJson(world, K_PFAND, pf);
  }
  setzeBank(bankStand() + summe + items);
  delete alle[id];
  speichereKredite(alle);
  hinweis(
    id,
    `§cDu hast deinen Kredit (${fmt(kr.offen)} offen) nicht rechtzeitig zurückgezahlt. ` +
      `Dein Bargeld, deine Konten und deine wertvollen Items wurden gepfändet.`
  );
  melde(`Pfändung bei ${kr.name}: ${fmt(summe + items)} an die Bank (Kredit ${fmt(kr.offen)} offen)${p ? "" : ", Items beim nächsten Einloggen"}.`);
}

let preisliste;
function shopWert(typeId) {
  if (!preisliste) {
    preisliste = new Map();
    for (const kat of SHOP)
      for (const it of kat.items) preisliste.set(it.id, { preis: it.preis, vp: verkaufspreis(it) });
  }
  return preisliste.get(typeId);
}

/** Zieht bis zu `betrag` ein: erst Bargeld, dann Konten. Gibt zurück, wie viel es war. */
export function geldEinziehen(r, betrag) {
  let summe = abbuchenBis(r, betrag);
  const k = ladeKunde(r.id, r.name);
  for (const kt of k.konten) {
    const b = Math.min(kt.stand, betrag - summe);
    kt.stand -= b;
    summe += b;
  }
  if (k.konten.length > 0) speichereKunde(r.id, k);
  return summe;
}

export function pfaendeItems(p) {
  const inv = inventar(p);
  let wert = 0;
  for (let i = 0; i < (inv?.size ?? 0); i++) {
    const s = inv.getItem(i);
    if (!s || s.lockMode !== "none") continue;
    const w = shopWert(s.typeId);
    if (!w || w.preis <= BANK.pfandAb) continue;
    wert += w.vp * s.amount;
    inv.setItem(i, undefined);
  }
  return wert;
}

export function initBank() {
  if (world.getDynamicProperty(K_INIT) !== true) {
    world.setDynamicProperty(K_INIT, true);
    setzeBank(BANK.startkapital);
  }
  for (const id of alleKundenIds()) {
    const k = ladeKunde(id);
    merkeSpieler({ id, name: k.name, sb: k.sb });
  }
  system.runInterval(tagesPruefung, 100);
}

// ---------- Menüs für Spieler ----------

const zahl = (v) => {
  const n = Number(String(v ?? "").replace(/[.\s$]/g, ""));
  return Number.isInteger(n) ? n : NaN;
};

/** Hauptmenü. amAutomat = { geldscheine() } am Geldautomaten (nur dort kann man abheben), sonst false. */
export async function bankMenue(p, amAutomat) {
  if (geldGesperrt(p)) return;
  const k = kundeVon(p);
  speichereKunde(p.id, k);
  const kr = kredite()[p.id];
  const nein = ladeJson(world, K_VERWEIGERT)[p.id];
  const zeilen = [`Bargeld: §a${fmt(stand(p))}`];
  if (k.konten.length === 0) zeilen.push("§7Du hast noch kein Konto.");
  for (const kt of k.konten) zeilen.push(`§fKonto ${kt.nr}: §a${fmt(kt.stand)}`);
  if (kr) zeilen.push(`§cKredit: ${fmt(kr.offen)} offen, noch ${kr.frist - heute()} Tage`);
  if (nein) zeilen.push(`§cDie Bank verweigert dir die Nutzung: „${nein.grund}“${kr ? " Deinen Kredit kannst du weiter zurückzahlen." : ""}`);
  else if (!amAutomat) zeilen.push("§7Abheben geht nur an einem Geldautomaten.");

  const knoepfe = [];
  const f = new ActionFormData().title(`§2${BANK.name}`).body(zeilen.join("\n"));
  const knopf = (text, aktion) => {
    f.button(text);
    knoepfe.push(aktion);
  };
  if (!nein) knopf("Einzahlen", () => einzahlen(p, amAutomat));
  if (amAutomat && !nein) knopf("Abheben", () => abheben(p, amAutomat));
  if (amAutomat && !nein) {
    const g = gutscheineZaehlen(p);
    if (g.anzahl > 0) knopf(`Geld-Items einlösen\n§8${g.anzahl} Stück = ${fmt(g.wert)}`, () => alleEinloesen(p));
  }
  if (!nein) knopf(`Konto eröffnen §8(${fmt(BANK.kontoGebuehr)})`, () => kontoEroeffnen(p, amAutomat));
  if (!nein && k.konten.length > 0) knopf("Konto löschen", () => kontoLoeschen(p, amAutomat));
  if (!nein || kr) knopf(kr ? "Mein Kredit" : "Kredit aufnehmen", () => kreditMenue(p, amAutomat));
  if (istBankler(p)) knopf("§6Bank-Verwaltung", () => verwaltung(p));
  if (knoepfe.length === 0) f.button("Schließen");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function kontoWahl(p, titel, amAutomat) {
  const k = kundeVon(p);
  if (k.konten.length === 0) {
    fehler(p, "Du hast noch kein Konto. Eröffne zuerst eins.");
    return undefined;
  }
  if (k.konten.length === 1) return k.konten[0].nr;
  const f = new ActionFormData().title(`§2${BANK.kurz}: ${titel}`).body("Kontenübersicht – welches Konto?");
  for (const kt of k.konten) f.button(`Konto ${kt.nr}\n§a${fmt(kt.stand)}`);
  f.button("Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return undefined;
  if (r.selection === k.konten.length) {
    bankMenue(p, amAutomat);
    return undefined;
  }
  return k.konten[r.selection].nr;
}

async function betragAbfragen(p, titel, text) {
  const f = new ModalFormData().title(`§2${BANK.kurz}: ${titel}`).textField(text, "Betrag in $");
  const r = await zeige(f, p);
  if (!r || r.canceled) return undefined;
  const b = zahl(r.formValues?.[0]);
  if (!(b > 0)) {
    fehler(p, "Bitte einen ganzen Betrag über 0 eingeben.");
    return undefined;
  }
  return b;
}

async function einzahlen(p, amAutomat) {
  const nr = await kontoWahl(p, "Einzahlen", amAutomat);
  if (nr === undefined) return;
  let kt = kundeVon(p).konten.find((x) => x.nr === nr);
  const b = await betragAbfragen(p, "Einzahlen", `Konto ${nr}: §a${fmt(kt.stand)}\n§fBargeld: §a${fmt(stand(p))}\n§fWie viel einzahlen?`);
  if (b === undefined) return;
  const k = kundeVon(p);
  kt = k.konten.find((x) => x.nr === nr);
  if (!kt) return;
  if (!abbuchen(p, b)) return fehler(p, `So viel Bargeld hast du nicht (${fmt(stand(p))}).`);
  kt.stand += b;
  speichereKunde(p.id, k);
  p.sendMessage(`${B} §a${fmt(b)} auf Konto ${nr} eingezahlt. §fKonto: ${fmt(kt.stand)} · Bargeld: ${fmt(stand(p))}`);
}

/** Was von diesem Konto heute noch abgehoben werden darf. */
function restHeute(kt) {
  return BANK.maxAbhebenProTag - (kt.abh?.tag === heute() ? kt.abh.summe : 0);
}

async function abheben(p, amAutomat) {
  const nr = await kontoWahl(p, "Abheben", amAutomat);
  if (nr === undefined) return;
  let k = kundeVon(p);
  let kt = k.konten.find((x) => x.nr === nr);
  const b = await betragAbfragen(
    p,
    "Abheben",
    `Konto ${nr}: §a${fmt(kt.stand)}\n§fVon diesem Konto heute noch abhebbar: §e${fmt(restHeute(kt))}\n§fWie viel abheben?`
  );
  if (b === undefined) return;
  k = kundeVon(p);
  kt = k.konten.find((x) => x.nr === nr);
  if (!kt) return;
  if (b > kt.stand) return fehler(p, `Auf Konto ${nr} sind nur ${fmt(kt.stand)}.`);
  if (b > restHeute(kt)) return fehler(p, `Von Konto ${nr} kannst du heute nur noch ${fmt(restHeute(kt))} abheben (höchstens ${fmt(BANK.maxAbhebenProTag)} pro Konto und Minecraft-Tag).`);
  kt.stand -= b;
  kt.abh = { tag: heute(), summe: (kt.abh?.tag === heute() ? kt.abh.summe : 0) + b };
  speichereKunde(p.id, k);
  buchen(p, b);
  p.sendMessage(`${B} §a${fmt(b)} abgehoben. §fKonto ${nr}: ${fmt(kt.stand)} · Bargeld: ${fmt(stand(p))}`);
  amAutomat.geldscheine();
}

async function kontoLoeschen(p, amAutomat) {
  const nr = await kontoWahl(p, "Konto löschen", amAutomat);
  if (nr === undefined) return;
  const leer = (k) => k.konten.find((x) => x.nr === nr)?.stand === 0;
  if (!leer(kundeVon(p))) return fehler(p, `Auf Konto ${nr} ist noch Geld. Heb es zuerst am Geldautomaten ab.`);
  const f = new ActionFormData()
    .title(`§2${BANK.kurz}: Konto löschen`)
    .body(`Konto ${nr} ist leer. Wirklich löschen?\n§7Die Gebühr von ${fmt(BANK.kontoGebuehr)} gibt es nicht zurück.`)
    .button("§cLöschen")
    .button("Abbrechen");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection !== 0) return bankMenue(p, amAutomat);
  const k = kundeVon(p);
  if (!leer(k)) return fehler(p, `Auf Konto ${nr} ist inzwischen wieder Geld.`);
  k.konten = k.konten.filter((x) => x.nr !== nr);
  speichereKunde(p.id, k);
  p.sendMessage(`${B} §aKonto ${nr} gelöscht.`);
  return bankMenue(p, amAutomat);
}

function kontoEroeffnen(p, amAutomat) {
  const k = kundeVon(p);
  if (k.konten.length >= BANK.maxKonten) return fehler(p, `Du hast schon ${BANK.maxKonten} Konten – mehr geht nicht.`);
  if (!abbuchen(p, BANK.kontoGebuehr)) return fehler(p, `Ein Konto kostet ${fmt(BANK.kontoGebuehr)}, du hast ${fmt(stand(p))}.`);
  setzeBank(bankStand() + BANK.kontoGebuehr);
  const nr = Math.max(0, ...k.konten.map((x) => x.nr)) + 1;
  k.konten.push({ nr, stand: 0 });
  speichereKunde(p.id, k);
  p.sendMessage(`${B} §aKonto ${nr} eröffnet§f (${fmt(BANK.kontoGebuehr)} an die Bank). Du hast jetzt ${k.konten.length} von ${BANK.maxKonten} Konten.`);
  bankMenue(p, amAutomat);
}

// ---------- Kredite ----------

async function kreditMenue(p, amAutomat) {
  const kr = kredite()[p.id];
  if (!kr) {
    const max = Math.min(BANK.maxKredit, bankStand());
    if (max <= 0) return fehler(p, "Die Bank kann gerade keine Kredite vergeben.");
    const zins = ladeZahl(K_KREDITZINS, 0);
    const b = await betragAbfragen(
      p,
      "Kredit",
      `Du kannst bis zu §e${fmt(max)}§f leihen.\nZurückzahlen innerhalb von §e${fmt(BANK.kreditFrist).replace(" $", "")} Minecraft-Tagen§f.\nZinsen: §e${zins} %§f, einmalig${zins ? ` (für 1.000 $ zahlst du ${fmt(1000 + 10 * zins)} zurück)` : ""}.\n` +
        "§cZahlst du nicht rechtzeitig, pfändet die Bank dein Bargeld, deine Konten und deine wertvollen Items!\n§fWie viel leihen?"
    );
    if (b === undefined) return;
    const alle = kredite();
    if (alle[p.id]) return fehler(p, "Du hast schon einen Kredit.");
    if (ladeZahl(K_KREDITZINS, 0) !== zins) return fehler(p, "Die Kreditzinsen wurden gerade geändert. Bitte noch einmal ansehen.");
    if (b > Math.min(BANK.maxKredit, bankStand())) return fehler(p, `Höchstens ${fmt(Math.min(BANK.maxKredit, bankStand()))}.`);
    const r = ref(p);
    alle[p.id] = { name: p.name, sb: r.sb, betrag: b, zins, offen: b + Math.ceil((b * zins) / 100), start: heute(), frist: heute() + BANK.kreditFrist, antrag: null };
    speichereKredite(alle);
    setzeBank(bankStand() - b);
    buchen(p, b);
    p.sendMessage(`${B} §aKredit über ${fmt(b)} ausgezahlt.§f Rückzahlung: ${fmt(alle[p.id].offen)} bis Minecraft-Tag ${alle[p.id].frist}.`);
    melde(`${p.name} hat einen Kredit über ${fmt(b)} aufgenommen (${zins} % Zinsen).`);
    return;
  }
  const f = new ActionFormData()
    .title(`§2${BANK.kurz}: Mein Kredit`)
    .body(
      [
        `Geliehen: §e${fmt(kr.betrag)}${kr.zins ? `§7 + ${kr.zins} % Zinsen` : ""}`,
        `§fNoch offen: §c${fmt(kr.offen)}`,
        `§fFrist: Minecraft-Tag ${kr.frist} (noch §e${kr.frist - heute()}§f Tage)`,
        kr.antrag ? `§7Dein Antrag auf ${kr.antrag.tage} Tage mehr wird geprüft.` : "",
      ].join("\n")
    )
    .button("Zurückzahlen")
    .button(kr.antrag ? "§8Mehr Zeit (Antrag läuft)" : "Mehr Zeit beantragen")
    .button("Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === 0) return zurueckzahlen(p);
  if (r.selection === 1 && !kr.antrag) return mehrZeit(p);
  if (r.selection === 2) return bankMenue(p, amAutomat);
}

async function zurueckzahlen(p) {
  const kr0 = kredite()[p.id];
  if (!kr0) return;
  const b = await betragAbfragen(p, "Zurückzahlen", `Noch offen: §c${fmt(kr0.offen)}\n§fBargeld: §a${fmt(stand(p))}\n§fWie viel zurückzahlen?`);
  if (b === undefined) return;
  const alle = kredite();
  const kr = alle[p.id];
  if (!kr) return;
  const z = Math.min(b, kr.offen);
  if (!abbuchen(p, z)) return fehler(p, `So viel Bargeld hast du nicht (${fmt(stand(p))}). Geld vom Konto holst du am Geldautomaten.`);
  kr.offen -= z;
  setzeBank(bankStand() + z);
  if (kr.offen <= 0) {
    delete alle[p.id];
    p.sendMessage(`${B} §aKredit vollständig zurückgezahlt. Danke!`);
    melde(`${p.name} hat den Kredit vollständig zurückgezahlt.`);
  } else {
    p.sendMessage(`${B} §a${fmt(z)} zurückgezahlt.§f Noch offen: ${fmt(kr.offen)}.`);
  }
  speichereKredite(alle);
}

async function mehrZeit(p) {
  const f = new ModalFormData()
    .title(`§2${BANK.kurz}: Mehr Zeit beantragen`)
    .textField("Wie viele Minecraft-Tage mehr?", "z. B. 1000")
    .textField("Begründung (freiwillig)", "");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const tage = zahl(r.formValues?.[0]);
  if (!(tage > 0 && tage <= 100000)) return fehler(p, "Bitte eine Zahl von 1 bis 100.000 eingeben.");
  const grund = String(r.formValues?.[1] ?? "").slice(0, 120);
  const alle = kredite();
  if (!alle[p.id]) return;
  alle[p.id].antrag = { tage, grund, am: heute() };
  speichereKredite(alle);
  p.sendMessage(`${B} §aAntrag auf ${tage} Tage mehr gestellt.§f Du bekommst Bescheid.`);
  melde(`${p.name} beantragt ${tage} Tage mehr für den Kredit (${fmt(alle[p.id].offen)} offen)${grund ? `: „${grund}“` : ""}. §6/antraege`, true);
}

// ---------- Verwaltung (Admins und Bankbeauftragte) ----------

export async function verwaltung(p) {
  if (!istBankler(p)) return fehler(p, "Nur für Admins, Bankdirektor und Bankbeauftragte.");
  const alle = kredite();
  const mitAntrag = Object.entries(alle).filter(([, kr]) => kr.antrag);
  const ids = alleKundenIds();
  let einlagen = 0;
  for (const id of ids) einlagen += summeKonten(ladeKunde(id));
  const body = [
    `Konto der Bank: §a${fmt(bankStand())}`,
    ...(ladeZahl(K_STAAT, 0) > 0 ? [`§cSchulden beim Staat: ${fmt(ladeZahl(K_STAAT, 0))}${staatsschulden().rest === undefined ? "" : `, noch ${staatsschulden().rest} Tage`}`] : []),
    `§fKunden: ${ids.length} · Einlagen gesamt: §a${fmt(einlagen)}`,
    `§fKredite: ${Object.keys(alle).length} · Zinsen für neue Kredite: §e${ladeZahl(K_KREDITZINS, 0)} %`,
    ...Object.values(alle).map((kr) => `§7- ${kr.name}: ${fmt(kr.offen)} offen, noch ${kr.frist - heute()} Tage${kr.antrag ? " §e(Antrag)" : ""}`),
  ].join("\n");
  const f = new ActionFormData().title(`§6${BANK.kurz}-Verwaltung`).body(body);
  for (const [, kr] of mitAntrag) f.button(`Antrag: ${kr.name}\n§8${kr.antrag.tage} Tage mehr`);
  const darfZins = istOperator(p) || istBankdirektor(p);
  const offen = offeneAntraege().length;
  f.button(`§9Anträge${offen ? ` §e(${offen} offen)` : ""}`);
  f.button("§cBanknutzung verweigern/erlauben");
  f.button("Meldungen anzeigen");
  if (darfZins) {
    f.button("Kreditzinsen einstellen").button("Standort der Bank hier festlegen\n§8Ziel der Kreditkarte");
    f.button(`Geld vom Staat leihen\n§8${staatsschulden().gesperrt ? "gerade verboten" : `Staatskasse: ${fmt(kasse())}`}`);
    if (ladeZahl(K_STAAT, 0) > 0) f.button(`Dem Staat zurückzahlen\n§8${fmt(ladeZahl(K_STAAT, 0))} offen`);
  }
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === mitAntrag.length) return antraegeVerwaltung(p, verwaltung);
  if (r.selection === mitAntrag.length + 1) return nutzungVerweigern(p);
  if (r.selection === mitAntrag.length + 2) return adminInfo(p);
  if (r.selection === mitAntrag.length + 3) return kreditzinsEinstellen(p);
  if (r.selection === mitAntrag.length + 4) return standortFestlegen(p);
  if (r.selection === mitAntrag.length + 5) return staatskredit(p, true);
  if (r.selection === mitAntrag.length + 6) return staatskredit(p, false);
  const [id] = mitAntrag[r.selection];
  return kreditAntragEntscheiden(p, id, verwaltung);
}

/** Schulden der Bank beim Staat und die Regeln dafür. rest = Tage bis zur Abbuchung, undefined = ohne Frist. */
export function staatsschulden() {
  const r = ladeJson(world, K_STAATSREGELN);
  const offen = ladeZahl(K_STAAT, 0);
  return { offen, gesperrt: r.gesperrt === true, zins: r.zins ?? 0, frist: r.frist ?? BANK.staatFrist, rest: offen > 0 && r.bis !== undefined ? Math.max(0, r.bis - heute()) : undefined };
}

/** Präsident oder Operator (praesident.js). jetzt: Frist ab heute auch für laufende Schulden. */
export function setzeStaatsregeln(neu, jetzt = false) {
  const r = { ...ladeJson(world, K_STAATSREGELN), ...neu };
  if (jetzt && ladeZahl(K_STAAT, 0) > 0) r.bis = r.frist > 0 ? heute() + r.frist : undefined;
  speichereJson(world, K_STAATSREGELN, r);
}

function setzeSchulden(offen, bis) {
  speichereZahl(K_STAAT, offen);
  const { bis: _alt, ...r } = ladeJson(world, K_STAATSREGELN);
  speichereJson(world, K_STAATSREGELN, offen > 0 && bis !== undefined ? { ...r, bis } : r);
}

/** Frist vorbei: Das Geld geht von selbst an den Staat, notfalls in Teilen, bis alles bezahlt ist. */
function staatAbbuchen() {
  const offen = ladeZahl(K_STAAT, 0);
  const { bis } = ladeJson(world, K_STAATSREGELN);
  if (offen <= 0 || bis === undefined || heute() < bis) return;
  const z = Math.min(offen, bankStand());
  if (z < 1) return;
  setzeBank(bankStand() - z);
  setzeKasse(kasse() + z);
  setzeSchulden(offen - z, bis);
  melde(`Frist vorbei: ${fmt(z)} wurden vom Konto der Bank an den Staat abgebucht${offen > z ? ` (noch ${fmt(offen - z)} offen)` : ""}.`, true);
}

/** Die Bank leiht sich Geld aus der Staatskasse oder zahlt es zurück. */
async function staatskredit(p, leihen) {
  const s = staatsschulden();
  const offen0 = s.offen;
  const verboten = () => leihen && staatsschulden().gesperrt;
  if (verboten()) return fehler(p, `Die Bank darf gerade nichts vom Staat leihen. Das entscheidet: ${NAMEN.praesident}.`);
  const regeln = leihen ? `\n§fZinsen: §e${s.zins} %§f, ${s.rest !== undefined ? `Frist wie bei den jetzigen Schulden: noch ${s.rest} Tage` : s.frist > 0 ? `Frist: ${s.frist} Minecraft-Tage` : "ohne Frist"}` : "";
  const b = await betragAbfragen(p, leihen ? "Geld vom Staat leihen" : "Dem Staat zurückzahlen", `Staatskasse: §a${fmt(kasse())}\n§fBank: §a${fmt(bankStand())}\n§fSchulden beim Staat: §c${fmt(offen0)}${regeln}\n§fWie viel ${leihen ? "leihen" : "zurückzahlen"}?`);
  if (b === undefined) return;
  if (!istOperator(p) && !istBankdirektor(p)) return fehler(p, "Nur für Admins und den Bankdirektor.");
  const offen = ladeZahl(K_STAAT, 0);
  if (leihen) {
    if (b > kasse()) return fehler(p, `In der Staatskasse sind nur ${fmt(kasse())}.`);
    if (verboten()) return fehler(p, "Das Leihen wurde gerade verboten.");
    const { zins, frist } = staatsschulden();
    const neu = offen + b + Math.ceil((b * zins) / 100);
    const bis = offen > 0 ? ladeJson(world, K_STAATSREGELN).bis : undefined;
    setzeKasse(kasse() - b);
    setzeBank(bankStand() + b);
    setzeSchulden(neu, bis ?? (frist > 0 ? heute() + frist : undefined));
    return melde(`${p.name} hat für die Bank ${fmt(b)} vom Staat geliehen (${zins} % Zinsen, Schulden: ${fmt(neu)}).`, true);
  }
  const z = Math.min(b, offen);
  if (z < 1) return fehler(p, "Die Bank hat keine Schulden beim Staat.");
  if (z > bankStand()) return fehler(p, `Die Bank hat nur ${fmt(bankStand())}.`);
  setzeBank(bankStand() - z);
  setzeKasse(kasse() + z);
  setzeSchulden(offen - z, ladeJson(world, K_STAATSREGELN).bis);
  return melde(`${p.name} hat dem Staat ${fmt(z)} zurückgezahlt (Schulden: ${fmt(offen - z)}).`, true);
}

async function kreditzinsEinstellen(p) {
  const f = new ModalFormData()
    .title("Kreditzinsen")
    .slider("Zinsen in Prozent, einmalig beim Aufnehmen.\n§7Laufende Kredite ändern sich nicht.", 0, BANK.kreditzinsMax, { defaultValue: ladeZahl(K_KREDITZINS, 0), valueStep: 1 })
    .submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (!istOperator(p) && !istBankdirektor(p)) return fehler(p, "Nur für Admins und den Bankdirektor.");
  const z = Math.min(BANK.kreditzinsMax, Math.max(0, Math.round(Number(r.formValues?.[0] ?? 0))));
  speichereZahl(K_KREDITZINS, z);
  p.sendMessage(`${B} §aNeue Kredite kosten jetzt ${z} % Zinsen.`);
  melde(`${p.name} hat die Kreditzinsen auf ${z} % gesetzt.`);
}

async function nutzungVerweigern(p) {
  const liste = bekannteSpieler();
  const jetzt = ladeJson(world, K_VERWEIGERT);
  const f = new ActionFormData()
    .title("§cBanknutzung")
    .body("Wem willst du die Bank verweigern oder wieder erlauben? Konten und Zinsen bleiben erhalten, Kredite können weiter zurückgezahlt werden.");
  for (const x of liste) f.button(jetzt[x.id] ? `${x.name}\n§cverweigert – anklicken zum Erlauben` : x.name);
  f.button("Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const z = liste[r.selection];
  if (!z) return verwaltung(p);
  let grund = "";
  if (!jetzt[z.id]) {
    const m = new ModalFormData().title(`§c${z.name}: Bank verweigern`).textField("Begründung (Pflicht)", "z. B. Kredit nie bezahlt").submitButton("Verweigern");
    const rm = await zeige(m, p);
    if (!rm || rm.canceled) return;
    grund = saubererText(rm.formValues?.[0], 150);
    if (!grund) return fehler(p, "Ohne Begründung geht das nicht.");
  }
  const v = ladeJson(world, K_VERWEIGERT);
  if (grund) v[z.id] = { name: z.name, grund, von: p.name };
  else delete v[z.id];
  speichereJson(world, K_VERWEIGERT, v);
  hinweis(z.id, grund ? `§cDie Bank verweigert dir ab sofort die Nutzung: „${grund}“` : "§aDu darfst die Bank wieder nutzen.");
  melde(grund ? `${p.name} verweigert ${z.name} die Bank: „${grund}“` : `${p.name} erlaubt ${z.name} die Bank wieder.`);
}

/** Offene Anträge auf längere Kreditfrist: [{ id, name, tage, gesehen }] */
export const kreditAntraege = () =>
  Object.entries(kredite())
    .filter(([, kr]) => kr.antrag)
    .map(([id, kr]) => ({ id, name: kr.name, tage: kr.antrag.tage, gesehen: kr.antrag.gesehen }));

/** Rechte prüft der Aufrufer (Bank-Verwaltung oder Beantragungen). */
export async function kreditAntragEntscheiden(p, id, zurueck) {
  const kr = kredite()[id];
  if (!kr?.antrag) return;
  const f = new ActionFormData()
    .title(`§6Antrag von ${kr.name}`)
    .body(
      [
        `Kredit: ${fmt(kr.betrag)}, offen §c${fmt(kr.offen)}`,
        `§fFrist bisher: Tag ${kr.frist} (noch ${kr.frist - heute()} Tage)`,
        `§fBeantragt: §e${kr.antrag.tage} Tage mehr§f (am Tag ${kr.antrag.am})`,
        kr.antrag.grund ? `§fBegründung: „${kr.antrag.grund}“` : "§7Keine Begründung.",
        kr.antrag.gesehen ? `§7Gesehen von ${kr.antrag.gesehen}` : "",
      ].join("\n")
    )
    .button("§2Genehmigen")
    .button("§cAblehnen")
    .button("§bAls gesehen markieren")
    .button("Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === 3) return zurueck?.(p);
  const alle = kredite();
  const k = alle[id];
  if (!k?.antrag) return fehler(p, "Der Antrag ist schon erledigt.");
  if (r.selection === 2) {
    if (!k.antrag.gesehen) hinweis(id, `§bDein Antrag auf ${k.antrag.tage} Tage mehr wurde gesehen und wird geprüft.`);
    k.antrag.gesehen = p.name;
    speichereKredite(alle);
    return zurueck?.(p);
  }
  const tage = k.antrag.tage;
  if (r.selection === 0) {
    k.frist += tage;
    hinweis(id, `§aDein Antrag wurde genehmigt: ${tage} Tage mehr. Neue Frist: Minecraft-Tag ${k.frist}.`);
    melde(`${p.name} hat ${k.name} ${tage} Tage mehr genehmigt (neue Frist Tag ${k.frist}).`);
  } else {
    hinweis(id, `§cDein Antrag auf ${tage} Tage mehr wurde abgelehnt. Frist bleibt Minecraft-Tag ${k.frist}.`);
    melde(`${p.name} hat den Antrag von ${k.name} abgelehnt.`);
  }
  k.antrag = null;
  speichereKredite(alle);
  return zurueck?.(p);
}

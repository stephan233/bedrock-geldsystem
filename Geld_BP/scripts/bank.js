// Bank: Konten mit Zinsen, Geldautomaten, Kredite, Fristverlängerung, Pfändung.
//
// Speicher (Welt-Eigenschaften, Vorsilbe „bank“ = NAMEN.speicher):
//   bank:bank            Kontostand der Bank
//   bank:kunde:<id>      { name, sb, konten: [{ nr, stand, abh: { tag, summe } }], tage }
//                      abh = heute schon abgehoben (Limit gilt pro Konto)
//   bank:kredite         { <id>: { name, sb, betrag, offen, start, frist, antrag } }
//   bank:pfand           { <id>: true }  Items werden beim nächsten Einloggen gepfändet
//   bank:hinweise        { <id>: [text] } Nachrichten für Spieler, die offline waren
//   bank:meldungen       { n, liste: [{ n, t }] } für Admins und Bankbeauftragte

import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { BANK, SHOP, verkaufspreis } from "./config.js";
import { NAMEN } from "./namen.js";
import {
  stand, buchen, abbuchen, abbuchenBis, fmt, fehler, zeige, ref, onlineSpieler, istOperator,
  ladeJson, speichereJson, ladeZahl, speichereZahl, inventar, geldGesperrt,
} from "./konto.js";
import { kasse, setzeKasse } from "./steuern.js";
import { gutscheineZaehlen, alleEinloesen } from "./gutscheine.js";
import { offeneAntraege, antraegeVerwaltung } from "./antraege.js";

export const TAG_BEAUFTRAGT = `${NAMEN.speicher}_beauftragt`;
const K_BANK = `${NAMEN.speicher}:bank`;
const K_INIT = `${NAMEN.speicher}:init`;
const K_KREDITE = `${NAMEN.speicher}:kredite`;
const K_PFAND = `${NAMEN.speicher}:pfand`;
const K_HINWEISE = `${NAMEN.speicher}:hinweise`;
const K_MELDUNGEN = `${NAMEN.speicher}:meldungen`;
const K_TAG = `${NAMEN.speicher}:tag`;
const K_GESEHEN = `${NAMEN.speicher}:gesehen`;
const K_GELESEN = `${NAMEN.speicher}:gelesen`; // Spieler-Eigenschaft: letzte gelesene Meldung
const B = `§2${BANK.kurz}§r`;

const heute = () => world.getDay();
export const bankStand = () => ladeZahl(K_BANK, 0);
const setzeBank = (n) => speichereZahl(K_BANK, Math.max(0, Math.floor(n)));
export const istBankler = (p) => istOperator(p) || p.hasTag(TAG_BEAUFTRAGT);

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

function alleKundenIds() {
  return world
    .getDynamicPropertyIds()
    .filter((x) => x.startsWith(`${NAMEN.speicher}:kunde:`))
    .map((x) => x.slice(`${NAMEN.speicher}:kunde:`.length));
}

// ---------- Meldungen ----------

export function melde(text) {
  const m = ladeJson(world, K_MELDUNGEN, { n: 0, liste: [] });
  m.n += 1;
  m.liste.push({ n: m.n, t: `§7[Tag ${heute()}]§f ${text}` });
  m.liste = m.liste.slice(-30);
  speichereJson(world, K_MELDUNGEN, m);
  for (const p of world.getAllPlayers()) {
    if (!istBankler(p)) continue;
    p.sendMessage(`${B} §e${text}`);
    p.setDynamicProperty(K_GELESEN, m.n);
  }
}

export function hinweis(id, text) {
  const p = onlineSpieler(id);
  if (p) return p.sendMessage(`${B} ${text}`);
  const h = ladeJson(world, K_HINWEISE);
  (h[id] ??= []).push(text);
  speichereJson(world, K_HINWEISE, h);
}

const kredite = () => ladeJson(world, K_KREDITE);
const speichereKredite = (k) => speichereJson(world, K_KREDITE, k);

// ---------- Einloggen ----------

export function bankLogin(p) {
  const h = ladeJson(world, K_HINWEISE);
  if (h[p.id]) {
    for (const t of h[p.id]) p.sendMessage(`${B} ${t}`);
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
    antraege > 0 ? `§eOffene Anträge auf mehr Zeit: ${antraege} – bearbeiten mit §6/${NAMEN.verwaltung}` : "§7Keine offenen Anträge auf mehr Zeit.",
  ];
  const offen = offeneAntraege();
  if (offen.length > 0) {
    zeilen.push(`§eOffene Anträge (Beantragen): ${offen.length} – §6/${NAMEN.verwaltung} → Anträge`);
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
      for (const it of kat.items) preisliste.set(it.id, { preis: it.preis, vp: verkaufspreis(it.preis, kat.verkaufVoll) });
  }
  return preisliste.get(typeId);
}

function pfaendeItems(p) {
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
  system.runInterval(tagesPruefung, 100);
}

// ---------- Menüs für Spieler ----------

const zahl = (v) => {
  const n = Number(String(v ?? "").replace(/[.\s$]/g, ""));
  return Number.isInteger(n) ? n : NaN;
};

/** Hauptmenü. amAutomat = am Geldautomaten (nur dort kann man abheben). */
export async function bankMenue(p, amAutomat) {
  if (geldGesperrt(p)) return;
  const k = kundeVon(p);
  speichereKunde(p.id, k);
  const kr = kredite()[p.id];
  const zeilen = [`Bargeld: §a${fmt(stand(p))}`];
  if (k.konten.length === 0) zeilen.push("§7Du hast noch kein Konto.");
  for (const kt of k.konten) zeilen.push(`§fKonto ${kt.nr}: §a${fmt(kt.stand)}`);
  if (kr) zeilen.push(`§cKredit: ${fmt(kr.offen)} offen, noch ${kr.frist - heute()} Tage`);
  if (!amAutomat) zeilen.push("§7Abheben geht nur an einem Geldautomaten.");

  const knoepfe = [];
  const f = new ActionFormData().title(`§2${BANK.name}`).body(zeilen.join("\n"));
  const knopf = (text, aktion) => {
    f.button(text);
    knoepfe.push(aktion);
  };
  knopf("Einzahlen", () => einzahlen(p, amAutomat));
  if (amAutomat) knopf("Abheben", () => abheben(p));
  if (amAutomat) {
    const g = gutscheineZaehlen(p);
    if (g.anzahl > 0) knopf(`Kristalle/Geldkoffer einlösen\n§8${g.anzahl} Stück = ${fmt(g.wert)}`, () => alleEinloesen(p));
  }
  knopf(`Konto eröffnen §8(${fmt(BANK.kontoGebuehr)})`, () => kontoEroeffnen(p, amAutomat));
  knopf(kr ? "Mein Kredit" : "Kredit aufnehmen", () => kreditMenue(p, amAutomat));
  if (istBankler(p)) knopf("§6Bank-Verwaltung", () => verwaltung(p));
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

async function abheben(p) {
  const nr = await kontoWahl(p, "Abheben", true);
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
}

function kontoEroeffnen(p, amAutomat) {
  const k = kundeVon(p);
  if (k.konten.length >= BANK.maxKonten) return fehler(p, `Du hast schon ${BANK.maxKonten} Konten – mehr geht nicht.`);
  if (!abbuchen(p, BANK.kontoGebuehr)) return fehler(p, `Ein Konto kostet ${fmt(BANK.kontoGebuehr)}, du hast ${fmt(stand(p))}.`);
  setzeKasse(kasse() + BANK.kontoGebuehr);
  const nr = Math.max(0, ...k.konten.map((x) => x.nr)) + 1;
  k.konten.push({ nr, stand: 0 });
  speichereKunde(p.id, k);
  p.sendMessage(`${B} §aKonto ${nr} eröffnet§f (${fmt(BANK.kontoGebuehr)} an die Staatskasse). Du hast jetzt ${k.konten.length} von ${BANK.maxKonten} Konten.`);
  bankMenue(p, amAutomat);
}

// ---------- Kredite ----------

async function kreditMenue(p, amAutomat) {
  const kr = kredite()[p.id];
  if (!kr) {
    const max = Math.min(BANK.maxKredit, bankStand());
    if (max <= 0) return fehler(p, "Die Bank kann gerade keine Kredite vergeben.");
    const b = await betragAbfragen(
      p,
      "Kredit",
      `Du kannst bis zu §e${fmt(max)}§f leihen.\nZurückzahlen innerhalb von §e${fmt(BANK.kreditFrist).replace(" $", "")} Minecraft-Tagen§f.\n` +
        "§cZahlst du nicht rechtzeitig, pfändet die Bank dein Bargeld, deine Konten und deine wertvollen Items!\n§fWie viel leihen?"
    );
    if (b === undefined) return;
    const alle = kredite();
    if (alle[p.id]) return fehler(p, "Du hast schon einen Kredit.");
    if (b > Math.min(BANK.maxKredit, bankStand())) return fehler(p, `Höchstens ${fmt(Math.min(BANK.maxKredit, bankStand()))}.`);
    const r = ref(p);
    alle[p.id] = { name: p.name, sb: r.sb, betrag: b, offen: b, start: heute(), frist: heute() + BANK.kreditFrist, antrag: null };
    speichereKredite(alle);
    setzeBank(bankStand() - b);
    buchen(p, b);
    p.sendMessage(`${B} §aKredit über ${fmt(b)} ausgezahlt.§f Rückzahlung bis Minecraft-Tag ${alle[p.id].frist}.`);
    melde(`${p.name} hat einen Kredit über ${fmt(b)} aufgenommen.`);
    return;
  }
  const f = new ActionFormData()
    .title(`§2${BANK.kurz}: Mein Kredit`)
    .body(
      [
        `Geliehen: §e${fmt(kr.betrag)}`,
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
  p.sendMessage(`${B} §aAntrag auf ${tage} Tage mehr gestellt.§f Ein Admin oder Bankbeauftragter entscheidet.`);
  melde(`${p.name} beantragt ${tage} Tage mehr für den Kredit (${fmt(alle[p.id].offen)} offen)${grund ? `: „${grund}“` : ""}. §6/${NAMEN.verwaltung}`);
}

// ---------- Verwaltung (Admins und Bankbeauftragte) ----------

export async function verwaltung(p) {
  if (!istBankler(p)) return fehler(p, "Nur für Admins und Bankbeauftragte.");
  const alle = kredite();
  const mitAntrag = Object.entries(alle).filter(([, kr]) => kr.antrag);
  const ids = alleKundenIds();
  let einlagen = 0;
  for (const id of ids) einlagen += summeKonten(ladeKunde(id));
  const body = [
    `Konto der Bank: §a${fmt(bankStand())}`,
    `§fKunden: ${ids.length} · Einlagen gesamt: §a${fmt(einlagen)}`,
    `§fKredite: ${Object.keys(alle).length}`,
    ...Object.values(alle).map((kr) => `§7- ${kr.name}: ${fmt(kr.offen)} offen, noch ${kr.frist - heute()} Tage${kr.antrag ? " §e(Antrag)" : ""}`),
  ].join("\n");
  const f = new ActionFormData().title(`§6${BANK.kurz}-Verwaltung`).body(body);
  for (const [, kr] of mitAntrag) f.button(`Antrag: ${kr.name}\n§8${kr.antrag.tage} Tage mehr`);
  const offen = offeneAntraege().length;
  f.button(`§9Anträge${offen ? ` §e(${offen} offen)` : ""}`);
  f.button("Meldungen anzeigen");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === mitAntrag.length) return antraegeVerwaltung(p, verwaltung);
  if (r.selection === mitAntrag.length + 1) return adminInfo(p);
  const [id] = mitAntrag[r.selection];
  return antragEntscheiden(p, id);
}

async function antragEntscheiden(p, id) {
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
      ].join("\n")
    )
    .button("§2Genehmigen")
    .button("§cAblehnen")
    .button("Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === 2) return verwaltung(p);
  const alle = kredite();
  const k = alle[id];
  if (!k?.antrag) return fehler(p, "Der Antrag ist schon erledigt.");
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
}

// Anträge: Spieler beantragen im Shop (Beantragen und Anklage) z. B. einen Geldautomaten für ihre Basis.
// Admins, Bürgermeister, Bankdirektor und Bankbeauftragte setzen den Status mit /antraege.
// Wird ein Automaten-Antrag „bearbeitet“, bekommt der Spieler einen Geldautomaten
// und darf genau einen selbst aufstellen.
//
// Speicher (Welt-Eigenschaften, Vorsilbe „bank“ = NAMEN.speicher):
//   bank:antraege      { n, liste: [{ nr, id, name, art, text, status, am, von, notiz }] }
//   bank:automatFrei   { <id>: Anzahl }  so viele Automaten darf der Spieler aufstellen
//   bank:automatOffen  { <id>: Anzahl }  noch nicht übergebene Automaten (Spieler war offline)

import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { BANK } from "./config.js";
import { NAMEN } from "./namen.js";
import { fehler, zeige, ladeJson, speichereJson, onlineSpieler, gibItems, geldGesperrt } from "./konto.js";
import { melde as meldeBank, hinweis, istBankler, kreditAntraege, kreditAntragEntscheiden } from "./bank.js";
import { besuchBeenden, besuchErlauben, besuchStarten, besuchVon, gefangene } from "./gefaengnis.js";
import { istBuergermeister } from "./berufe.js";

const K_ANTRAEGE = `${NAMEN.speicher}:antraege`;
const K_FREI = `${NAMEN.speicher}:automatFrei`;
const K_OFFEN = `${NAMEN.speicher}:automatOffen`;
const AUTOMAT_ITEM = "geld:automat";
const B = `§2${BANK.kurz}§r`;

export const darfAntraege = (p) => istBankler(p) || istBuergermeister(p);
const melde = (text) => meldeBank(text, true);

const ARTEN = [
  { key: "automat", name: "Geldautomat für meine Basis" },
  { key: "sonstiges", name: "Sonstiges" },
  { key: "besuch", name: "Gefängnisbesuch" },
];
const artName = (key) => ARTEN.find((a) => a.key === key)?.name ?? key;

const STATUS = {
  offen: "§eneu",
  gesehen: "§bgesehen",
  in_bearbeitung: "§bin Bearbeitung",
  spaeter: "§7später",
  bearbeitet: "§aerledigt",
  abgelehnt: "§cabgelehnt",
};
const istOffen = (a) => a.status === "offen" || a.status === "gesehen" || a.status === "in_bearbeitung" || a.status === "spaeter";

const laden = () => ladeJson(world, K_ANTRAEGE, { n: 0, liste: [] });
function speichern(d) {
  // erledigte Anträge: nur die letzten 50 behalten
  const offen = d.liste.filter(istOffen);
  const fertig = d.liste.filter((a) => !istOffen(a)).slice(-50);
  d.liste = [...offen, ...fertig].sort((a, b) => a.nr - b.nr);
  speichereJson(world, K_ANTRAEGE, d);
}

export const offeneAntraege = () => laden().liste.filter(istOffen);
export const anzahlAntraege = () => offeneAntraege().length + kreditAntraege().length;
const heute = () => world.getDay();

// ---------- Spieler ----------

/** Menü „Beantragen“ (aus dem Shop). */
export async function beantragenMenue(p, zurueck) {
  if (geldGesperrt(p)) return;
  const meine = laden().liste.filter((a) => a.id === p.id);
  const zeilen = meine.length
    ? meine.slice(-8).map((a) => `§f#${a.nr} ${artName(a.art)}: ${STATUS[a.status]}${a.notiz ? `§7 – „${a.notiz}“` : ""}`)
    : ["§7Du hast noch nichts beantragt."];
  const besuch = besuchVon(p);
  const f = new ActionFormData()
    .title("§9Beantragen")
    .body(["Anträge gehen an Admins, Bürgermeister und Bank.", "", "§6Deine Anträge:", ...zeilen].join("\n"))
    .button("§2Neuer Antrag");
  if (besuch) f.button(besuch.laeuft ? "§6Gefängnisbesuch beenden" : `§6Gefängnisbesuch antreten\n§8bei ${besuch.name}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === 0) return neuerAntrag(p);
  if (besuch && r.selection === 1) return besuch.laeuft ? besuchBeenden(p) : besuchStarten(p);
  return zurueck?.(p);
}

async function neuerAntrag(p) {
  const d = laden();
  if (d.liste.filter((a) => a.id === p.id && istOffen(a)).length >= BANK.maxOffeneAntraege) {
    return fehler(p, `Du hast schon ${BANK.maxOffeneAntraege} offene Anträge. Warte, bis welche erledigt sind.`);
  }
  const f = new ModalFormData()
    .title("§9Neuer Antrag")
    .dropdown(
      "Was möchtest du beantragen?",
      ARTEN.map((a) => a.name),
      { defaultValueIndex: 0 }
    )
    .textField("Beschreibung (z. B. wo deine Basis ist, beim Gefängnisbesuch der Grund)", "z. B. Basis bei x 120, z -340", { defaultValue: "" })
    .submitButton("Absenden");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const art = ARTEN[Number(r.formValues?.[0] ?? 0)]?.key ?? "sonstiges";
  let text = String(r.formValues?.[1] ?? "").trim().slice(0, 200);
  if (art === "sonstiges" && !text) return fehler(p, "Bitte beschreibe, was du beantragen möchtest.");
  if (art === "automat" && !text) {
    const l = p.location;
    text = `Standort beim Antrag: x ${Math.floor(l.x)}, y ${Math.floor(l.y)}, z ${Math.floor(l.z)} (${p.dimension.id.replace("minecraft:", "")})`;
  }
  let ziel;
  if (art === "besuch") {
    ziel = await besuchWen(p);
    if (!ziel) return;
    text = `${ziel.name}${text ? `: ${text}` : ""}`;
  }
  const neu = laden();
  neu.n += 1;
  neu.liste.push({ nr: neu.n, id: p.id, name: p.name, art, ziel, text, status: "offen", am: heute() });
  speichern(neu);
  p.sendMessage(`${B} §aAntrag #${neu.n} gestellt:§f ${artName(art)}. Du bekommst Bescheid, sobald er bearbeitet ist.`);
  melde(`Neuer Antrag #${neu.n} von ${p.name}: ${artName(art)}${text ? ` – „${text}“` : ""}. §6/antraege`);
}

async function besuchWen(p) {
  const liste = gefangene().filter((x) => x.id !== p.id);
  if (liste.length === 0) return void fehler(p, "Gerade sitzt niemand im Gefängnis.");
  const f = new ActionFormData().title("Gefängnisbesuch").body("Wen möchtest du besuchen?");
  for (const x of liste) f.button(x.name);
  const r = await zeige(f, p);
  return r && !r.canceled && r.selection !== undefined ? liste[r.selection] : undefined;
}

// ---------- Admins und Bankbeauftragte ----------

export async function antraegeVerwaltung(p, zurueck) {
  if (!darfAntraege(p)) return fehler(p, "Nur für Admins, Bürgermeister, Bankdirektor und Bankbeauftragte.");
  const offen = offeneAntraege();
  const fristen = kreditAntraege();
  const f = new ActionFormData()
    .title("§6Beantragungen")
    .body(offen.length + fristen.length ? `Offene Anträge: §e${offen.length + fristen.length}` : "§7Keine offenen Anträge.");
  for (const a of offen) f.button(`#${a.nr} ${a.name}: ${artName(a.art)}\n${STATUS[a.status]}`);
  for (const x of fristen) f.button(`${x.name}: ${x.tage} Tage mehr für Kredit\n${x.gesehen ? STATUS.gesehen : STATUS.offen}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  if (r.selection === offen.length + fristen.length) return zurueck?.(p);
  if (r.selection >= offen.length) return kreditAntragEntscheiden(p, fristen[r.selection - offen.length].id, (q) => antraegeVerwaltung(q, zurueck));
  return antragBearbeiten(p, offen[r.selection].nr, zurueck);
}

const AKTIONEN = [
  { status: "gesehen", knopf: "§bAls gesehen markieren" },
  { status: "in_bearbeitung", knopf: "§bIn Bearbeitung" },
  { status: "spaeter", knopf: "§7Später" },
  { status: "bearbeitet", knopf: "§2Bearbeitet (erledigt)" },
  { status: "abgelehnt", knopf: "§cAblehnen" },
];

async function antragBearbeiten(p, nr, zurueck) {
  const a = laden().liste.find((x) => x.nr === nr);
  if (!a) return;
  const f = new ActionFormData()
    .title(`§6Antrag #${a.nr}`)
    .body(
      [
        `Von: §e${a.name}§f (am Minecraft-Tag ${a.am})`,
        `§fArt: ${artName(a.art)}`,
        `§fStatus: ${STATUS[a.status]}${a.von ? `§7 (zuletzt ${a.von})` : ""}`,
        a.text ? `§f„${a.text}“` : "",
        a.art === "besuch" ? "\n§7„Bearbeitet“ erlaubt den Besuch. Der Spieler tritt ihn selbst an." : "",
        a.art === "automat" ? "\n§7„Bearbeitet“ gibt dem Spieler einen Geldautomaten, den er selbst aufstellen darf." : "",
      ].join("\n")
    );
  for (const x of AKTIONEN) f.button(x.knopf);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  if (r.selection === AKTIONEN.length) return antraegeVerwaltung(p, zurueck);
  const neuStatus = AKTIONEN[r.selection].status;
  if (neuStatus === "gesehen") return setzeStatus(p, nr, neuStatus, "", zurueck);

  const m = new ModalFormData()
    .title(`#${a.nr}: ${STATUS[neuStatus]}`)
    .textField("Nachricht an den Spieler (freiwillig)", "z. B. Grund oder Termin", { defaultValue: "" })
    .submitButton("Speichern");
  const rm = await zeige(m, p);
  if (!rm || rm.canceled) return antragBearbeiten(p, nr, zurueck);
  return setzeStatus(p, nr, neuStatus, String(rm.formValues?.[0] ?? "").trim().slice(0, 120), zurueck);
}

function setzeStatus(p, nr, neuStatus, notiz, zurueck) {
  const d = laden();
  const x = d.liste.find((y) => y.nr === nr);
  if (!x || !istOffen(x)) return fehler(p, "Der Antrag ist schon erledigt.");
  x.status = neuStatus;
  x.von = p.name;
  x.notiz = notiz || undefined;
  speichern(d);

  const zusatz = notiz ? ` „${notiz}“` : "";
  hinweis(x.id, `Dein Antrag #${x.nr} (${artName(x.art)}) ist jetzt: ${STATUS[neuStatus]}§f.${zusatz}`);
  melde(`${p.name} hat Antrag #${x.nr} von ${x.name} auf „${STATUS[neuStatus]}§f“ gesetzt.`);
  if (neuStatus === "bearbeitet" && x.art === "automat") automatFreigeben(x.id);
  if (neuStatus === "bearbeitet" && x.art === "besuch") {
    besuchErlauben(x.id, x.ziel);
    hinweis(x.id, `§aDu darfst ${x.ziel.name} besuchen. §fLos geht es unter Shop → Beantragen und Anklage → Beantragen.`);
  }
  return antraegeVerwaltung(p, zurueck);
}

// ---------- Geldautomat für Spieler ----------

function zaehlerPlus(key, id, delta) {
  const m = ladeJson(world, key);
  m[id] = Math.max(0, (m[id] ?? 0) + delta);
  if (m[id] === 0) delete m[id];
  speichereJson(world, key, m);
}

function automatFreigeben(id) {
  zaehlerPlus(K_FREI, id, 1);
  const p = onlineSpieler(id);
  if (p) automatUebergeben(p, 1);
  else zaehlerPlus(K_OFFEN, id, 1);
}

function automatUebergeben(p, n) {
  gibItems(p, AUTOMAT_ITEM, n);
  p.sendMessage(`${B} §aDu hast einen Geldautomaten bekommen!§f Stell ihn an deiner Basis auf (2 Blöcke hoch). Abbauen können ihn nur Operatoren.`);
}

/** Beim Einloggen: noch nicht übergebene Automaten aushändigen. */
export function antraegeLogin(p) {
  const offen = anzahlAntraege();
  if (offen > 0 && istBuergermeister(p) && !istBankler(p)) p.sendMessage(`${B} §eOffene Anträge: ${offen} – §6/antraege`);
  const n = ladeJson(world, K_OFFEN)[p.id] ?? 0;
  if (n > 0) {
    zaehlerPlus(K_OFFEN, p.id, -n);
    automatUebergeben(p, n);
  }
}

/** Darf dieser (Nicht-Operator) einen Automaten aufstellen? */
export const darfAutomatAufstellen = (p) => (ladeJson(world, K_FREI)[p.id] ?? 0) > 0;
export const automatAufgestellt = (p) => zaehlerPlus(K_FREI, p.id, -1);

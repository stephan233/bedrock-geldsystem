// Gericht: Anklage → Termin → Verhandlung → Urteil.
//   1. Anklage im Kaufmenü (oder /gericht), kostet den Ankläger Geld an die Staatskasse. Nur Admins und Richter erfahren davon.
//   2. Admin oder Richter legt einen Termin fest (erst jetzt bekommen alle Beteiligten Bescheid) oder lehnt ab.
//   3. /gericht eröffnen durch einen Richter – nur wenn Ankläger, alle Angeklagten und ein Operator online sind.
//   4. /gericht beenden: Der Richter schlägt ein Urteil vor, der Operator muss zustimmen. Erst dann wird es vollstreckt.
//
// Speicher (Welt):
//   geld:gericht        { n, liste: [Fall] }
//     Fall = { nr, von: { id, name, sb }, gegen: [{ id, name, sb }], grund, am, status, termin, richter, urteil }
//     status: neu → termin → laeuft → vorschlag → fertig, oder abgelehnt
//   geld:gerichtPfand   { <id>: Fall-Nr. }  Items werden beim nächsten Einloggen gepfändet

import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { GERICHT } from "./config.js";
import {
  abbuchen, bekannteSpieler, fehler, fmt, gutschreiben, istOperator, ladeJson, onlineSpieler, ref, saubererText, speichereJson, stand, zeige,
} from "./konto.js";
import { geldEinziehen, hinweis, pfaendeItems } from "./bank.js";
import { kasse, setzeKasse } from "./steuern.js";
import { istRichter } from "./berufe.js";
import { einsperren, gefaengnisBereit, dauer, TAG_MINUTEN } from "./gefaengnis.js";
import { sperren, verbannen } from "./strafen.js";

const K_FAELLE = "geld:gericht";
const K_PFAND = "geld:gerichtPfand";
const G = "§5Gericht§r";

const STATUS = {
  neu: "§eneu",
  termin: "§bTermin steht",
  laeuft: "§6Verhandlung läuft",
  vorschlag: "§6Urteil wartet auf Operator",
  fertig: "§aabgeschlossen",
  abgelehnt: "§cabgelehnt",
};

const laden = () => ladeJson(world, K_FAELLE, { n: 0, liste: [] });
const istOffen = (f) => f.status !== "fertig" && f.status !== "abgelehnt";
function speichern(d) {
  const fertig = d.liste.filter((f) => !istOffen(f)).slice(-20);
  d.liste = d.liste.filter((f) => istOffen(f) || fertig.includes(f));
  speichereJson(world, K_FAELLE, d);
}
const finde = (nr) => laden().liste.find((f) => f.nr === nr);
/** Fall ändern, aber nur, wenn er noch in einem der erwarteten Zustände ist. */
function aendere(nr, erwartet, aendern) {
  const d = laden();
  const f = d.liste.find((x) => x.nr === nr);
  if (!f || !erwartet.includes(f.status)) return undefined;
  aendern(f);
  speichern(d);
  return f;
}

const namen = (liste) => liste.map((x) => x.name).join(", ");
const istAngeklagt = (p, f) => f.gegen.some((x) => x.id === p.id);
const istPartei = (p, f) => f.von.id === p.id || istAngeklagt(p, f);
export const darfKlagen = (p) => amtlich(p);
/** Klagen, bei denen dieser Richter oder Operator etwas tun kann. */
export const offeneKlagen = (p) => laden().liste.filter((f) => istOffen(f) && darfBearbeiten(p, f)).length;
const amtlich = (p) => istOperator(p) || istRichter(p);

/** Unparteiische Richter und Operatoren; ein beteiligter Operator nur, wenn sonst niemand da ist. */
function darfBearbeiten(p, f) {
  if (!amtlich(p)) return false;
  if (!istPartei(p, f)) return true;
  return istOperator(p) && !world.getAllPlayers().some((x) => amtlich(x) && !istPartei(x, f));
}

/** Operator, der dem Urteil zustimmt: nie der Richter selbst, möglichst unbeteiligt. */
function zustimmender(f, richterId) {
  const ops = world.getAllPlayers().filter((x) => istOperator(x) && x.id !== richterId);
  return ops.find((x) => !istPartei(x, f)) ?? ops[0];
}

function informiere(f, text) {
  for (const p of world.getAllPlayers()) if (amtlich(p) && !istAngeklagt(p, f)) p.sendMessage(`${G} ${text}`);
}
const anAlle = (text) => {
  for (const p of world.getAllPlayers()) p.sendMessage(`${G} ${text}`);
};

function beschreibung(f) {
  return [
    `§fAnkläger: §e${f.von.name}`,
    `§fAngeklagt: §e${namen(f.gegen)}`,
    `§fGrund: „${f.grund}“`,
    ...(f.termin ? [`§fOrt: §b${f.termin.ort}`, `§fZeit: §b${f.termin.zeit}`, ...(f.termin.info ? [`§fHinweis: „${f.termin.info}“`] : [])] : []),
  ].join("\n");
}

// ---------- Anklage ----------

export async function anklageErheben(p) {
  const andere = bekannteSpieler().filter((x) => x.id !== p.id);
  if (andere.length === 0) return fehler(p, "Es gibt noch niemanden, den du anklagen könntest.");
  if (laden().liste.filter((f) => istOffen(f) && f.von.id === p.id).length >= GERICHT.maxOffen) {
    return fehler(p, `Du hast schon ${GERICHT.maxOffen} offene Anklagen.`);
  }
  if (stand(p) < GERICHT.kosten) return fehler(p, `Eine Anklage kostet ${fmt(GERICHT.kosten)}, du hast ${fmt(stand(p))} Bargeld.`);
  const m = new ModalFormData().title("§5Anklage").textField(`Grund der Anklage\n§7Kosten: ${fmt(GERICHT.kosten)} an den Staat, auch wenn sie abgelehnt wird.\n§fWen klagst du an? Unten auswählen.`, "Was ist passiert?");
  for (const x of andere) m.toggle(x.name, { defaultValue: false });
  m.submitButton(`Anklage erheben (${fmt(GERICHT.kosten)})`);
  const r = await zeige(m, p);
  if (!r || r.canceled) return;
  const grund = saubererText(r.formValues?.[0], 200);
  const gegen = andere.filter((_, i) => r.formValues?.[i + 1] === true);
  if (gegen.length === 0) return fehler(p, "Du hast niemanden ausgewählt.");
  if (gegen.length > GERICHT.maxAngeklagte) return fehler(p, `Höchstens ${GERICHT.maxAngeklagte} Angeklagte pro Anklage.`);
  if (!grund) return fehler(p, "Bitte schreib einen Grund auf.");
  if (!abbuchen(p, GERICHT.kosten)) return fehler(p, `Zu wenig Bargeld (${fmt(stand(p))}).`);
  setzeKasse(kasse() + GERICHT.kosten);
  const d = laden();
  d.n += 1;
  const f = { nr: d.n, von: ref(p), gegen, grund, am: world.getDay(), status: "neu" };
  d.liste.push(f);
  speichern(d);
  p.sendMessage(`${G} §aAnklage #${f.nr} gegen ${namen(gegen)} erhoben§f (${fmt(GERICHT.kosten)} an den Staat). Du bekommst Bescheid, sobald es einen Termin gibt.`);
  informiere(f, `§eNeue Anklage #${f.nr} von ${p.name} gegen ${namen(gegen)}: „${grund}“. §6Geldbeutel → Klagen und Beantragungen §7(oder /gericht)`);
}

// ---------- /gericht ----------

export function befehlGericht(p, aktion) {
  const a = String(aktion ?? "").trim().toLowerCase();
  if (a === "") return gerichtMenue(p);
  if (/^(er(ö|oe|o)ffnen|start|anfangen)$/.test(a)) return eroeffnen(p);
  if (/^(beenden|ende|stop)$/.test(a)) return beenden(p);
  fehler(p, "So geht es: /gericht, /gericht eröffnen oder /gericht beenden");
}

export async function gerichtMenue(p) {
  const sichtbar = laden().liste.filter(
    (f) => istOffen(f) && (darfBearbeiten(p, f) || f.von.id === p.id || (istAngeklagt(p, f) && f.status !== "neu"))
  );
  const knoepfe = [];
  const f = new ActionFormData().title("§5Gericht").body(sichtbar.length ? "Offene Fälle:" : "§7Keine offenen Fälle für dich.");
  const knopf = (text, tun) => {
    f.button(text);
    knoepfe.push(tun);
  };
  for (const x of sichtbar) knopf(`#${x.nr} ${x.von.name} gegen ${namen(x.gegen)}\n${STATUS[x.status]}`, () => fallMenue(p, x.nr));
  if (istRichter(p)) {
    knopf("§2Verhandlung eröffnen", () => eroeffnen(p));
    knopf("§6Verhandlung beenden (Urteil)", () => beenden(p));
  }
  knopf(`§cAnklage erheben\n§8${fmt(GERICHT.kosten)}`, () => anklageErheben(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function fallMenue(p, nr) {
  const x = finde(nr);
  if (!x) return;
  const f = new ActionFormData().title(`§5Fall #${nr}`).body(`${beschreibung(x)}\n§fStand: ${STATUS[x.status]}`);
  const knoepfe = [];
  const knopf = (text, tun) => {
    f.button(text);
    knoepfe.push(tun);
  };
  if (darfBearbeiten(p, x)) {
    if (x.status === "neu" || x.status === "termin") {
      knopf(x.status === "neu" ? "§2Termin festlegen" : "§2Termin ändern", () => terminFestlegen(p, nr));
      knopf("§cAnklage ablehnen", () => ablehnen(p, nr));
    }
    if (x.status === "vorschlag" && zustimmender(x, x.richter?.id)?.id === p.id) knopf("§6Urteil prüfen", () => zustimmen(p, nr));
    if (x.status === "laeuft" || x.status === "vorschlag") knopf("§eVerhandlung vertagen", () => vertagen(p, nr));
  }
  knopf("§7« Zurück", () => gerichtMenue(p));
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function terminFestlegen(p, nr) {
  const alt = finde(nr)?.termin;
  const m = new ModalFormData()
    .title(`§5Termin für Fall #${nr}`)
    .textField("Ort", "z. B. Rathaus, x 120 z -340", { defaultValue: alt?.ort ?? "" })
    .textField("Zeit", "z. B. Samstag 15 Uhr", { defaultValue: alt?.zeit ?? "" })
    .textField("Hinweis an alle (freiwillig)", "z. B. Beweise mitbringen", { defaultValue: alt?.info ?? "" })
    .submitButton("Termin festlegen");
  const r = await zeige(m, p);
  if (!r || r.canceled) return;
  const [ort, zeit, info] = [0, 1, 2].map((i) => saubererText(r.formValues?.[i], 100));
  if (!ort || !zeit) return fehler(p, "Ort und Zeit müssen ausgefüllt sein.");
  const f = aendere(nr, ["neu", "termin"], (x) => {
    x.status = "termin";
    x.termin = { ort, zeit, info: info || undefined, von: p.name };
  });
  if (!f) return fehler(p, "Dieser Fall wurde inzwischen anders bearbeitet.");
  const text = `§e${alt ? "Neuer Termin" : "Gerichtsverhandlung"} – Fall #${nr}\n${beschreibung(f)}`;
  for (const x of [f.von, ...f.gegen]) hinweis(x.id, text, G);
  for (const x of world.getAllPlayers()) if (amtlich(x) && !istPartei(x, f)) x.sendMessage(`${G} ${text}`);
}

async function ablehnen(p, nr) {
  const m = new ModalFormData()
    .title(`§cFall #${nr} ablehnen`)
    .textField("Grund (freiwillig)", "z. B. keine Beweise", { defaultValue: "" })
    .submitButton("Ablehnen");
  const r = await zeige(m, p);
  if (!r || r.canceled) return;
  const grund = saubererText(r.formValues?.[0], 150);
  let hatteTermin = false;
  const f = aendere(nr, ["neu", "termin"], (x) => {
    hatteTermin = x.status === "termin";
    x.status = "abgelehnt";
  });
  if (!f) return fehler(p, "Dieser Fall wurde inzwischen anders bearbeitet.");
  const text = `§cAnklage #${nr} gegen ${namen(f.gegen)} wurde abgelehnt${grund ? `: „${grund}“` : "."}`;
  hinweis(f.von.id, text, G);
  if (hatteTermin) for (const x of f.gegen) hinweis(x.id, text, G); // sie wussten schon vom Termin
  if (p.id !== f.von.id) p.sendMessage(`${G} §7Fall #${nr} abgelehnt.`);
}

// ---------- Verhandlung ----------

async function eroeffnen(p) {
  if (!istRichter(p)) return fehler(p, "Nur ein Richter kann eine Verhandlung eröffnen.");
  const liste = laden().liste;
  if (liste.some((f) => (f.status === "laeuft" || f.status === "vorschlag") && f.richter?.id === p.id)) {
    return fehler(p, "Du führst schon eine Verhandlung. Beende sie zuerst: /gericht beenden");
  }
  const bereit = liste.filter((f) => f.status === "termin" && !istPartei(p, f));
  if (bereit.length === 0) return fehler(p, "Es gibt keinen Fall mit Termin, den du verhandeln kannst. Termine legst du mit /gericht fest.");
  let f = bereit[0];
  if (bereit.length > 1) {
    const form = new ActionFormData().title("§5Verhandlung eröffnen").body("Welcher Fall?");
    for (const x of bereit) form.button(`#${x.nr} ${x.von.name} gegen ${namen(x.gegen)}\n§8${x.termin.zeit}`);
    const r = await zeige(form, p);
    if (!r || r.canceled || r.selection === undefined) return;
    f = bereit[r.selection];
  }
  const fehlend = [f.von, ...f.gegen].filter((x) => !onlineSpieler(x.id));
  const op = zustimmender(f, p.id);
  if (fehlend.length > 0 || !op) {
    const wer = [...fehlend.map((x) => x.name), ...(op ? [] : ["ein Operator (nicht der Richter selbst)"])];
    return fehler(p, `Die Verhandlung geht nur, wenn alle da sind. Es fehlt: ${wer.join(", ")}.`);
  }
  const neu = aendere(f.nr, ["termin"], (x) => {
    x.status = "laeuft";
    x.richter = ref(p);
  });
  if (!neu) return fehler(p, "Dieser Fall wurde inzwischen anders bearbeitet.");
  anAlle(`§6§lDie Verhandlung #${f.nr} ist eröffnet!§r\n${beschreibung(neu)}\n§fRichter: §e${p.name}§f · Operator: §e${op.name}`);
  p.sendMessage(`${G} §7Zum Schluss: §e/gericht beenden`);
}

function beenden(p) {
  if (!istRichter(p)) return fehler(p, "Nur ein Richter kann eine Verhandlung beenden.");
  const f = laden().liste.find((x) => (x.status === "laeuft" || x.status === "vorschlag") && x.richter?.id === p.id);
  if (!f) return fehler(p, "Du führst gerade keine Verhandlung.");
  if (f.status === "vorschlag") return vorlegen(p, f.nr);
  zustimmender(f, p.id)?.sendMessage(`${G} §eDer Richter ${p.name} fällt gerade das Urteil in Fall #${f.nr}. Gleich musst du zustimmen.`);
  return urteilMenue(p, f.nr);
}

function vertagen(p, nr) {
  const f = aendere(nr, ["laeuft", "vorschlag"], (x) => {
    x.status = "termin";
    delete x.urteil;
    delete x.richter;
  });
  if (!f) return fehler(p, "Dieser Fall wurde inzwischen anders bearbeitet.");
  anAlle(`§eDie Verhandlung #${nr} wurde vertagt.`);
  p.sendMessage(`${G} §7Einen neuen Termin legst du mit §e/gericht§7 fest.`);
}

// ---------- Urteil ----------

async function urteilMenue(p, nr) {
  const x = finde(nr);
  if (x?.status !== "laeuft") return;
  const f = new ActionFormData()
    .title(`§5Urteil in Fall #${nr}`)
    .body(`${beschreibung(x)}\n\n§7Ein Operator muss dem Urteil zustimmen.`)
    .button(`§2Recht für den Angeklagten\n§8${fmt(GERICHT.entschaedigung)} Entschädigung vom Ankläger`)
    .button("§eRecht für den Ankläger:\nVerwarnung")
    .button("§cRecht für den Ankläger:\nStrafe")
    .button("§7Ohne Urteil vertagen");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return p.sendMessage(`${G} §7Noch kein Urteil. Weiter mit §e/gericht beenden`);
  if (r.selection === 3) return vertagen(p, nr);
  const art = ["freispruch", "verwarnung", "strafe"][r.selection];

  const m = new ModalFormData().title("§5Urteil").textField("Begründung (freiwillig)", "", { defaultValue: "" });
  if (art === "strafe") {
    m.textField("Geldstrafe in $ (leer = keine)", "z. B. 5000", { defaultValue: "" })
      .textField(`Gefängnis in Minecraft-Tagen, 1–${GERICHT.maxHaft} (leer = keins)\n§7Ein Tag = ${TAG_MINUTEN} Minuten echte Zeit, 72 Tage = 1 echter Tag. Läuft auch offline.§r${gefaengnisBereit() ? "" : "\n§cGeht noch nicht: Ein Operator muss erst /gefaengnis festlegen."}`, "z. B. 10", { defaultValue: "" })
      .textField(`Sperre in Minuten, 1–${GERICHT.maxSperre} (leer = keine)\n§7Kein Teleportieren, kein Geldsystem`, "z. B. 30", { defaultValue: "" })
      .textField(`Exil in Minuten, 1–${GERICHT.maxExil} (leer = keins)\n§7Weit weg von zu Hause, dazu die Sperre`, "z. B. 30", { defaultValue: "" })
      .toggle("Besitz pfänden (wertvolle Items im Inventar)", { defaultValue: false })
      .textField("Eigene Entscheidung (leer = keine)", "z. B. Haus wieder aufbauen", { defaultValue: "" });
  }
  m.submitButton("Dem Operator vorlegen");
  const rm = await zeige(m, p);
  if (!rm || rm.canceled) return urteilMenue(p, nr);
  const w = rm.formValues ?? [];
  const urteil = { art, grund: saubererText(w[0], 200) };
  if (art === "strafe") {
    const zahl = (v) => (String(v ?? "").trim() === "" ? 0 : Number(String(v).replace(/[.\s$]/g, "")));
    urteil.geld = zahl(w[1]);
    urteil.tage = zahl(w[2]);
    urteil.sperre = zahl(w[3]);
    urteil.exil = zahl(w[4]);
    urteil.pfand = w[5] === true;
    urteil.eigene = saubererText(w[6], 200);
    const nochmal = (text) => {
      fehler(p, text);
      return urteilMenue(p, nr);
    };
    if (!(Number.isInteger(urteil.geld) && urteil.geld >= 0 && urteil.geld <= 2000000000)) return nochmal("Die Geldstrafe muss eine ganze Zahl sein.");
    if (!(Number.isInteger(urteil.tage) && urteil.tage >= 0 && urteil.tage <= GERICHT.maxHaft)) return nochmal(`Gefängnis: 1 bis ${GERICHT.maxHaft} Minecraft-Tage.`);
    if (urteil.tage > 0 && !gefaengnisBereit()) return nochmal("Es gibt noch kein Gefängnis. Ein Operator legt es mit /gefaengnis fest.");
    if (!(Number.isInteger(urteil.sperre) && urteil.sperre >= 0 && urteil.sperre <= GERICHT.maxSperre)) return nochmal(`Sperre: 1 bis ${GERICHT.maxSperre} Minuten.`);
    if (!(Number.isInteger(urteil.exil) && urteil.exil >= 0 && urteil.exil <= GERICHT.maxExil)) return nochmal(`Exil: 1 bis ${GERICHT.maxExil} Minuten.`);
    if (urteil.tage > 0 && urteil.exil > 0) return nochmal("Gefängnis und Exil gehen nicht zusammen.");
    if (!urteil.geld && !urteil.tage && !urteil.sperre && !urteil.exil && !urteil.pfand && !urteil.eigene) return nochmal("Wähle mindestens eine Strafe.");
    if (urteil.tage > 0) {
      const q = new ActionFormData()
        .title("§5Gefängnis: so lange?")
        .body(`§e${hafttext(urteil)}§r\n\nDie Zeit läuft auch, wenn der Spieler offline ist. Operatoren können ihn jederzeit freilassen.`)
        .button("§2Ja, dem Operator vorlegen")
        .button("Ändern");
      const rq = await zeige(q, p);
      if (!rq || rq.canceled || rq.selection !== 0) return urteilMenue(p, nr);
    }
  }
  if (!aendere(nr, ["laeuft"], (y) => { y.status = "vorschlag"; y.urteil = urteil; })) return fehler(p, "Dieser Fall wurde inzwischen anders bearbeitet.");
  return vorlegen(p, nr);
}

function vorlegen(p, nr) {
  const f = finde(nr);
  const op = zustimmender(f, p.id);
  if (!op) return p.sendMessage(`${G} §eEs ist kein Operator da, der zustimmen kann. Das Urteil bleibt gespeichert – später noch einmal §f/gericht beenden§e.`);
  p.sendMessage(`${G} §7Das Urteil liegt jetzt bei ${op.name}.`);
  return zustimmen(op, nr);
}

/** Haft mit echter Zeit. Urteile von vor 2.3.0 haben `haft` in Minuten. */
const haftMinuten = (u) => (u.tage ? u.tage * TAG_MINUTEN : (u.haft ?? 0));
const hafttext = (u) => `${u.tage ? `${String(u.tage).replace(/\B(?=(\d{3})+$)/g, ".")} Minecraft-Tage = ` : ""}${dauer(haftMinuten(u))} echte Zeit`;

function urteilText(u) {
  const zeilen = [];
  if (u.art === "freispruch") zeilen.push(`§2Recht für den Angeklagten§f – ${fmt(GERICHT.entschaedigung)} Entschädigung vom Ankläger`);
  if (u.art === "verwarnung") zeilen.push("§eRecht für den Ankläger§f – Verwarnung");
  if (u.art === "strafe") {
    zeilen.push("§cRecht für den Ankläger§f – Strafe:");
    if (u.geld) zeilen.push(`§f- Geldstrafe: ${fmt(u.geld)}`);
    if (haftMinuten(u)) zeilen.push(`§f- Gefängnis: ${hafttext(u)}`);
    if (u.sperre) zeilen.push(`§f- Sperre: ${u.sperre} Minuten ohne Teleportieren und Geldsystem`);
    if (u.exil) zeilen.push(`§f- Exil: ${u.exil} Minuten`);
    if (u.pfand) zeilen.push("§f- Pfändung der wertvollen Items");
    if (u.eigene) zeilen.push(`§f- ${u.eigene}`);
  }
  if (u.grund) zeilen.push(`§7Begründung: „${u.grund}“`);
  return zeilen.join("\n");
}

async function zustimmen(op, nr) {
  const x = finde(nr);
  if (x?.status !== "vorschlag") return;
  const vorgelegt = JSON.stringify(x.urteil);
  const f = new ActionFormData()
    .title(`§5Urteil in Fall #${nr}`)
    .body(`${beschreibung(x)}\n\n§fDer Richter ${x.richter.name} schlägt vor:\n${urteilText(x.urteil)}${x.gegen.length > 1 && x.urteil.art !== "freispruch" ? "\n§7(gilt für jeden Angeklagten)" : ""}`)
    .button("§2Zustimmen")
    .button("§cAblehnen (Richter entscheidet neu)");
  const r = await zeige(f, op);
  if (!r || r.canceled || r.selection === undefined) {
    if (op.isValid) op.sendMessage(`${G} §eDas Urteil in Fall #${nr} wartet auf dich: §6/gericht`);
    return;
  }
  const passt = (y) => JSON.stringify(y?.urteil) === vorgelegt;
  if (!istOperator(op) || !passt(finde(nr))) return fehler(op, "Das Urteil hat sich inzwischen geändert.");
  if (r.selection === 1) {
    if (!aendere(nr, ["vorschlag"], (y) => { y.status = "laeuft"; delete y.urteil; })) return;
    const richter = onlineSpieler(x.richter.id);
    richter?.sendMessage(`${G} §c${op.name} stimmt nicht zu. Bitte entscheide neu.`);
    if (richter) return urteilMenue(richter, nr);
    return;
  }
  const fertig = aendere(nr, ["vorschlag"], (y) => { y.status = "fertig"; });
  if (fertig) vollstrecken(fertig, op);
}

function vollstrecken(f, op) {
  const u = f.urteil;
  anAlle(`§6§lUrteil in Fall #${f.nr}§r §f(${f.von.name} gegen ${namen(f.gegen)})\n${urteilText(u)}\n§7Richter: ${f.richter.name} · Operator: ${op.name}`);
  for (const a of f.gegen) {
    if (u.art === "freispruch") {
      const b = geldEinziehen(f.von, GERICHT.entschaedigung);
      if (b > 0) gutschreiben(a, b);
      hinweis(a.id, `§aFall #${f.nr}: Du hast recht bekommen und ${fmt(b)} Entschädigung.`, G);
      hinweis(f.von.id, `§cFall #${f.nr}: ${fmt(b)} Entschädigung an ${a.name} gezahlt.`, G);
    } else if (u.art === "verwarnung") {
      hinweis(a.id, `§eFall #${f.nr}: Du bist verwarnt.${u.grund ? ` „${u.grund}“` : ""}`, G);
    } else {
      if (u.geld) {
        const b = geldEinziehen(a, u.geld);
        setzeKasse(kasse() + b);
        hinweis(a.id, `§cFall #${f.nr}: Geldstrafe ${fmt(u.geld)}, eingezogen ${fmt(b)}.`, G);
      }
      if (u.pfand) {
        const p = onlineSpieler(a.id);
        if (p) pfaenden(p, f.nr);
        else {
          const m = ladeJson(world, K_PFAND);
          m[a.id] = f.nr;
          speichereJson(world, K_PFAND, m);
        }
      }
      if (u.eigene) hinweis(a.id, `§cFall #${f.nr}: ${u.eigene}`, G);
      if (haftMinuten(u)) {
        hinweis(a.id, `§cFall #${f.nr}: Gefängnis, ${hafttext(u)}. Die Zeit läuft auch, während du offline bist.`, G);
        einsperren(a.id, a.name, haftMinuten(u));
      }
      if (u.sperre) {
        hinweis(a.id, `§cFall #${f.nr}: ${u.sperre} Minuten Sperre für Teleportieren und Geldsystem. Die Zeit läuft nur, während du online bist.`, G);
        sperren(a.id, a.name, u.sperre);
      }
      if (u.exil) {
        hinweis(a.id, `§cFall #${f.nr}: ${u.exil} Minuten Exil. Die Zeit läuft nur, während du online bist.`, G);
        verbannen(a.id, a.name, u.exil);
      }
    }
  }
}

function pfaenden(p, nr) {
  const wert = pfaendeItems(p);
  setzeKasse(kasse() + wert);
  p.sendMessage(`${G} §cFall #${nr}: Items im Wert von ${fmt(wert)} gepfändet.`);
}

// ---------- Einloggen ----------

export function gerichtLogin(p) {
  const m = ladeJson(world, K_PFAND);
  if (m[p.id]) {
    const nr = m[p.id];
    delete m[p.id];
    speichereJson(world, K_PFAND, m);
    pfaenden(p, nr);
  }
  const offen = laden().liste.filter(istOffen);
  const termine = offen.filter((f) => f.status === "termin" && istPartei(p, f));
  for (const f of termine) p.sendMessage(`${G} §eDein Gerichtstermin (Fall #${f.nr}): §b${f.termin.zeit}§e, Ort: §b${f.termin.ort}`);
  if (!amtlich(p)) return;
  const neu = offen.filter((f) => f.status === "neu" && !istAngeklagt(p, f)).length;
  const warten = offen.filter((f) => f.status === "vorschlag").length;
  if (neu + warten > 0) {
    system.runTimeout(() => {
      if (p.isValid) p.sendMessage(`${G} §e${neu} neue Anklage(n), ${warten} Urteil(e) ohne Zustimmung – §6/gericht`);
    }, 60);
  }
}

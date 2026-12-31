// Clans: Jeder kann bis zu CLANS.gruenden gründen und in höchstens CLANS.mitglied Mitglied sein. Neben dem Namen steht der
// Clan, den der Spieler auswählt. Dazu gibt es ein Clankonto, eine Clantruhe (gruppentruhe.js) und Versammlungen mit Teleport.
//   Chef: einladen, entfernen, vom Clankonto abheben, Chef weitergeben, auflösen · alle Mitglieder: einzahlen, Truhe, Versammlung
//
// Speicher (Welt): geld:clans { nr, clans: { <nr>: { name, gruender, chef, mit: [ID], ein: [ID], kasse } } }, geld:clanWahl { <ID>: nr }

import { system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { CLANS } from "./config.js";
import { hinweis } from "./bank.js";
import { istGefangen } from "./gefaengnis.js";
import { clantruheAnlegen, clantruheAufloesen, truheMenue } from "./gruppentruhe.js";
import { abbuchen, bekannteSpieler, buchen, fehler, fmt, geldGesperrt, ladeJson, onlineSpieler, saubererText, speichereJson, stand, TAG_SPERRE_TP, zeige } from "./konto.js";

const K_CLANS = "geld:clans";
const K_WAHL = "geld:clanWahl";
const B = "§3[Clan]§f";

let speicher;
const daten = () => (speicher ??= ladeJson(world, K_CLANS, { nr: 0, clans: {} }));
const sichern = () => speichereJson(world, K_CLANS, daten());
let wahlen;
const wahl = () => (wahlen ??= ladeJson(world, K_WAHL));
const clan = (nr) => daten().clans[nr];
const alle = () => Object.entries(daten().clans);
const meine = (id) => alle().filter(([, c]) => c.mit.includes(id));
const versammlungen = new Map(); // Clan-Nr. → { ort, dim, von, bis }

export const istImClan = (id, nr) => clan(nr)?.mit.includes(id) === true;

/** Text hinter dem Namen, z. B. „ §3[Drachen]“. */
export function clanKuerzel(p) {
  const nr = wahl()[p.id];
  return nr !== undefined && istImClan(p.id, nr) ? ` §3[${clan(nr).name}]` : "";
}
function waehle(id, nr) {
  if (nr === undefined) delete wahl()[id];
  else wahl()[id] = nr;
  speichereJson(world, K_WAHL, wahl());
}

const nameVon = (id) => onlineSpieler(id)?.name ?? bekannteSpieler().find((x) => x.id === id)?.name ?? "?";
function anClan(nr, text, ausser) {
  for (const id of clan(nr)?.mit ?? []) if (id !== ausser) onlineSpieler(id)?.sendMessage(`§3[${clan(nr).name}]§f ${text}`);
}

/** Knopf-Menü: eintraege = [[Text, Funktion]] */
async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}
const sicher = (p, text, ja, tun, zurueck) => menue(p, "Sicher?", text, [[ja, tun], ["Abbrechen", zurueck]]);

// ---------- Übersicht ----------

export async function clanMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const liste = meine(p.id);
  const gegruendet = alle().filter(([, c]) => c.gruender === p.id).length;
  /** @type {[string, () => any][]} */
  const e = [];
  for (const [nr, c] of alle().filter(([, x]) => x.ein.includes(p.id))) e.push([`§eEinladung: ${c.name}\n§8von ${nameVon(c.chef)}`, () => einladungMenue(p, nr)]);
  for (const [nr, c] of liste) e.push([`§3${c.name}${versammlungLaeuft(nr) ? " §c(Versammlung!)" : ""}\n§8${c.mit.length} Mitglieder${c.chef === p.id ? ", du bist Chef" : ""}`, () => einMenue(p, nr)]);
  if (gegruendet < CLANS.gruenden && liste.length < CLANS.mitglied) e.push(["§2Clan gründen", () => gruenden(p)]);
  if (liste.length > 0) e.push(["Welcher Clan steht neben meinem Namen?", () => anzeigeMenue(p)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  if (e.length === 0) return fehler(p, "Hier gibt es gerade nichts für dich.");
  return menue(p, "§3Clans", `Du bist in ${liste.length} von höchstens ${CLANS.mitglied} Clans und hast ${gegruendet} von ${CLANS.gruenden} gegründet.`, e);
}

async function gruenden(p) {
  const f = new ModalFormData().title("Clan gründen").textField(`Name (${CLANS.nameMin} bis ${CLANS.nameMax} Zeichen)`, "z. B. Drachen").submitButton("Gründen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const name = saubererText(r.formValues[0], 100).replace(/[§[\]|]/g, "");
  if (name.length < CLANS.nameMin || name.length > CLANS.nameMax) return fehler(p, `Der Name muss ${CLANS.nameMin} bis ${CLANS.nameMax} Zeichen haben.`);
  if (alle().some(([, c]) => c.name.toLowerCase() === name.toLowerCase())) return fehler(p, "Diesen Clan gibt es schon.");
  if (alle().filter(([, c]) => c.gruender === p.id).length >= CLANS.gruenden || meine(p.id).length >= CLANS.mitglied) return fehler(p, "Du hast schon genug Clans.");
  const nr = String(++daten().nr);
  daten().clans[nr] = { name, gruender: p.id, chef: p.id, mit: [p.id], ein: [], kasse: 0 };
  sichern();
  clantruheAnlegen(nr, name);
  if (clanKuerzel(p) === "") waehle(p.id, nr);
  for (const s of world.getAllPlayers()) s.sendMessage(`§3${p.name} hat den Clan „${name}“ gegründet!`);
  return einMenue(p, nr);
}

async function anzeigeMenue(p) {
  const jetzt = clanKuerzel(p);
  return menue(p, "Neben dem Namen", `Jetzt: ${jetzt || "§7kein Clan"}`, [
    ...meine(p.id).map(([nr, c]) => /** @type {[string, () => any]} */ ([`§3${c.name}`, () => (waehle(p.id, nr), p.sendMessage(`${B} Neben deinem Namen steht gleich §3${c.name}§f.`))])),
    ["Keinen anzeigen", () => (waehle(p.id, undefined), p.sendMessage(`${B} Neben deinem Namen steht gleich kein Clan mehr.`))],
  ]);
}

function einladungMenue(p, nr) {
  return menue(p, `Einladung: ${clan(nr).name}`, `Möchtest du dem Clan §3${clan(nr).name}§r beitreten?`, [
    ["§2Beitreten", () => {
      const c = clan(nr);
      if (!c?.ein.includes(p.id)) return fehler(p, "Die Einladung gilt nicht mehr.");
      if (meine(p.id).length >= CLANS.mitglied) return fehler(p, `Du bist schon in ${CLANS.mitglied} Clans. Tritt erst aus einem aus.`);
      c.ein = c.ein.filter((x) => x !== p.id);
      c.mit.push(p.id);
      sichern();
      if (clanKuerzel(p) === "") waehle(p.id, nr);
      anClan(nr, `§a${p.name} ist jetzt dabei!`);
      return einMenue(p, nr);
    }],
    ["§cAblehnen", () => {
      const c = clan(nr);
      if (!c) return;
      c.ein = c.ein.filter((x) => x !== p.id);
      sichern();
    }],
  ]);
}

// ---------- Ein Clan ----------

/** Der Clan, wenn der Spieler (noch) Mitglied bzw. Chef ist. Menüs können lange offen sein. */
function pruefe(p, nr, chef = false) {
  const c = clan(nr);
  if (!c?.mit.includes(p.id)) return void fehler(p, "Du bist nicht mehr in diesem Clan.");
  if (chef && c.chef !== p.id) return void fehler(p, "Das darf nur der Chef.");
  return c;
}

function einMenue(p, nr) {
  const c = pruefe(p, nr);
  if (!c) return undefined;
  const v = versammlungLaeuft(nr);
  const chef = c.chef === p.id;
  /** @type {[string, () => any][]} */
  const e = [];
  if (v) e.push([`§cZur Versammlung von ${v.von}`, () => zurVersammlung(p, nr)]);
  e.push(["§2Einzahlen", () => geld(p, nr, true)]);
  if (chef) e.push(["§6Abheben", () => geld(p, nr, false)]);
  e.push(["§5Clantruhe", () => truheMenue(p, `clan:${nr}`)]);
  e.push(["Versammlung hier einberufen", () => einberufen(p, nr)]);
  if (chef) e.push(["Spieler einladen", () => einladen(p, nr)]);
  if (chef && c.mit.length > 1) e.push(["Mitglied entfernen", () => mitglied(p, nr, false)], ["Chef weitergeben", () => mitglied(p, nr, true)]);
  if (chef) e.push(["§cClan auflösen", () => sicher(p, `„${c.name}“ wirklich auflösen? Das lässt sich nicht rückgängig machen.`, "§cAuflösen", () => aufloesen(p, nr), () => einMenue(p, nr))]);
  else e.push(["§cAustreten", () => sicher(p, `Aus „${c.name}“ austreten?`, "§cAustreten", () => austreten(p, nr), () => einMenue(p, nr))]);
  e.push(["§7« Zurück", () => clanMenue(p)]);
  return menue(p, `§3${c.name}`, `Clankonto: §a${fmt(c.kasse)}§r\nChef: ${nameVon(c.chef)}\nMitglieder: ${c.mit.map((id) => `${onlineSpieler(id) ? "§a" : "§7"}${nameVon(id)}§r`).join(", ")}`, e);
}

async function geld(p, nr, ein) {
  const c0 = pruefe(p, nr, !ein);
  if (!c0) return undefined;
  const f = new ModalFormData()
    .title(ein ? "Einzahlen" : "Abheben")
    .textField(`Betrag in $ (${ein ? `du hast ${fmt(stand(p))}` : `im Clankonto ${fmt(c0.kasse)}`})`, "100")
    .submitButton(ein ? "Einzahlen" : "Abheben");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const n = Number(String(r.formValues[0] ?? "").replace(/[.\s$]/g, ""));
  if (!Number.isInteger(n) || n < 1) return fehler(p, "Bitte eine ganze Zahl ab 1.");
  const c = pruefe(p, nr, !ein);
  if (!c) return undefined;
  if (ein) {
    if (!abbuchen(p, n)) return fehler(p, `Zu wenig Geld: du hast ${fmt(stand(p))}.`);
    c.kasse += n;
  } else {
    if (c.kasse < n) return fehler(p, `Im Clankonto sind nur ${fmt(c.kasse)}.`);
    c.kasse -= n;
    buchen(p, n);
  }
  sichern();
  anClan(nr, `${p.name} hat §e${fmt(n)}§f ${ein ? "eingezahlt" : "abgehoben"}. Clankonto: §a${fmt(c.kasse)}`);
  return einMenue(p, nr);
}

async function einladen(p, nr) {
  const c = pruefe(p, nr, true);
  if (!c) return undefined;
  const wer = bekannteSpieler().filter((x) => !c.mit.includes(x.id) && !c.ein.includes(x.id));
  if (wer.length === 0) return fehler(p, "Es gibt niemanden mehr, den du einladen kannst.");
  return menue(p, "Wen einladen?", "Die Einladung geht auch, wenn der Spieler offline ist.", [
    ...wer.map((x) => /** @type {[string, () => any]} */ ([x.name, () => {
      const c2 = pruefe(p, nr, true);
      if (!c2 || c2.mit.includes(x.id) || c2.ein.includes(x.id)) return;
      c2.ein.push(x.id);
      sichern();
      hinweis(x.id, `${p.name} lädt dich in den Clan §3${c2.name}§f ein. Antworten mit §e/clan`, B);
      p.sendMessage(`${B} ${x.name} ist eingeladen.`);
    }])),
    ["§7« Zurück", () => einMenue(p, nr)],
  ]);
}

/** Mitglied entfernen oder zum Chef machen. */
function mitglied(p, nr, alsChef) {
  const c = pruefe(p, nr, true);
  if (!c) return undefined;
  return menue(p, alsChef ? "Wer wird Chef?" : "Wen entfernen?", alsChef ? "Du bleibst Mitglied." : "Der Spieler verliert den Zugriff auf Clantruhe und Clankonto.", [
    ...c.mit.filter((id) => id !== p.id).map((id) => /** @type {[string, () => any]} */ ([nameVon(id), () => {
      const c2 = pruefe(p, nr, true);
      if (!c2?.mit.includes(id)) return;
      if (alsChef) c2.chef = id;
      else c2.mit = c2.mit.filter((x) => x !== id);
      sichern();
      anClan(nr, alsChef ? `§e${nameVon(id)} ist jetzt Chef.` : `§e${nameVon(id)} ist nicht mehr dabei.`);
      if (!alsChef) hinweis(id, `Du bist nicht mehr im Clan §3${c2.name}§f.`, B);
    }])),
    ["§7« Zurück", () => einMenue(p, nr)],
  ]);
}

function austreten(p, nr) {
  const c = pruefe(p, nr);
  if (!c) return undefined;
  if (c.chef === p.id) return fehler(p, "Gib erst den Chef weiter.");
  c.mit = c.mit.filter((x) => x !== p.id);
  sichern();
  anClan(nr, `§e${p.name} ist ausgetreten.`);
  p.sendMessage(`${B} Du bist aus „${c.name}“ ausgetreten.`);
}

function aufloesen(p, nr) {
  const c = pruefe(p, nr, true);
  if (!c) return undefined;
  if (!clantruheAufloesen(nr)) return fehler(p, "Räumt erst die Clantruhe leer.");
  if (c.kasse > 0) buchen(p, c.kasse);
  anClan(nr, `§eDer Clan ist aufgelöst.${c.kasse > 0 ? ` Das Clankonto (${fmt(c.kasse)}) geht an ${p.name}.` : ""}`);
  delete daten().clans[nr];
  versammlungen.delete(nr);
  sichern();
}

// ---------- Versammlung ----------

function versammlungLaeuft(nr) {
  const v = versammlungen.get(nr);
  if (v && v.bis > Date.now()) return v;
  versammlungen.delete(nr);
  return undefined;
}

function einberufen(p, nr) {
  const c = pruefe(p, nr);
  if (!c) return;
  if (istGefangen(p)) return fehler(p, "Im Gefängnis geht das nicht.");
  versammlungen.set(nr, { ort: { ...p.location }, dim: p.dimension.id, von: p.name, bis: Date.now() + CLANS.versammlungMinuten * 60000 });
  p.sendMessage(`${B} Versammlung hier einberufen. Mitglieder können ${CLANS.versammlungMinuten} Minuten lang zu diesem Ort kommen.`);
  for (const id of c.mit) {
    const m = onlineSpieler(id);
    if (!m || id === p.id) continue;
    m.playSound("random.orb");
    void menue(m, `§3Versammlung: ${c.name}`, `${p.name} ruft den Clan zusammen. Kommst du?`, [
      ["§2Hinteleportieren", () => zurVersammlung(m, nr)],
      ["Später\n§8geht auch über /clan", () => undefined],
    ]);
  }
}

function zurVersammlung(p, nr) {
  if (!pruefe(p, nr)) return;
  const v = versammlungLaeuft(nr);
  if (!v) return fehler(p, "Die Versammlung ist vorbei.");
  if (istGefangen(p)) return fehler(p, "Im Gefängnis geht das nicht.");
  if (p.hasTag(TAG_SPERRE_TP)) return fehler(p, "Das Teleportieren ist dir gerade gesperrt.");
  p.teleport(v.ort, { dimension: world.getDimension(v.dim) });
  anClan(nr, `§a${p.name} ist zur Versammlung gekommen.`);
}

export function clanLogin(p) {
  for (const [nr, c] of meine(p.id)) if (versammlungLaeuft(nr)) system.runTimeout(() => p.isValid && p.sendMessage(`§3[${c.name}]§f Gerade läuft eine Versammlung: §e/clan`), 60);
}

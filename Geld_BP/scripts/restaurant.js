// Restaurants: Wer den Beruf Restaurantbetreiber kauft, führt ein Lokal. Er legt den Eingang fest, wählt Speisen und Preise und
// kauft Gerichte für RESTAURANT.einkauf ein. Einkauf und Einnahmen laufen über die Restaurantkasse; Mitarbeiter dürfen
// nur nachfüllen. Gäste bestellen auf einem Sitzkissen des Lokals oder über Shop → Lokale (mit Teleport).
// Das Gesundheitsamt (Amt) und Operatoren schließen Lokale mit Grund und Dauer und stellen Absperrband auf.
//
// Speicher (Welt): geld:lokal:<Besitzer-ID> { name, chef: { id, sb, name }, ort: { x, y, z, dim }, mit: [ID], kasse,
//                  karte: { <Gericht>: { preis, n } }, zu: { bis, grund, von } } · Sitzkissen (Wesen): geld:lokal, geld:besitzer

import { system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ESSEN, RESTAURANT } from "./config.js";
import { hinweis } from "./bank.js";
import { darfBauen, verboten } from "./bereiche.js";
import { gewerbeVon, istGesundheitsamt } from "./berufe.js";
import { gibGericht } from "./essen.js";
import { istGefangen } from "./gefaengnis.js";
import { abbuchen, bekannteSpieler, buchen, entferne, fehler, fmt, geldGesperrt, gibItems, inventar, istOperator, ladeJson, onlineSpieler, ref, saubererText, speichereJson, stand, TAG_SPERRE_TP, zeige } from "./konto.js";

export const KOCHLOEFFEL = "geld:kochloeffel";
const KISSEN = "geld:sitzkissen";
const BAND = "geld:absperrband";
const K_LOKAL = "geld:lokal:";
const B = "§e[Restaurant]§f";

const GAENGE = [["vorspeise", "Vorspeise"], ["hauptgericht", "Hauptgericht"], ["nachspeise", "Nachspeise"]];
const gangVon = (g) => g.gang ?? "hauptgericht";
const gangName = (g) => GAENGE.find(([k]) => k === gangVon(g))[1];
// Speisekarte in der Reihenfolge Vorspeisen, Hauptgerichte, Nachspeisen
const gerichte = GAENGE.flatMap(([k]) => [...ESSEN.menues, ...ESSEN.nurRestaurant].filter((g) => gangVon(g) === k));
const lade = (id) => ladeJson(world, K_LOKAL + id, null);
const sichern = (id, l) => speichereJson(world, K_LOKAL + id, l);
const alle = () =>
  world
    .getDynamicPropertyIds()
    .filter((k) => k.startsWith(K_LOKAL))
    .map((k) => /** @type {[string, any]} */ ([k.slice(K_LOKAL.length), ladeJson(world, k, null)]))
    .filter(([, l]) => l)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
const istBetreiber = (p) => gewerbeVon(p) === "restaurant";
const darfNachfuellen = (p, id, l) => id === p.id || l.mit.includes(p.id);
const darfKontrollieren = (p) => istGesundheitsamt(p) || istOperator(p);
const geschlossen = (l) => (l.zu && l.zu.bis > Date.now() ? l.zu : undefined);
const ganzeZahl = (v) => Number(String(v ?? "").replace(/[.\s$]/g, "") || NaN);

function restzeit(bis) {
  const min = Math.ceil((bis - Date.now()) / 60000);
  if (min < 120) return `${min} Minuten`;
  return min < 2880 ? `${Math.ceil(min / 60)} Stunden` : `${Math.ceil(min / 1440)} Tage`;
}
const zuText = (z) => `§cVom Gesundheitsamt geschlossen, noch ${restzeit(z.bis)}.\nGrund: ${z.grund}§r`;

/** Knopf-Menü: eintraege = [[Text, Funktion, Bild?]] */
async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t, , bild] of eintraege) f.button(t, bild);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}

// ---------- Betreiber und Mitarbeiter ----------

/** /restaurant, Kochlöffel (schleichen) oder Shop: eigenes Lokal und die, in denen man arbeitet. */
export function restaurantMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const e = [];
  if (istBetreiber(p)) {
    const l = lade(p.id);
    e.push(l ? [`§6${l.name}\n§8dein Restaurant`, () => verwalten(p, p.id)] : ["§2Restaurant eröffnen", () => eroeffnen(p)]);
  }
  for (const [id, l] of alle()) if (l.mit.includes(p.id)) e.push([`${l.name}\n§8du arbeitest hier`, () => verwalten(p, id)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  if (e.length === (zurueck ? 1 : 0)) return fehler(p, "Du hast kein Restaurant. Den Beruf gibt es unter Shop → Kaufen → Berufe. Essen gehen: Shop → Lokale.");
  return menue(p, "§6Restaurant", "Welches Restaurant?", e);
}
/** Kochlöffel benutzen: zum eigenen Lokal, schleichen + benutzen = Menü. */
export function kochloeffelBenutzen(p) {
  if (p.isSneaking || !lade(p.id)?.ort) return restaurantMenue(p);
  return hin(p, p.id);
}
export const hatRestaurant = (p) => istBetreiber(p) || alle().some(([, l]) => l.mit.includes(p.id));

async function frageName(p, titel, alt) {
  const f = new ModalFormData().title(titel).textField("Name des Restaurants (höchstens 30 Zeichen)", "z. B. Zur goldenen Karotte", { defaultValue: alt }).submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const name = saubererText(r.formValues[0], 30);
  if (!name) return void fehler(p, "Das Restaurant braucht einen Namen.");
  return name;
}

async function eroeffnen(p) {
  const name = await frageName(p, "Restaurant eröffnen", "");
  if (!name || !istBetreiber(p) || lade(p.id)) return undefined;
  sichern(p.id, { name, chef: ref(p), ort: undefined, mit: [], kasse: 0, karte: {}, zu: undefined });
  p.sendMessage(`${B} §a„${name}“ ist gegründet!§f Als Nächstes: Eingang festlegen, Speisen wählen, Geld in die Kasse legen und einkaufen.`);
  return verwalten(p, p.id);
}

/** Lokal, wenn der Spieler (noch) darf. Menüs können lange offen sein. */
function pruefe(p, id, nurChef = false) {
  const l = lade(id);
  const ok = l && (id === p.id ? istBetreiber(p) : !nurChef && l.mit.includes(p.id));
  if (!ok) return void fehler(p, "Das darfst du hier nicht mehr.");
  return l;
}

function verwalten(p, id) {
  const l = pruefe(p, id);
  if (!l) return undefined;
  const chef = id === p.id;
  const z = geschlossen(l);
  const zeilen = [
    z ? `${zuText(z)}\n` : "",
    `Kasse: §a${fmt(l.kasse)}§r`,
    `Eingang: ${l.ort ? `${Math.floor(l.ort.x)} / ${Math.floor(l.ort.y)} / ${Math.floor(l.ort.z)}` : "§cfehlt noch, ohne ihn finden Gäste dich nicht§r"}`,
    `Speisen: ${Object.keys(l.karte).length || "§ckeine§r"}`,
    ...gerichte.filter((g) => l.karte[g.id]).map((g) => `§7- §r${g.name}: ${fmt(l.karte[g.id].preis)}, ${l.karte[g.id].n > 0 ? `noch ${l.karte[g.id].n}` : "§causverkauft§r"}`),
  ];
  const e = [["§2Gerichte einkaufen\n§8aus der Kasse, " + fmt(RESTAURANT.einkauf) + " pro Stück", () => einkaufen(p, id)]];
  if (l.ort) e.unshift(["§2Hinteleportieren", async () => hin(p, id)]);
  if (chef) {
    e.push(["Speisen auswählen", () => speisen(p)], ["Preise festlegen", () => preise(p)], ["Geld in die Kasse legen", () => kasseBuchen(p, true)], ["Geld aus der Kasse nehmen", () => kasseBuchen(p, false)]);
    e.push(["Eingang hier festlegen\n§8Gäste teleportieren sich hierher", () => eingang(p)], ["Mitarbeiter", () => mitarbeiter(p)], ["Umbenennen", () => umbenennen(p)]);
  }
  e.push(["§7« Zurück", async () => restaurantMenue(p)]);
  return menue(p, `§6${l.name}`, zeilen.filter(Boolean).join("\n"), e);
}

async function einkaufen(p, id) {
  const l0 = pruefe(p, id);
  if (!l0) return undefined;
  const da = gerichte.filter((g) => l0.karte[g.id]);
  if (da.length === 0) {
    fehler(p, "Erst muss der Betreiber Speisen auswählen.");
    return verwalten(p, id);
  }
  return menue(p, "Einkaufen", `Kasse: §a${fmt(l0.kasse)}§r\nJedes Gericht kostet ${fmt(RESTAURANT.einkauf)}.`, [
    ...da.map((g) => [`${g.name}\n§8noch ${l0.karte[g.id].n}`, () => einkaufMenge(p, id, g), `textures/${g.bild}`]),
    ["§7« Zurück", () => verwalten(p, id)],
  ]);
}

async function einkaufMenge(p, id, g) {
  const frei = (l) => Math.min(64, RESTAURANT.maxVorrat - (l.karte[g.id]?.n ?? 0), Math.floor(l.kasse / RESTAURANT.einkauf));
  const l0 = pruefe(p, id);
  if (!l0) return undefined;
  if (frei(l0) < 1) {
    fehler(p, l0.kasse < RESTAURANT.einkauf ? "In der Kasse ist zu wenig Geld." : `Mehr als ${RESTAURANT.maxVorrat} passen nicht ins Lager.`);
    return verwalten(p, id);
  }
  const f = new ModalFormData().title(g.name).slider(`Anzahl (je ${fmt(RESTAURANT.einkauf)})`, 1, Math.max(2, frei(l0)), { defaultValue: 1, valueStep: 1 }).submitButton("Einkaufen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return einkaufen(p, id);
  const l = pruefe(p, id);
  const n = Math.floor(Number(r.formValues[0]));
  if (!l?.karte[g.id] || !(n >= 1)) return undefined;
  if (n > frei(l)) return fehler(p, "Dafür reicht die Kasse oder das Lager nicht.");
  l.kasse -= n * RESTAURANT.einkauf;
  l.karte[g.id].n += n;
  sichern(id, l);
  p.sendMessage(`${B} §a${n}× ${g.name} eingekauft.§f Kasse: ${fmt(l.kasse)}`);
  if (id !== p.id) onlineSpieler(id)?.sendMessage(`${B} ${p.name} hat ${n}× ${g.name} für ${fmt(n * RESTAURANT.einkauf)} eingekauft.`);
  return einkaufen(p, id);
}

async function speisen(p) {
  const l0 = pruefe(p, p.id, true);
  if (!l0) return undefined;
  const f = new ModalFormData().title("Speisen auswählen");
  for (const g of gerichte) f.toggle(`${g.name} §8· ${gangName(g)}§r${l0.karte[g.id]?.n ? ` §8(noch ${l0.karte[g.id].n})` : ""}`, { defaultValue: l0.karte[g.id] !== undefined });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return verwalten(p, p.id);
  const l = pruefe(p, p.id, true);
  if (!l) return undefined;
  const behalten = [];
  gerichte.forEach((g, i) => {
    if (r.formValues[i] === true) l.karte[g.id] ??= { preis: RESTAURANT.startpreis, n: 0 };
    else if (l.karte[g.id]?.n > 0) behalten.push(g.name);
    else delete l.karte[g.id];
  });
  sichern(p.id, l);
  if (behalten.length) p.sendMessage(`${B} §eBleibt auf der Karte, bis der Vorrat verkauft ist: ${behalten.join(", ")}`);
  return verwalten(p, p.id);
}

async function preise(p) {
  const l0 = pruefe(p, p.id, true);
  if (!l0) return undefined;
  const da = gerichte.filter((g) => l0.karte[g.id]);
  if (da.length === 0) {
    fehler(p, "Wähle erst Speisen aus.");
    return verwalten(p, p.id);
  }
  const f = new ModalFormData().title("Preise festlegen");
  for (const g of da) f.textField(`${g.name} (1 bis ${RESTAURANT.maxPreis} $)`, "50", { defaultValue: String(l0.karte[g.id].preis) });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return verwalten(p, p.id);
  const l = pruefe(p, p.id, true);
  if (!l) return undefined;
  const falsch = [];
  da.forEach((g, i) => {
    const n = ganzeZahl(r.formValues[i]);
    if (!l.karte[g.id]) return;
    if (Number.isInteger(n) && n >= 1 && n <= RESTAURANT.maxPreis) l.karte[g.id].preis = n;
    else falsch.push(g.name);
  });
  sichern(p.id, l);
  if (falsch.length) fehler(p, `Nur 1 bis ${RESTAURANT.maxPreis} $ sind möglich. Nicht geändert: ${falsch.join(", ")}`);
  return verwalten(p, p.id);
}

async function kasseBuchen(p, ein) {
  const l0 = pruefe(p, p.id, true);
  if (!l0) return undefined;
  const f = new ModalFormData()
    .title(ein ? "In die Kasse legen" : "Aus der Kasse nehmen")
    .textField(`Betrag in $ (${ein ? `du hast ${fmt(stand(p))}` : `in der Kasse ${fmt(l0.kasse)}`})`, "100")
    .submitButton("OK");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return verwalten(p, p.id);
  const n = ganzeZahl(r.formValues[0]);
  if (!Number.isInteger(n) || n < 1) return fehler(p, "Bitte eine ganze Zahl ab 1.");
  const l = pruefe(p, p.id, true);
  if (!l) return undefined;
  if (ein) {
    if (!abbuchen(p, n)) return fehler(p, `Zu wenig Geld: du hast ${fmt(stand(p))}.`);
    l.kasse += n;
  } else {
    if (l.kasse < n) return fehler(p, `In der Kasse sind nur ${fmt(l.kasse)}.`);
    l.kasse -= n;
    buchen(p, n);
  }
  sichern(p.id, l);
  return verwalten(p, p.id);
}

function eingang(p) {
  const l = pruefe(p, p.id, true);
  if (!l) return undefined;
  const { x, y, z } = p.location;
  l.ort = { x, y, z, dim: p.dimension.id };
  sichern(p.id, l);
  p.sendMessage(`${B} §aEingang festgelegt.§f Sitzkissen, die du oder deine Mitarbeiter bis ${RESTAURANT.umkreis} Blöcke davon aufstellen, gehören zum Restaurant.`);
  return verwalten(p, p.id);
}

async function mitarbeiter(p) {
  const l0 = pruefe(p, p.id, true);
  if (!l0) return undefined;
  const andere = bekannteSpieler().filter((x) => x.id !== p.id);
  if (andere.length === 0) return fehler(p, "Es gibt noch keine anderen Spieler.");
  const f = new ModalFormData().title("Wer arbeitet hier?");
  for (const x of andere) f.toggle(x.name, { defaultValue: l0.mit.includes(x.id) });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return verwalten(p, p.id);
  const l = pruefe(p, p.id, true);
  if (!l) return undefined;
  const vorher = l.mit;
  l.mit = andere.filter((_, i) => r.formValues[i] === true).map((x) => x.id);
  sichern(p.id, l);
  for (const id of l.mit) if (!vorher.includes(id)) hinweis(id, `Du arbeitest jetzt bei „${l.name}“ und darfst Gerichte nachfüllen: §e/restaurant`, B);
  for (const id of vorher) if (!l.mit.includes(id)) hinweis(id, `Du arbeitest nicht mehr bei „${l.name}“.`, B);
  return verwalten(p, p.id);
}

async function umbenennen(p) {
  const l0 = pruefe(p, p.id, true);
  if (!l0) return undefined;
  const name = await frageName(p, "Umbenennen", l0.name);
  const l = name && pruefe(p, p.id, true);
  if (!l) return undefined;
  l.name = name;
  sichern(p.id, l);
  return verwalten(p, p.id);
}

/** Beim Wechsel des Berufs: Kasse auszahlen, Restaurant schließen. */
export function restaurantAufgeben(p) {
  const l = lade(p.id);
  if (!l) return;
  if (l.kasse > 0) buchen(p, l.kasse);
  sichern(p.id, undefined);
  p.sendMessage(`${B} „${l.name}“ ist geschlossen. Aus der Kasse bekommst du ${fmt(l.kasse)}.`);
}

// ---------- Gäste ----------

/** Shop → Lokale */
export function lokaleMenue(p, zurueck) {
  const liste = alle().filter(([, l]) => l.ort);
  const e = liste.map(([id, l]) => [`${l.name}\n${geschlossen(l) ? "§cgeschlossen" : `§8von ${l.chef.name}`}`, () => lokal(p, id, zurueck)]);
  if (darfKontrollieren(p)) e.push(["§cGesundheitsamt", () => amtMenue(p)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  if (e.length === 0) return fehler(p, "Es gibt noch kein Restaurant.");
  return menue(p, "Lokale", liste.length ? "Wohin möchtest du essen gehen?" : "Es gibt noch kein Restaurant.", e);
}
export const gibtLokale = (p) => darfKontrollieren(p) || alle().some(([, l]) => l.ort);

function kartenText(l) {
  const zeile = (g) => `§7- §r${g.name}: §2${fmt(l.karte[g.id].preis)}§r${l.karte[g.id].n > 0 ? "" : " §8(ausverkauft)§r"}`;
  const teile = GAENGE.map(([k, name]) => ({ name, da: gerichte.filter((g) => gangVon(g) === k && l.karte[g.id]) })).filter((x) => x.da.length > 0);
  return teile.map(({ name, da }) => `§6${name}§r\n${da.map(zeile).join("\n")}`).join("\n") || "§7Noch keine Speisen.§r";
}

function lokal(p, id, zurueck) {
  const l = lade(id);
  if (!l?.ort) return fehler(p, "Das Restaurant gibt es nicht mehr.");
  const z = geschlossen(l);
  const e = [];
  if (!z || darfNachfuellen(p, id, l)) e.push(["§2Hinteleportieren", () => hin(p, id)]);
  e.push(["§7« Zurück", () => lokaleMenue(p, zurueck)]);
  return menue(p, l.name, `Betreiber: ${l.chef.name}\n${z ? `${zuText(z)}\n` : ""}\n§lSpeisekarte§r\n${kartenText(l)}\n\n§7Bestellen kannst du auf einem Sitzkissen im Restaurant.`, e);
}

function hin(p, id) {
  const l = lade(id);
  if (!l?.ort) return fehler(p, "Das Restaurant gibt es nicht mehr.");
  const personal = darfNachfuellen(p, id, l); // darf auch hin, wenn das Gesundheitsamt geschlossen hat
  if (geschlossen(l) && !personal) return fehler(p, "Das Restaurant ist gerade geschlossen.");
  if (istGefangen(p)) return fehler(p, "Im Gefängnis geht das nicht.");
  if (p.hasTag(TAG_SPERRE_TP)) return fehler(p, "Das Teleportieren ist dir gerade gesperrt.");
  p.teleport({ x: l.ort.x, y: l.ort.y, z: l.ort.z }, { dimension: world.getDimension(l.ort.dim) });
  if (personal) return p.sendMessage(`${B} Du bist jetzt bei „${l.name}“.`);
  p.sendMessage(`${B} §aWillkommen bei „${l.name}“!§f Setz dich auf ein Sitzkissen, dann bekommst du die Speisekarte.`);
}

/** Speisekarte zum Bestellen (auf dem Sitzkissen). */
function speisekarte(p, id) {
  const l = lade(id);
  if (!l || geldGesperrt(p)) return undefined;
  const z = geschlossen(l);
  if (z) return p.sendMessage(`${B} „${l.name}“: ${zuText(z)}`);
  const da = gerichte.filter((g) => l.karte[g.id]?.n > 0);
  if (da.length === 0) return p.sendMessage(`${B} „${l.name}“ hat gerade nichts mehr zu essen da.`);
  return menue(p, `§6${l.name}`, `§lSpeisekarte§r\nKontostand: §a${fmt(stand(p))}§r\n§7Ein Getränk gehört zu jedem Gericht.`, [
    ...da.map((g) => [`${g.name}\n§2${fmt(l.karte[g.id].preis)} §8· ${gangName(g)}`, () => bestellen(p, id, g, l.karte[g.id].preis), `textures/${g.bild}`]),
    ["Nichts, danke", () => undefined],
  ]);
}

async function bestellen(p, id, g, preis) {
  const l0 = lade(id);
  const max = Math.min(16, l0?.karte[g.id]?.n ?? 0, Math.floor(stand(p) / preis));
  if (max < 1) return fehler(p, stand(p) < preis ? `Zu wenig Geld: ${g.name} kostet ${fmt(preis)}, du hast ${fmt(stand(p))}.` : `${g.name} ist gerade ausverkauft.`);
  const f = new ModalFormData()
    .title(g.name)
    .slider(`Anzahl (je ${fmt(preis)})`, 1, Math.max(2, max), { defaultValue: 1, valueStep: 1 })
    .dropdown("Getränk dazu", ESSEN.getraenke.map((x) => `${x.name} (${x.wirkung})`), { defaultValueIndex: 0 })
    .submitButton("Bestellen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return speisekarte(p, id);
  const n = Math.floor(Number(r.formValues[0]));
  const l = lade(id);
  const k = l?.karte[g.id];
  if (!k || !(n >= 1)) return undefined;
  if (geschlossen(l)) return fehler(p, "Das Restaurant wurde gerade geschlossen.");
  if (k.preis !== preis) return fehler(p, "Der Preis hat sich gerade geändert. Schau noch einmal in die Karte.");
  if (k.n < n) return fehler(p, `Davon sind nur noch ${k.n} da.`);
  if (!abbuchen(p, n * preis)) return fehler(p, `Zu wenig Geld für ${n}× ${g.name} (${fmt(n * preis)}).`);
  k.n -= n;
  l.kasse += n * preis;
  sichern(id, l);
  gibGericht(p, g, n, undefined, ESSEN.getraenke[Number(r.formValues[1]) || 0]);
  p.sendMessage(`${B} §aGuten Appetit! ${n}× ${g.name} für ${fmt(n * preis)}.`);
  for (const x of [id, ...l.mit]) {
    if (x === p.id) continue;
    onlineSpieler(x)?.sendMessage(`${B} ${p.name} hat ${n}× ${g.name} bestellt: §a+${fmt(n * preis)}§f${k.n === 0 ? " §c(jetzt ausverkauft)" : ""}`);
  }
}

// ---------- Gesundheitsamt ----------

export function amtMenue(p, zurueck) {
  if (!darfKontrollieren(p)) return fehler(p, "Nur für das Gesundheitsamt.");
  const e = alle().map(([id, l]) => [`${l.name}\n${geschlossen(l) ? `§cgeschlossen, noch ${restzeit(l.zu.bis)}` : "§2geöffnet"}`, () => kontrolle(p, id)]);
  e.push([`Absperrband holen\n§8${RESTAURANT.band} Stück`, () => {
    if (!darfKontrollieren(p)) return;
    gibItems(p, BAND, RESTAURANT.band);
    p.sendMessage("§c[Gesundheitsamt]§f Absperrband bekommen. Nur das Gesundheitsamt und Operatoren können es aufstellen und entfernen.");
  }]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  return menue(p, "§cGesundheitsamt", "Welches Restaurant willst du prüfen?", e);
}

function kontrolle(p, id) {
  const l = lade(id);
  if (!l) return fehler(p, "Das Restaurant gibt es nicht mehr.");
  const z = geschlossen(l);
  const e = [z ? ["§2Wieder öffnen", () => oeffnen(p, id)] : ["§cSchließen", () => schliessen(p, id)]];
  if (l.ort) e.push(["Hinteleportieren", () => {
    if (!darfKontrollieren(p) || istGefangen(p)) return;
    if (p.hasTag(TAG_SPERRE_TP)) return fehler(p, "Das Teleportieren ist dir gerade gesperrt.");
    p.teleport({ x: l.ort.x, y: l.ort.y, z: l.ort.z }, { dimension: world.getDimension(l.ort.dim) });
  }]);
  e.push(["§7« Zurück", () => amtMenue(p)]);
  return menue(p, l.name, `Betreiber: ${l.chef.name}\n${z ? zuText(z) : "§2Geöffnet§r"}\n\n${kartenText(l)}`, e);
}

async function schliessen(p, id) {
  const f = new ModalFormData()
    .title("Restaurant schließen")
    .textField("Grund", "z. B. Ratten in der Küche")
    .dropdown("Wie lange?", RESTAURANT.dauer.map(([t]) => String(t)), { defaultValueIndex: 1 })
    .submitButton("§cSchließen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !darfKontrollieren(p)) return undefined;
  const grund = saubererText(r.formValues[0], 100);
  if (!grund) return fehler(p, "Ohne Grund geht es nicht.");
  const l = lade(id);
  const [text, minuten] = RESTAURANT.dauer[Number(r.formValues[1]) || 0];
  if (!l) return undefined;
  l.zu = { bis: Date.now() + Number(minuten) * 60000, grund, von: p.name };
  sichern(id, l);
  for (const s of world.getAllPlayers()) if (s.id !== id) s.sendMessage(`§c[Gesundheitsamt]§f „${l.name}“ ist geschlossen (${text}). Grund: ${grund}`);
  hinweis(id, `${p.name} hat dein Restaurant geschlossen (${text}). Grund: ${grund}`, "§c[Gesundheitsamt]§f");
}

function oeffnen(p, id) {
  const l = lade(id);
  if (!l || !darfKontrollieren(p)) return;
  l.zu = undefined;
  sichern(id, l);
  p.sendMessage(`§c[Gesundheitsamt]§f „${l.name}“ darf wieder öffnen.`);
  if (id !== p.id) hinweis(id, "Dein Restaurant darf wieder öffnen.", "§c[Gesundheitsamt]§f");
}

// ---------- Sitzkissen und Absperrband ----------

/** Zu welchem Lokal gehört ein Kissen, das der Spieler hier hinlegt? */
function lokalHier(p, ort) {
  return alle().find(([id, l]) => l.ort?.dim === p.dimension.id && darfNachfuellen(p, id, l) && Math.hypot(l.ort.x - ort.x, l.ort.y - ort.y, l.ort.z - ort.z) <= RESTAURANT.umkreis);
}

function kissenHinlegen(p, block) {
  if (inventar(p)?.getItem(p.selectedSlotIndex)?.typeId !== KISSEN || !block.isAir) return;
  if (!darfBauen(p, block)) return verboten(p, block);
  const ort = block.bottomCenter();
  if (p.dimension.getEntities({ type: KISSEN, location: ort, maxDistance: 0.6 }).length > 0) return fehler(p, "Hier liegt schon ein Sitzkissen.");
  const e = p.dimension.spawnEntity(/** @type {any} */ (KISSEN), ort);
  e.setRotation({ x: 0, y: Math.round(p.getRotation().y / 90) * 90 });
  e.setDynamicProperty("geld:besitzer", p.id);
  const l = lokalHier(p, ort);
  if (l) e.setDynamicProperty("geld:lokal", l[0]);
  if (p.getGameMode() !== "Creative") entferne(p, KISSEN, 1);
  p.onScreenDisplay.setActionBar(l ? `§aGehört zu „${l[1].name}“ §7· Aufheben: schleichen + anklicken` : "§7Aufheben: schleichen + anklicken");
}

function kissenAufheben(p, e) {
  if (!e.isValid) return;
  const l = lade(e.getDynamicProperty("geld:lokal"));
  const darf = istOperator(p) || e.getDynamicProperty("geld:besitzer") === p.id || (l && darfNachfuellen(p, l.chef.id, l));
  if (!darf) return fehler(p, "Das ist nicht dein Sitzkissen.");
  e.remove();
  gibItems(p, KISSEN, 1);
}

const sitzt = new Map(); // Spieler-ID → Kissen, auf dem er die Karte schon bekommen hat
function pruefeGaeste() {
  for (const p of world.getAllPlayers()) {
    try {
      const e = p.getComponent("minecraft:riding")?.entityRidingOn;
      if (e?.typeId !== KISSEN) {
        sitzt.delete(p.id);
        continue;
      }
      if (sitzt.get(p.id) === e.id) continue;
      sitzt.set(p.id, e.id);
      const id = e.getDynamicProperty("geld:lokal");
      if (typeof id === "string") void speisekarte(p, id);
    } catch {
      // Spieler gerade beim Ein-/Ausloggen
    }
  }
}

export function initRestaurant() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== KISSEN) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const { player: p, block, blockFace } = ev;
    system.run(() => {
      const v = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], East: [1, 0, 0], West: [-1, 0, 0] }[blockFace] ?? [0, 1, 0];
      const ziel = block.offset({ x: v[0], y: v[1], z: v[2] });
      if (ziel) kissenHinlegen(p, ziel);
    });
  });
  // Ohne Schleichen setzt sich der Spieler, das macht das Spiel selbst
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    if (ev.target.typeId !== KISSEN || !ev.player.isSneaking) return;
    ev.cancel = true;
    const { player: p, target: e } = ev;
    system.run(() => kissenAufheben(p, e));
  });
  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    if (ev.block.typeId !== BAND || darfKontrollieren(ev.player)) return;
    ev.cancel = true;
    const p = ev.player;
    system.run(() => fehler(p, "Das Absperrband dürfen nur das Gesundheitsamt und Operatoren entfernen."));
  });
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (block.typeId !== BAND) return;
    if (!darfKontrollieren(p)) {
      block.setType("minecraft:air");
      if (p.getGameMode() !== "Creative") gibItems(p, BAND, 1);
      return fehler(p, "Absperrband darf nur das Gesundheitsamt aufstellen.");
    }
    const r = Math.round((((p.getRotation().y % 360) + 360) % 360) / 90) % 4;
    block.setPermutation(block.permutation.withState(/** @type {any} */ ("geld:richtung"), r));
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => sitzt.delete(playerId));
  system.runInterval(pruefeGaeste, 10);
}

// Zeitung: Der Journalist (Amt) schreibt Ausgaben mit bis zu ZEITUNG.artikel Artikeln. Spieler kaufen sie digital oder als eines
// von ZEITUNG.exemplare gedruckten Exemplaren zum Hinstellen. Preis und Trinkgeld bekommt der Journalist.
// Gedruckte Zeitung: benutzen = lesen, auf einen Block klicken = hinlegen. Hingelegt darf sie jeder lesen,
// Schleichen + Klick (Besitzer oder Operator) = wieder mitnehmen.
//
// Speicher (Welt): geld:zeitungNr, geld:zeitung:<Nr> { titel, art, von, preis, tag, artikel: [{ t, x }], rest, leser: [ID], tipp: [ID] }
//                  geld:zeitungEntwurf:<ID> { titel, art, preis, artikel } · Item und Wesen: geld:nr

import { ItemStack, Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ZEITUNG } from "./config.js";
import { hinweis } from "./bank.js";
import { darfBauen, verboten } from "./bereiche.js";
import { istJournalist } from "./berufe.js";
import { abbuchen, fehler, fmt, geldGesperrt, gibStack, gutschreiben, inventar, istOperator, ladeJson, ladeZahl, ref, saubererText, speichereJson, speichereZahl, stand, zeige } from "./konto.js";

export const ZEITUNG_ITEM = "geld:zeitung";
const K_NR = "geld:zeitungNr";
const K_AUSGABE = "geld:zeitung:";
const K_ENTWURF = "geld:zeitungEntwurf:";
const B = "§5[Zeitung]§f";
const ARTEN = ["Tageszeitung", "Wochenzeitung", "Monatszeitung", "Sonderausgabe"];

const ausgabe = (nr) => ladeJson(world, K_AUSGABE + nr, null);
const sichern = (nr, a) => speichereJson(world, K_AUSGABE + nr, a);
/** Alle Ausgaben, neueste zuerst: [[nr, ausgabe]] */
function alle() {
  const liste = [];
  for (let nr = ladeZahl(K_NR, 0); nr > 0 && liste.length < ZEITUNG.aufheben; nr--) {
    const a = ausgabe(nr);
    if (a) liste.push([nr, a]);
  }
  return liste;
}
const ganzeZahl = (v) => Number(String(v ?? "").replace(/[.\s$]/g, "") || NaN);
const darfLesen = (p, a) => a.leser.includes(p.id) || a.von.id === p.id;

async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}

// ---------- Kiosk ----------

export async function zeitungMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  /** @type {[string, () => any][]} */
  const e = [];
  if (istJournalist(p)) e.push(["§5Redaktion\n§8Artikel schreiben und veröffentlichen", () => redaktion(p)]);
  for (const [nr, a] of alle()) e.push([`${a.titel}\n§8${a.art} Nr. ${nr} · ${darfLesen(p, a) ? "§2gekauft" : `§2${fmt(a.preis)}`}`, () => eine(p, nr)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  const leer = alle().length === 0;
  if (e.length === 0) return fehler(p, "Es ist noch keine Zeitung erschienen.");
  return menue(p, "§5Zeitungen", leer ? "Es ist noch keine Zeitung erschienen." : `Kontostand: §a${fmt(stand(p))}`, e);
}

function eine(p, nr) {
  const a = ausgabe(nr);
  if (!a) return fehler(p, "Diese Ausgabe gibt es nicht mehr.");
  /** @type {[string, () => any][]} */
  const e = [];
  if (darfLesen(p, a)) e.push(["§2Lesen", () => lesen(p, nr)]);
  else e.push([`§2Online kaufen\n§8${fmt(a.preis)}, bleibt für dich lesbar`, () => kaufen(p, nr, false)]);
  if (a.rest > 0) e.push([`Gedrucktes Exemplar\n§8${fmt(a.preis)}, noch ${a.rest} von ${ZEITUNG.exemplare}`, () => kaufen(p, nr, true)]);
  if (istOperator(p)) e.push(["§cAusgabe löschen (Operator)", () => loeschen(p, nr)]);
  e.push(["§7« Zurück", () => zeitungMenue(p)]);
  return menue(p, a.titel, `${a.art} Nr. ${nr}, Tag ${a.tag}\nvon ${a.von.name}\n\n${a.artikel.map((x) => `§7- §r${x.t}`).join("\n")}`, e);
}

function kaufen(p, nr, gedruckt) {
  const a = ausgabe(nr);
  if (!a) return fehler(p, "Diese Ausgabe gibt es nicht mehr.");
  if (gedruckt && a.rest < 1) return fehler(p, "Alle gedruckten Exemplare sind verkauft.");
  if (!gedruckt && darfLesen(p, a)) return lesen(p, nr);
  if (gedruckt && inventar(p).emptySlotsCount < 1) return fehler(p, "Mach erst einen Platz im Inventar frei.");
  if (!abbuchen(p, a.preis)) return fehler(p, `Zu wenig Geld: Die Zeitung kostet ${fmt(a.preis)}, du hast ${fmt(stand(p))}.`);
  gutschreiben(a.von, a.preis);
  if (gedruckt) {
    a.rest -= 1;
    gibStack(p, exemplar(nr, a.titel));
  } else a.leser.push(p.id);
  sichern(nr, a);
  p.sendMessage(`${B} §a„${a.titel}“ gekauft.${gedruckt ? " §fBenutzen = lesen, auf einen Block klicken = hinlegen." : ""}`);
  if (a.von.id !== p.id) hinweis(a.von.id, `${p.name} hat „${a.titel}“ gekauft: §a+${fmt(a.preis)}`, B);
  return gedruckt ? undefined : lesen(p, nr);
}

/** Inhaltsverzeichnis, dann ein Artikel nach dem anderen. */
function lesen(p, nr) {
  const a = ausgabe(nr);
  if (!a) return fehler(p, "Diese Ausgabe ist leider nicht mehr lesbar.");
  /** @type {[string, () => any][]} */
  const e = a.artikel.map((x, i) => [x.t, () => artikel(p, nr, i)]);
  if (a.von.id !== p.id && !a.tipp.includes(p.id)) e.push(["§6Trinkgeld geben", () => trinkgeld(p, nr)]);
  e.push(["Schließen", () => undefined]);
  return menue(p, a.titel, `§7${a.art} Nr. ${nr}, Tag ${a.tag}, von ${a.von.name}`, e);
}

function artikel(p, nr, i) {
  const a = ausgabe(nr);
  const x = a?.artikel[i];
  if (!x) return undefined;
  /** @type {[string, () => any][]} */
  const e = [["§7« Inhalt", () => lesen(p, nr)]];
  if (a.artikel[i + 1]) e.unshift(["Nächster Artikel »", () => artikel(p, nr, i + 1)]);
  return menue(p, a.titel, `§l${x.t}§r\n\n${x.x}`, e);
}

async function trinkgeld(p, nr) {
  const f = new ModalFormData().title("Trinkgeld").textField(`Wie viel? 1 bis ${ZEITUNG.maxTrinkgeld} $, einmal pro Ausgabe`, "10").submitButton("Geben");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const n = ganzeZahl(r.formValues[0]);
  if (!Number.isInteger(n) || n < 1 || n > ZEITUNG.maxTrinkgeld) return fehler(p, `Bitte 1 bis ${ZEITUNG.maxTrinkgeld} $.`);
  const a = ausgabe(nr);
  if (!a || a.tipp.includes(p.id)) return undefined;
  if (!abbuchen(p, n)) return fehler(p, `Zu wenig Geld: du hast ${fmt(stand(p))}.`);
  a.tipp.push(p.id);
  sichern(nr, a);
  gutschreiben(a.von, n);
  p.sendMessage(`${B} §aDanke! ${a.von.name} bekommt ${fmt(n)} Trinkgeld.`);
  hinweis(a.von.id, `${p.name} gibt dir §a${fmt(n)}§f Trinkgeld für „${a.titel}“.`, B);
}

function loeschen(p, nr) {
  return menue(p, "Sicher?", "Die Ausgabe verschwindet für alle, auch gedruckte Exemplare sind dann nicht mehr lesbar. Geld gibt es nicht zurück.", [
    ["§cLöschen", () => {
      if (!istOperator(p)) return;
      const a = ausgabe(nr);
      speichereJson(world, K_AUSGABE + nr, undefined);
      p.sendMessage(`${B} Ausgabe gelöscht.`);
      if (a) hinweis(a.von.id, `Ein Operator hat deine Ausgabe „${a.titel}“ gelöscht.`, B);
    }],
    ["Abbrechen", () => eine(p, nr)],
  ]);
}

// ---------- Redaktion ----------

const entwurf = (p) => ladeJson(world, K_ENTWURF + p.id, { titel: "", art: 1, preis: 10, artikel: [] });
const merke = (p, d) => speichereJson(world, K_ENTWURF + p.id, d);

function redaktion(p) {
  if (!istJournalist(p)) return fehler(p, "Nur für Journalisten.");
  const d = entwurf(p);
  /** @type {[string, () => any][]} */
  const e = [["Titel, Art und Preis", () => kopf(p)]];
  d.artikel.forEach((x, i) => e.push([`${i + 1}. ${x.t}\n§8ändern oder löschen`, () => schreiben(p, i)]));
  if (d.artikel.length < ZEITUNG.artikel) e.push(["§2Neuer Artikel", () => schreiben(p, d.artikel.length)]);
  if (d.titel && d.artikel.length > 0) e.push(["§5Veröffentlichen", () => veroeffentlichen(p)]);
  e.push(["§7« Zurück", () => zeitungMenue(p)]);
  return menue(p, "§5Redaktion", `Titel: ${d.titel || "§7fehlt noch"}§r\nArt: ${ARTEN[d.art]}\nPreis: §a${fmt(d.preis)}§r\nArtikel: ${d.artikel.length} von ${ZEITUNG.artikel}`, e);
}

async function kopf(p) {
  const d = entwurf(p);
  const f = new ModalFormData()
    .title("Titel, Art und Preis")
    .textField("Titel der Zeitung", "z. B. Der Morgenbote", { defaultValue: d.titel })
    .dropdown("Art", ARTEN, { defaultValueIndex: d.art })
    .textField(`Preis in $ (1 bis ${ZEITUNG.maxPreis})`, "10", { defaultValue: String(d.preis) })
    .submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return redaktion(p);
  const neu = entwurf(p);
  const preis = ganzeZahl(r.formValues[2]);
  neu.titel = saubererText(r.formValues[0], 40);
  neu.art = Number(r.formValues[1]) || 0;
  if (Number.isInteger(preis) && preis >= 1 && preis <= ZEITUNG.maxPreis) neu.preis = preis;
  else fehler(p, `Der Preis muss zwischen 1 und ${ZEITUNG.maxPreis} $ liegen. Es bleibt bei ${fmt(neu.preis)}.`);
  merke(p, neu);
  return redaktion(p);
}

async function schreiben(p, i) {
  const alt = entwurf(p).artikel[i];
  const f = new ModalFormData()
    .title(alt ? `Artikel ${i + 1}` : "Neuer Artikel")
    .textField("Überschrift", "Was ist passiert?", { defaultValue: alt?.t ?? "" })
    .textField(`Text (höchstens ${ZEITUNG.zeichen} Zeichen)`, "…", { defaultValue: alt?.x ?? "" });
  if (alt) f.toggle("§cDiesen Artikel löschen", { defaultValue: false });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return redaktion(p);
  const d = entwurf(p);
  if (alt && r.formValues[2] === true) d.artikel.splice(i, 1);
  else {
    const t = saubererText(r.formValues[0], 40);
    const x = saubererText(r.formValues[1], ZEITUNG.zeichen);
    if (!t || !x) {
      fehler(p, "Ein Artikel braucht Überschrift und Text.");
      return redaktion(p);
    }
    if (i < d.artikel.length) d.artikel[i] = { t, x };
    else if (d.artikel.length < ZEITUNG.artikel) d.artikel.push({ t, x });
  }
  merke(p, d);
  return redaktion(p);
}

function veroeffentlichen(p) {
  const d = entwurf(p);
  return menue(p, "Veröffentlichen?", `„${d.titel}“ mit ${d.artikel.length} Artikeln für ${fmt(d.preis)}. Danach lässt sich nichts mehr ändern.`, [
    ["§2Ja, veröffentlichen", () => {
      const neu = entwurf(p);
      if (!istJournalist(p) || !neu.titel || neu.artikel.length === 0) return;
      const nr = ladeZahl(K_NR, 0) + 1;
      sichern(nr, { titel: neu.titel, art: ARTEN[neu.art] ?? ARTEN[0], von: ref(p), preis: neu.preis, tag: world.getDay(), artikel: neu.artikel, rest: ZEITUNG.exemplare, leser: [], tipp: [] });
      speichereZahl(K_NR, nr);
      if (nr > ZEITUNG.aufheben) speichereJson(world, K_AUSGABE + (nr - ZEITUNG.aufheben), undefined);
      merke(p, { ...neu, artikel: [] });
      for (const s of world.getAllPlayers()) s.sendMessage(`${B} §eNeu erschienen: „${neu.titel}“ für ${fmt(neu.preis)}. §fLesen: §e/zeitung`);
    }],
    ["Abbrechen", () => redaktion(p)],
  ]);
}

// ---------- Gedruckte Exemplare ----------

function exemplar(nr, titel) {
  const s = new ItemStack(ZEITUNG_ITEM, 1);
  s.setDynamicProperty("geld:nr", nr);
  s.nameTag = `§r${titel}`;
  s.setLore([`§7Nr. ${nr}`]);
  return s;
}

/** Zeitung in der Hand benutzt. */
export function zeitungBenutzen(p, stack) {
  if (system.currentTick - (geklickt.get(p.id) ?? -99) < 8) return; // gerade hingelegt
  const nr = Number(stack.getDynamicProperty("geld:nr") ?? 0);
  if (!nr) return fehler(p, "Die Seiten sind leer.");
  return lesen(p, nr);
}

const geklickt = new Map(); // Spieler-ID → Tick

function hinlegen(p, block) {
  const inv = inventar(p);
  const s = inv.getItem(p.selectedSlotIndex);
  if (s?.typeId !== ZEITUNG_ITEM || !block.isAir) return;
  if (!darfBauen(p, block)) return verboten(p, block);
  const ort = block.bottomCenter();
  if (p.dimension.getEntities({ type: ZEITUNG_ITEM, location: ort, maxDistance: 0.6 }).length > 0) return fehler(p, "Hier liegt schon eine Zeitung.");
  const e = p.dimension.spawnEntity(/** @type {any} */ (ZEITUNG_ITEM), ort);
  e.setRotation({ x: 0, y: Math.round(p.getRotation().y / 45) * 45 });
  e.setDynamicProperty("geld:nr", Number(s.getDynamicProperty("geld:nr") ?? 0));
  e.setDynamicProperty("geld:titel", s.nameTag ?? "Zeitung");
  e.setDynamicProperty("geld:besitzer", p.id);
  inv.setItem(p.selectedSlotIndex, undefined);
  p.onScreenDisplay.setActionBar("§7Mitnehmen: schleichen + anklicken");
}

function klick(p, e) {
  if (!e.isValid || system.currentTick - (geklickt.get(p.id) ?? -99) < 5) return;
  geklickt.set(p.id, system.currentTick);
  const nr = Number(e.getDynamicProperty("geld:nr") ?? 0);
  if (!p.isSneaking) return void lesen(p, nr);
  if (!istOperator(p) && e.getDynamicProperty("geld:besitzer") !== p.id) return fehler(p, "Das ist nicht deine Zeitung.");
  const s = exemplar(nr, String(e.getDynamicProperty("geld:titel") ?? "Zeitung").replace(/^§r/, ""));
  e.remove();
  gibStack(p, s);
}

export function initZeitung() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== ZEITUNG_ITEM) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const { player: p, block, blockFace } = ev;
    geklickt.set(p.id, system.currentTick);
    system.run(() => {
      const v = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], East: [1, 0, 0], West: [-1, 0, 0] }[blockFace] ?? [0, 1, 0];
      const ziel = block.offset({ x: v[0], y: v[1], z: v[2] });
      if (ziel) hinlegen(p, ziel);
    });
  });
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    if (ev.target.typeId !== ZEITUNG_ITEM) return;
    ev.cancel = true;
    const { player: p, target: e } = ev;
    system.run(() => klick(p, e));
  });
  world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: e }) => {
    if (p instanceof Player && e.isValid && e.typeId === ZEITUNG_ITEM) klick(p, e);
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => geklickt.delete(playerId));
}

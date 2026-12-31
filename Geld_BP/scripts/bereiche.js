// Bereiche (/claim): Ein Spieler sichert ein Gebiet um sich herum. Andere können dort nichts setzen, abbauen, Truhen öffnen
// oder umstellen. Türen, Knöpfe, Werkbänke, Geldautomaten und Truhen-Shops gehen weiter, Operatoren dürfen alles.
// Mitbenutzer dürfen bauen wie der Besitzer. Ein Bereich lässt sich vergrößern, verkaufen (auch über einen Makler) und aufgeben.
//
// Speicher (Welt): geld:bereichNr, geld:bereich:<Nr> { name, von, mit: [ID], dim, a: {x,y,z}, b: {x,y,z}, verkauf?: { preis, makler?, auftrag? } }
// a und b sind die Eckblöcke, beide gehören dazu.

import { ItemStack, Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { BEREICH, MAKLER, MODULE } from "./config.js";
import { EXTRA_FIGUREN } from "./extras.js";
import { hinweis } from "./bank.js";
import { auftragErledigt } from "./makler.js";
import { kasse, setzeKasse } from "./steuern.js";
import { istShopTeil } from "./truhen.js";
import { abbuchen, bekannteSpieler, fehler, fmt, geldGesperrt, gibItems, gutschreiben, istOperator, ladeJson, ladeZahl, ref, saubererText, speichereJson, speichereZahl, stand, zeige } from "./konto.js";

const K_NR = "geld:bereichNr";
const K_BEREICH = "geld:bereich:";
const B = "§6[Bereich]§f";
const MAX_PREIS = 1000000000;
export const DIMENSION = { "minecraft:overworld": "Oberwelt", "minecraft:nether": "Nether", "minecraft:the_end": "Ende" };

let alle; // Nr → Bereich
function bereiche() {
  if (!alle) {
    alle = new Map();
    for (const k of world.getDynamicPropertyIds()) {
      const c = k.startsWith(K_BEREICH) ? ladeJson(world, k, null) : null;
      if (c) alle.set(Number(k.slice(K_BEREICH.length)), c);
    }
  }
  return alle;
}
export const bereich = (nr) => bereiche().get(nr);
export function sichereBereich(nr, c) {
  if (c) bereiche().set(nr, c);
  else bereiche().delete(nr);
  speichereJson(world, K_BEREICH + nr, c);
}
export const eigeneBereiche = (p) => [...bereiche()].filter(([, c]) => c.von.id === p.id);
const ACHSEN = /** @type {const} */ (["x", "y", "z"]);
const laenge = (c, k) => c.b[k] - c.a[k] + 1;
export const groesse = (c) => `${laenge(c, "x")} × ${laenge(c, "z")} Blöcke, ${laenge(c, "y")} hoch`;
export const lage = (c) => `${DIMENSION[c.dim] ?? c.dim}, x ${c.a.x} bis ${c.b.x}, y ${c.a.y} bis ${c.b.y}, z ${c.a.z} bis ${c.b.z}`;

function bereichAn(dim, ort) {
  if (!MODULE.bereiche) return undefined;
  for (const [nr, c] of bereiche()) if (c.dim === dim && ACHSEN.every((k) => Math.floor(ort[k]) >= c.a[k] && Math.floor(ort[k]) <= c.b[k])) return { nr, ...c };
  return undefined;
}
export const istGeschuetzt = (block) => bereichAn(block.dimension.id, block.location) !== undefined;
function ueberschneidung(neu, ausser) {
  for (const [nr, c] of bereiche()) if (nr !== ausser && c.dim === neu.dim && ACHSEN.every((k) => c.a[k] <= neu.b[k] && neu.a[k] <= c.b[k])) return c;
  return undefined;
}

// ---------- Schutz ----------

/** Der Bereich an dieser Stelle, wenn der Spieler dort nicht bauen darf. */
function fremder(p, dim, ort) {
  const c = bereichAn(dim, ort);
  return c && c.von.id !== p.id && !c.mit.includes(p.id) && !istOperator(p) ? c : undefined;
}
export const darfBauen = (p, block) => !fremder(p, block.dimension.id, block.location);
const gemeldet = new Map(); // Spieler-ID → Tick
export function verboten(p, block) {
  const c = bereichAn(block.dimension.id, block.location);
  if (!c || !p.isValid || system.currentTick - (gemeldet.get(p.id) ?? -99) < 20) return;
  gemeldet.set(p.id, system.currentTick);
  p.onScreenDisplay.setActionBar(`§cBereich von ${c.von.name}: Hier darfst du nichts verändern.`);
}

// Das dürfen auch Fremde benutzen
const BENUTZBAR = /(door|_gate|button|bed|crafting_table|ender_chest|grindstone|enchanting_table|stonecutter_block|smithing_table|cartography_table|loom|bell)$|^minecraft:lever$|^geld:automat/;
// Das bleibt Fremden zu, auch mit leerer Hand
const GESCHUETZT =
  /chest|barrel|furnace|smoker|hopper|dispenser|dropper|crafter|shulker|brewing|lectern|flower_pot|frame|jukebox|cauldron|composter|sign$|beacon|decorated_pot|chiseled_bookshelf|shelf$|campfire|cake|candle|repeater|comparator|daylight|noteblock|respawn_anchor|berry|vines|dragon_egg|beehive|bee_nest|redstone_wire|kuschel/;
// Items, die man in der Hand haben darf: Sie setzen und verändern nichts
const HARMLOS =
  /^minecraft:(bow|crossbow|trident|shield|spyglass|ender_pearl|ender_eye|snowball|egg|.*potion|experience_bottle|.*map|writable_book|written_book|fishing_rod|goat_horn|milk_bucket|compass|recovery_compass|lodestone_compass|clock|wind_charge|totem_of_undying|name_tag|firework_rocket|elytra|.*_(sword|helmet|chestplate|leggings|boots))$/;
const PFLANZBAR = /^minecraft:(carrot|potato|sweet_berries|glow_berries)$/;
const GELD_SETZT = /^geld:(sitzkissen|kuschel.*|absperrband|automat|weihnachtsbaum.*|zeitung|tierbox|pflanzer)$/;

function harmlos(s) {
  if (!s) return true;
  if (s.typeId.startsWith("geld:")) return !GELD_SETZT.test(s.typeId) && !Object.hasOwn(EXTRA_FIGUREN, s.typeId);
  return HARMLOS.test(s.typeId) || (s.getComponent("minecraft:food") !== undefined && !PFLANZBAR.test(s.typeId));
}

const SEITE = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], East: [1, 0, 0], West: [-1, 0, 0] };
/** Stelle vor der angeklickten Seite: Dort würde ein Block oder Wesen erscheinen. */
export function davor(block, seite) {
  const [x, y, z] = SEITE[seite] ?? SEITE.Up;
  return { x: block.location.x + x, y: block.location.y + y, z: block.location.z + z };
}

function sperrtKlick(p, block, seite, s) {
  const dim = block.dimension.id;
  const typ = block.typeId;
  if (fremder(p, dim, block.location)) {
    if (istShopTeil(block)) return false; // darum kümmert sich truhen.js
    if (BENUTZBAR.test(typ) && (!p.isSneaking || !s || typ.startsWith("geld:"))) return false;
    return !harmlos(s) || GESCHUETZT.test(typ);
  }
  if (harmlos(s) || !fremder(p, dim, davor(block, seite))) return false;
  // Eigene Truhe direkt an der Grenze: Öffnen geht auch mit einem Block in der Hand
  return p.isSneaking || !(BENUTZBAR.test(typ) || GESCHUETZT.test(typ));
}

const GEGENSTAND = /armor_stand|painting|leash_knot|chest_minecart|hopper_minecart|chest_boat/;
const WERKZEUG = /bucket$|_boat$|_raft$|waterlily$/; // wirken auch ohne angeklickten Block

function initSchutz() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    const { player: p, block } = ev;
    if (!sperrtKlick(p, block, ev.blockFace, ev.itemStack)) return;
    ev.cancel = true;
    const wo = fremder(p, block.dimension.id, block.location) ? block : { dimension: block.dimension, location: davor(block, ev.blockFace) };
    system.run(() => verboten(p, wo));
  });
  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    const { player: p, block } = ev;
    if (darfBauen(p, block)) return;
    ev.cancel = true;
    system.run(() => verboten(p, block));
  });
  world.beforeEvents.itemUse.subscribe((ev) => {
    const p = ev.source;
    if (!(p instanceof Player) || !WERKZEUG.test(ev.itemStack.typeId) || ev.itemStack.typeId === "minecraft:milk_bucket") return;
    let ziel;
    try {
      ziel = p.getBlockFromViewDirection({ includeLiquidBlocks: true, maxDistance: 8 });
    } catch {
      return; // nicht geladen
    }
    if (!ziel) return;
    const orte = [ziel.block.location, davor(ziel.block, ziel.face)];
    const ort = orte.find((o) => fremder(p, ziel.block.dimension.id, o));
    if (!ort) return;
    ev.cancel = true;
    const wo = { dimension: ziel.block.dimension, location: ort };
    system.run(() => verboten(p, wo));
  });
  // Rückfall: Block trotzdem gesetzt (z. B. Gerüst) → wieder weg
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (darfBauen(p, block)) return;
    const typ = block.typeId;
    block.setType("minecraft:air");
    try {
      if (p.getGameMode() !== "Creative") gibItems(p, new ItemStack(typ, 1).typeId, 1);
    } catch {
      // Diesen Block gibt es nicht als Item
    }
    verboten(p, block);
  });
  // Rüstungsständer, Bilder und Loren mit Inhalt
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    const { player: p, target: e } = ev;
    if (!GEGENSTAND.test(e.typeId) || !fremder(p, e.dimension.id, e.location)) return;
    ev.cancel = true;
    const wo = { dimension: e.dimension, location: e.location };
    system.run(() => verboten(p, wo));
  });
  world.beforeEvents.entityHurt.subscribe((ev) => {
    const e = ev.hurtEntity;
    if (!GEGENSTAND.test(e.typeId)) return;
    const p = ev.damageSource.damagingEntity;
    if (p instanceof Player ? fremder(p, e.dimension.id, e.location) : istGeschuetzt(e)) ev.cancel = true;
  });
}

// ---------- Anzeige ----------

const standort = new Map(); // Spieler-ID → Nr des Bereichs, in dem er gerade steht
function pruefeStandort() {
  if (bereiche().size === 0) return;
  for (const p of world.getAllPlayers()) {
    const c = bereichAn(p.dimension.id, p.location);
    if (standort.get(p.id) === c?.nr) continue;
    const alt = standort.get(p.id);
    standort.set(p.id, c?.nr);
    if (c) p.onScreenDisplay.setActionBar(`§6${c.name} §7(${c.von.id === p.id ? "dein Bereich" : `Bereich von ${c.von.name}`})`);
    else if (alt !== undefined) p.onScreenDisplay.setActionBar("§7Freies Gebiet");
  }
}

/** Zeigt dem Spieler 15 Sekunden lang funkelnde Kanten, soweit sie in der Nähe sind. */
function zeigeGrenze(p, c) {
  if (p.dimension.id !== c.dim) return fehler(p, `Der Bereich liegt woanders: ${lage(c)}.`);
  p.sendMessage(`${B} Die Grenze funkelt 15 Sekunden lang, soweit sie in deiner Nähe ist.`);
  let rest = 15;
  const lauf = system.runInterval(() => {
    if (rest-- <= 0 || !p.isValid || p.dimension.id !== c.dim) return system.clearRun(lauf);
    const l = p.location;
    const nah = (v, a, b) => Math.max(a, Math.min(b, v));
    const punkte = [];
    for (const y of [c.a.y + 0.1, nah(l.y + 1, c.a.y, c.b.y + 1), c.b.y + 0.9]) {
      for (let d = -24; d <= 24; d += 2) {
        for (const z of [c.a.z, c.b.z + 1]) punkte.push({ x: nah(l.x + d, c.a.x, c.b.x + 1), y, z });
        for (const x of [c.a.x, c.b.x + 1]) punkte.push({ x, y, z: nah(l.z + d, c.a.z, c.b.z + 1) });
      }
    }
    for (const o of punkte) {
      if (Math.hypot(o.x - l.x, o.y - l.y, o.z - l.z) > 40) continue;
      try {
        p.spawnParticle("minecraft:villager_happy", o);
      } catch {
        // Gebiet nicht geladen
      }
    }
  }, 20);
}

// ---------- Menüs ----------

async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t] of eintraege) f.button(t);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}
const ganzeZahl = (v) => Number(String(v ?? "").replace(/[.\s$]/g, "") || NaN);

export async function bereichMenue(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const wieder = () => bereichMenue(p, zurueck);
  /** @type {[string, () => any][]} */
  const e = [[`§2Hier sichern\n§8${BEREICH.breite} × ${BEREICH.breite} Blöcke um dich herum, ${fmt(BEREICH.preis)}`, () => sichern(p)]];
  for (const [nr, c] of eigeneBereiche(p)) e.push([`§6${c.name}\n§8${groesse(c)}${c.verkauf ? ", zu verkaufen" : ""}`, () => einzeln(p, nr, wieder)]);
  for (const [nr, c] of bereiche()) if (c.mit.includes(p.id)) e.push([`§3${c.name}\n§8von ${c.von.name}, du darfst mitbauen`, () => einzeln(p, nr, wieder)]);
  e.push(["§9Grundstücke kaufen\n§8Bereiche, die andere verkaufen", () => grundstuecke(p, wieder)]);
  if (istOperator(p)) e.push([`§cAlle Bereiche (Operator)\n§8${bereiche().size} Stück`, () => alleBereiche(p, wieder)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  return menue(p, "§6Bereiche", `Kontostand: §a${fmt(stand(p))}§r\n§7In deinem Bereich können andere nichts setzen, abbauen oder Truhen öffnen. Türen und Truhen-Shops funktionieren für alle.`, e);
}

/** Der Bereich, den der Spieler hier bekäme – oder eine Fehlermeldung. */
function planen(p) {
  if (eigeneBereiche(p).length >= BEREICH.maxProSpieler) return { fehler: `Du hast schon ${BEREICH.maxProSpieler} Bereiche.` };
  const x = Math.floor(p.location.x) - BEREICH.breite / 2;
  const z = Math.floor(p.location.z) - BEREICH.breite / 2;
  const h = p.dimension.heightRange;
  const y = Math.max(h.min, Math.min(h.max - BEREICH.hoehe, Math.floor(p.location.y) - BEREICH.unten));
  const c = { dim: p.dimension.id, a: { x, y, z }, b: { x: x + BEREICH.breite - 1, y: y + BEREICH.hoehe - 1, z: z + BEREICH.breite - 1 } };
  const u = ueberschneidung(c, undefined);
  return u ? { fehler: `Hier überschneidest du dich mit „${u.name}“ von ${u.von.name}. Geh ein Stück weiter weg.` } : { c };
}

async function sichern(p) {
  const plan = planen(p);
  if (!plan.c) return fehler(p, plan.fehler);
  const f = new ModalFormData()
    .title("Bereich sichern")
    .textField(`${groesse(plan.c)}\n${lage(plan.c)}\n\nKosten: §e${fmt(BEREICH.preis)}§r, du hast ${fmt(stand(p))}.\n\nName des Bereichs`, "z. B. Mein Haus", { defaultValue: `Bereich von ${p.name}`.slice(0, 30) })
    .submitButton("Sichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  // Es gilt, was im Fenster stand, auch wenn der Spieler inzwischen geschubst wurde
  const u = ueberschneidung(plan.c, undefined);
  if (u) return fehler(p, `Da war ${u.von.name} schneller: „${u.name}“ überschneidet sich mit deinem Bereich.`);
  if (eigeneBereiche(p).length >= BEREICH.maxProSpieler) return undefined;
  if (!abbuchen(p, BEREICH.preis)) return fehler(p, `Zu wenig Geld: Ein Bereich kostet ${fmt(BEREICH.preis)}, du hast ${fmt(stand(p))}.`);
  setzeKasse(kasse() + BEREICH.preis);
  const nr = ladeZahl(K_NR, 0) + 1;
  speichereZahl(K_NR, nr);
  const c = { name: saubererText(r.formValues[0], 30) || `Bereich ${nr}`, von: ref(p), mit: [], ...plan.c };
  sichereBereich(nr, c);
  p.sendMessage(`${B} §a„${c.name}“ gehört jetzt dir. §fMitbenutzer, Vergrößern, Verkaufen: §e/claim`);
  return zeigeGrenze(p, c);
}

function einzeln(p, nr, zurueck) {
  const c = bereich(nr);
  if (!c) return fehler(p, "Diesen Bereich gibt es nicht mehr.");
  const meiner = c.von.id === p.id;
  const wieder = () => einzeln(p, nr, zurueck);
  const namen = bekannteSpieler().filter((x) => c.mit.includes(x.id)).map((x) => x.name);
  /** @type {[string, () => any][]} */
  const e = [["Grenze zeigen", () => zeigeGrenze(p, c)]];
  if (meiner) {
    e.push([`§2Vergrößern\n§8${fmt(BEREICH.proBlock)} pro Block und Richtung`, () => vergroessern(p, nr, wieder)]);
    e.push([`§3Mitbenutzer\n§8${namen.length ? namen.join(", ") : "noch niemand"}`, () => mitbenutzer(p, nr, wieder)]);
    e.push(["Umbenennen", () => umbenennen(p, nr, wieder)]);
    if (c.verkauf?.makler) e.push([`§3Beim Makler\n§8${c.verkauf.makler.name}, ${fmt(c.verkauf.preis)}. Beenden: /makler`, wieder]);
    else e.push([c.verkauf ? `§9Verkauf ändern oder beenden\n§8${fmt(c.verkauf.preis)}` : "§9Verkaufen", () => verkaufen(p, nr, wieder)]);
  }
  if (meiner || istOperator(p)) e.push([meiner ? "§cAufgeben" : "§cLöschen (Operator)", () => loeschen(p, nr, wieder)]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, c.name, `Besitzer: ${c.von.name}\n${groesse(c)}\n${lage(c)}\nMitbenutzer: ${namen.length ? namen.join(", ") : "niemand"}${c.verkauf ? `\n\n§9Zu verkaufen für ${fmt(c.verkauf.preis)}` : ""}`, e);
}

const RICHTUNGEN = /** @type {const} */ ([
  ["Norden", "z", -1],
  ["Süden", "z", 1],
  ["Osten", "x", 1],
  ["Westen", "x", -1],
  ["oben", "y", 1],
  ["unten", "y", -1],
]);

async function vergroessern(p, nr, zurueck) {
  const f = new ModalFormData().title("Vergrößern");
  for (const [name] of RICHTUNGEN) f.slider(`Blöcke nach ${name}`, 0, 50, { defaultValue: 0, valueStep: 1 });
  f.submitButton("Weiter");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return zurueck();
  const mehr = RICHTUNGEN.map((_, i) => Math.max(0, Math.min(50, Math.floor(Number(r.formValues?.[i]) || 0))));
  const summe = mehr.reduce((a, b) => a + b, 0);
  if (summe === 0) return zurueck();
  const rechne = () => {
    const c = bereich(nr);
    if (!c || c.von.id !== p.id) return { fehler: "Diesen Bereich gibt es nicht mehr." };
    if (c.verkauf) return { fehler: "Beende erst den Verkauf, dann kannst du vergrößern." };
    const neu = { ...c, a: { ...c.a }, b: { ...c.b } };
    RICHTUNGEN.forEach(([, k, v], i) => (v < 0 ? (neu.a[k] -= mehr[i]) : (neu.b[k] += mehr[i])));
    const h = world.getDimension(c.dim).heightRange;
    if (neu.a.y < h.min || neu.b.y >= h.max) return { fehler: `Höher oder tiefer geht es nicht: Die Welt reicht von ${h.min} bis ${h.max - 1}.` };
    if (ACHSEN.some((k) => laenge(neu, k) > BEREICH.maxLaenge)) return { fehler: `Keine Seite darf länger als ${BEREICH.maxLaenge} Blöcke werden.` };
    const u = ueberschneidung(neu, nr);
    return u ? { fehler: `So überschneidest du dich mit „${u.name}“ von ${u.von.name}.` } : { neu };
  };
  const plan = rechne();
  if (!plan.neu) return fehler(p, plan.fehler);
  const kosten = summe * BEREICH.proBlock;
  return menue(p, "Vergrößern?", `Danach: ${groesse(plan.neu)}\n\nKosten: §e${fmt(kosten)}§r, du hast ${fmt(stand(p))}.`, [
    [`§2Ja, für ${fmt(kosten)}`, () => {
      const { neu, fehler: grund } = rechne();
      if (!neu) return fehler(p, grund);
      if (!abbuchen(p, kosten)) return fehler(p, `Zu wenig Geld: Das kostet ${fmt(kosten)}, du hast ${fmt(stand(p))}.`);
      setzeKasse(kasse() + kosten);
      sichereBereich(nr, neu);
      p.sendMessage(`${B} §a„${neu.name}“ ist jetzt ${groesse(neu)}.`);
      return zeigeGrenze(p, neu);
    }],
    ["Abbrechen", zurueck],
  ]);
}

async function mitbenutzer(p, nr, zurueck) {
  const liste = bekannteSpieler().filter((x) => x.id !== p.id);
  if (liste.length === 0) return fehler(p, "Es war noch kein anderer Spieler da.");
  const f = new ModalFormData().title("Wer darf hier mitbauen?");
  for (const x of liste) f.toggle(x.name, { defaultValue: bereich(nr)?.mit.includes(x.id) ?? false });
  f.submitButton("Speichern");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return zurueck();
  const c = bereich(nr);
  if (!c || c.von.id !== p.id) return undefined;
  const neu = liste.filter((_, i) => r.formValues?.[i] === true).map((x) => x.id);
  for (const x of liste) {
    if (neu.includes(x.id) && !c.mit.includes(x.id)) hinweis(x.id, `Du darfst jetzt in „${c.name}“ von ${p.name} mitbauen.`, B);
    if (!neu.includes(x.id) && c.mit.includes(x.id)) hinweis(x.id, `Du darfst in „${c.name}“ von ${p.name} nicht mehr mitbauen.`, B);
  }
  sichereBereich(nr, { ...c, mit: neu });
  return zurueck();
}

async function umbenennen(p, nr, zurueck) {
  const r = await zeige(new ModalFormData().title("Umbenennen").textField("Neuer Name", "z. B. Mein Haus", { defaultValue: bereich(nr)?.name ?? "" }).submitButton("Speichern"), p);
  const c = bereich(nr);
  const name = saubererText(r?.formValues?.[0], 30);
  if (c?.von.id === p.id && name) sichereBereich(nr, { ...c, name });
  return zurueck();
}

function loeschen(p, nr, zurueck) {
  return menue(p, "Sicher?", "Der Schutz ist dann weg, jeder kann dort bauen und abbauen. Geld gibt es nicht zurück.", [
    ["§cJa, Schutz aufheben", () => {
      const c = bereich(nr);
      if (!c || (c.von.id !== p.id && !istOperator(p))) return;
      const auftrag = c.verkauf?.auftrag;
      sichereBereich(nr, undefined);
      if (auftrag) auftragErledigt(auftrag);
      p.sendMessage(`${B} „${c.name}“ ist nicht mehr geschützt.`);
      if (c.von.id !== p.id) hinweis(c.von.id, `Ein Operator hat deinen Bereich „${c.name}“ gelöscht.`, B);
    }],
    ["Abbrechen", zurueck],
  ]);
}

function alleBereiche(p, zurueck) {
  if (!istOperator(p)) return undefined;
  const wieder = () => alleBereiche(p, zurueck);
  /** @type {[string, () => any][]} */
  const e = [...bereiche()].map(([nr, c]) => [`${c.name}\n§8${c.von.name}, bei x ${c.a.x}, z ${c.a.z}`, () => einzeln(p, nr, wieder)]);
  e.push(["§7« Zurück", zurueck]);
  return menue(p, "Alle Bereiche", "", e);
}

// ---------- Verkaufen und Kaufen ----------

async function verkaufen(p, nr, zurueck) {
  const alt = bereich(nr)?.verkauf;
  const f = new ModalFormData().title("Bereich verkaufen").textField("Preis in $. Jeder kann ihn dann unter „Grundstücke kaufen“ nehmen, mit allem, was darauf steht.", "z. B. 5000", { defaultValue: alt ? String(alt.preis) : "" });
  if (alt) f.toggle("Nicht mehr verkaufen", { defaultValue: false });
  const r = await zeige(f.submitButton("Speichern"), p);
  if (!r || r.canceled || !r.formValues) return zurueck();
  const c = bereich(nr);
  if (!c || c.von.id !== p.id || c.verkauf?.makler) return undefined;
  if (r.formValues[1] === true) {
    sichereBereich(nr, { ...c, verkauf: undefined });
    p.sendMessage(`${B} „${c.name}“ steht nicht mehr zum Verkauf.`);
    return undefined;
  }
  const preis = ganzeZahl(r.formValues[0]);
  if (!Number.isInteger(preis) || preis < 1 || preis > MAX_PREIS) return fehler(p, "Bitte einen Preis ab 1 $ eingeben.");
  sichereBereich(nr, { ...c, verkauf: { preis } });
  p.sendMessage(`${B} §a„${c.name}“ steht für ${fmt(preis)} zum Verkauf. §fDu bekommst das Geld auch, wenn du offline bist.`);
  return undefined;
}

export function grundstuecke(p, zurueck) {
  if (geldGesperrt(p)) return undefined;
  const wieder = () => grundstuecke(p, zurueck);
  const liste = [...bereiche()].filter(([, c]) => c.verkauf && c.von.id !== p.id);
  /** @type {[string, () => any][]} */
  const e = liste.map(([nr, c]) => [`${c.name} – §2${fmt(c.verkauf.preis)}\n§8${groesse(c)}`, () => angebotBereich(p, nr, wieder)]);
  if (zurueck) e.push(["§7« Zurück", () => zurueck(p)]);
  else if (e.length === 0) e.push(["Schließen", () => undefined]);
  return menue(p, "§9Grundstücke", liste.length ? `Kontostand: §a${fmt(stand(p))}` : "Gerade verkauft niemand ein Grundstück.", e);
}

export function angebotBereich(p, nr, zurueck) {
  const c = bereich(nr);
  if (!c?.verkauf) return fehler(p, "Dieses Grundstück ist nicht mehr zu haben.");
  const { preis, makler } = c.verkauf;
  /** @type {[string, () => any][]} */
  const e = [["Grenze zeigen", () => zeigeGrenze(p, c)]];
  if (c.von.id !== p.id) e.unshift([`§2Kaufen für ${fmt(preis)}`, () => kaufen(p, nr, preis)]);
  e.push(["§7« Zurück", zurueck ?? (() => undefined)]);
  return menue(p, c.name, `Verkäufer: ${c.von.name}${makler ? `\nMakler: ${makler.name}` : ""}\n${groesse(c)}\n${lage(c)}\n\nPreis: §a${fmt(preis)}§r, du hast ${fmt(stand(p))}.\n§7Du kaufst den Bereich mit allem, was darauf steht. Die bisherigen Mitbenutzer verlieren den Zugriff.`, e);
}

/** Verkaufserlös auszahlen, bei einem Makler mit dessen Anteil. */
export function erloes(von, makler, preis) {
  const anteil = makler ? Math.floor((preis * MAKLER.anteil) / 100) : 0;
  gutschreiben(von, preis - anteil);
  if (anteil > 0) gutschreiben(makler, anteil);
  return anteil;
}

function kaufen(p, nr, gesehen) {
  const c = bereich(nr);
  if (!c?.verkauf || c.von.id === p.id) return fehler(p, "Dieses Grundstück ist nicht mehr zu haben.");
  const { preis, makler, auftrag } = c.verkauf;
  if (preis !== gesehen) return fehler(p, `Der Preis hat sich gerade geändert: ${fmt(preis)}. Schau noch einmal nach.`);
  if (eigeneBereiche(p).length >= BEREICH.maxProSpieler) return fehler(p, `Du hast schon ${BEREICH.maxProSpieler} Bereiche.`);
  if (!abbuchen(p, preis)) return fehler(p, `Zu wenig Geld: ${fmt(preis)}, du hast ${fmt(stand(p))}.`);
  sichereBereich(nr, { ...c, von: ref(p), mit: [], verkauf: undefined });
  const anteil = erloes(c.von, makler, preis);
  if (auftrag) auftragErledigt(auftrag);
  p.sendMessage(`${B} §a„${c.name}“ gehört jetzt dir! §fVerwalten: §e/claim`);
  hinweis(c.von.id, `${p.name} hat „${c.name}“ für ${fmt(preis)} gekauft: §a+${fmt(preis - anteil)}${anteil ? `§f (Makler: ${fmt(anteil)})` : ""}`, B);
  if (makler) hinweis(makler.id, `„${c.name}“ ist verkauft, dein Anteil: §a+${fmt(anteil)}`, "§3[Makler]§f");
  return undefined;
}

export function initBereiche() {
  initSchutz();
  world.afterEvents.playerLeave.subscribe(({ playerId }) => {
    gemeldet.delete(playerId);
    standort.delete(playerId);
  });
  system.runInterval(pruefeStandort, 20);
}

// Weihnachten:
//   Weihnachtsmann (Amt, vergeben Operatoren): verschenkt über den Shop Items bis WEIHNACHT.maxPreis an andere Spieler.
//   Ist der Beschenkte online oder kommt er später, erscheint ein Geschenk bei ihm und folgt ihm, bis er es anklickt.
//   Weihnachtsbaum: zwei Größen. Operator klickt = Geschenke darunter erscheinen oder verschwinden,
//   Schleichen + Klick (Besitzer oder Operator) = Baum wieder einpacken.
//
// Die offenen Geschenke stehen in der Welt (geld:geschenke). Das sichtbare Paket ist nur die Anzeige dazu:
// Es wird nie gespeichert und bei Bedarf neu erzeugt, ein Geschenk kann also nicht verloren gehen.

import { ItemTypes, Player, system, world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { WEIHNACHT } from "./config.js";
import { darfBauen, verboten } from "./bereiche.js";
import { EXTRA_FIGUREN } from "./extras.js";
import { istWeihnachtsmann } from "./berufe.js";
import { bekannteSpieler, entferne, fehler, fmt, gibItems, inventar, istOperator, ladeJson, onlineSpieler, speichereJson, zeige } from "./konto.js";

const PAKET = "geld:geschenk";
const K_OFFEN = "geld:geschenke"; // [{ nr, an, von, id, name }]
const K_TAG = "geld:geschenkTage"; // { <Spieler-ID>: { tag, anzahl } }
const BAEUME = { "geld:weihnachtsbaum_gross": 6, "geld:weihnachtsbaum_klein": 3, ...Object.fromEntries(Object.entries(EXTRA_FIGUREN).map(([id, x]) => [id, x.hoehe])) }; // Höhe in Blöcken
const istBaum = (typeId) => typeId.startsWith("geld:weihnachtsbaum");

// ---------- Geschenke verschicken ----------

let geschenke;
const offen = () => (geschenke ??= ladeJson(world, K_OFFEN, []));
const sichern = () => speichereJson(world, K_OFFEN, offen());
const heute = () => Math.floor(Date.now() / 86400000);

/** Wie viele Geschenke der Spieler heute noch bekommen kann. */
function heuteFrei(id) {
  const t = ladeJson(world, K_TAG)[id];
  return WEIHNACHT.proTag - (t?.tag === heute() ? t.anzahl : 0);
}
function zaehleTag(id) {
  const alle = ladeJson(world, K_TAG);
  for (const k of Object.keys(alle)) if (alle[k].tag !== heute()) delete alle[k];
  alle[id] = { tag: heute(), anzahl: (alle[id]?.anzahl ?? 0) + 1 };
  speichereJson(world, K_TAG, alle);
}

export async function geschenkMenue(p, kategorien, zurueck) {
  if (!istWeihnachtsmann(p)) return fehler(p, "Nur für den Weihnachtsmann.");
  const kats = kategorien.map((k) => ({ name: k.name, items: k.items.filter((it) => it.preis <= WEIHNACHT.maxPreis) })).filter((k) => k.items.length > 0);
  const f = new ActionFormData().title("Geschenk verschicken").body(`Was möchtest du verschenken? Es darf im Shop bis zu §a${fmt(WEIHNACHT.maxPreis)}§r kosten. Du bezahlst nichts.`);
  for (const k of kats) f.button(k.name);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  const kat = kats[r.selection];
  if (!kat) return zurueck?.(p);

  const nochmal = () => geschenkMenue(p, kategorien, zurueck);
  const g = new ActionFormData().title(kat.name).body("Ein Stück davon wird eingepackt.");
  for (const it of kat.items) g.button(`${it.name}\n§2${fmt(it.preis)}`, it.bild ? `textures/${it.bild}` : undefined);
  g.button("§7« Zurück");
  const rg = await zeige(g, p);
  if (!rg || rg.canceled || rg.selection === undefined) return;
  const it = kat.items[rg.selection];
  if (!it) return nochmal();

  const wer = bekannteSpieler().filter((x) => x.id !== p.id);
  if (wer.length === 0) return fehler(p, "Es gibt noch niemanden, den du beschenken kannst.");
  const h = new ActionFormData().title("Für wen?").body(`Geschenk: §e${it.name}`);
  for (const x of wer) h.button(`${x.name}\n${heuteFrei(x.id) > 0 ? (onlineSpieler(x.id) ? "§2online" : "§8bekommt es beim nächsten Einloggen") : "§8hat heute schon ein Geschenk"}`);
  h.button("§7« Zurück");
  const rh = await zeige(h, p);
  if (!rh || rh.canceled || rh.selection === undefined) return;
  const x = wer[rh.selection];
  if (!x) return nochmal();
  verschenke(p, x, it);
}

function verschenke(p, x, it) {
  // Die Menüs können lange offen sein → alles noch einmal prüfen
  if (!istWeihnachtsmann(p)) return fehler(p, "Nur für den Weihnachtsmann.");
  if (heuteFrei(x.id) < 1) return fehler(p, `${x.name} hat heute schon ein Geschenk bekommen. Morgen geht es wieder.`);
  if (offen().filter((y) => y.an === x.id).length >= WEIHNACHT.maxOffen) return fehler(p, `Auf ${x.name} warten schon ${WEIHNACHT.maxOffen} Geschenke.`);
  zaehleTag(x.id);
  const nr = offen().reduce((m, y) => Math.max(m, y.nr), 0) + 1;
  offen().push({ nr, an: x.id, von: p.name, id: it.id, name: it.name });
  sichern();
  p.sendMessage(`§aHo ho ho! §e${it.name}§a ist für ${x.name} eingepackt${onlineSpieler(x.id) ? "" : " und erscheint beim nächsten Einloggen"}.`);
}

// ---------- Paket beim Spieler ----------

const pakete = new Map(); // Geschenk-Nr. → Entity
const gemeldet = new Set(); // Geschenk-Nr., die der Spieler schon angekündigt bekam

/** Steckt das Paket an dieser Stelle nicht in einem Block? */
const istFrei = (dim, o) => dim.getBlock({ x: o.x, y: o.y + 0.5, z: o.z })?.isAir === true;

function stelleHin(p, g, platz) {
  const w = (p.getRotation().y * Math.PI) / 180 + platz * 0.9;
  const l = p.location;
  const orte = [3, 2, 1].map((n) => ({ x: l.x - Math.sin(w) * n, y: l.y, z: l.z + Math.cos(w) * n }));
  const e = p.dimension.spawnEntity(/** @type {any} */ (PAKET), orte.find((o) => istFrei(p.dimension, o)) ?? orte[2]);
  e.nameTag = `§cGeschenk für ${p.name}\n§eKlick mich an!`;
  pakete.set(g.nr, e);
  if (gemeldet.has(g.nr)) return;
  gemeldet.add(g.nr);
  p.playSound("random.orb");
  p.sendMessage("§c§lHo ho ho!§r §fDer Weihnachtsmann hat dir ein Geschenk gebracht. Klick es an!");
}

/** Jede Sekunde: fehlende Pakete aufstellen, überflüssige wegräumen. */
function pflegePakete() {
  const platz = {};
  for (const g of offen()) {
    const p = onlineSpieler(g.an);
    const e = pakete.get(g.nr);
    const n = (platz[g.an] = (platz[g.an] ?? -1) + 1);
    if (!p) {
      if (e?.isValid) e.remove();
      pakete.delete(g.nr);
      gemeldet.delete(g.nr);
      continue;
    }
    if ((p.getComponent("minecraft:health")?.currentValue ?? 0) <= 0) continue; // tot
    if (e?.isValid && e.dimension.id === p.dimension.id) continue;
    if (e?.isValid) e.remove();
    try {
      stelleHin(p, g, n);
    } catch {
      // Umgebung noch nicht geladen → nächste Sekunde
    }
  }
}

/** Alle 2 Ticks: Pakete laufen ihrem Spieler hinterher. */
function bewegePakete() {
  if (pakete.size === 0) return;
  try {
    laufeHinterher();
  } catch {
    // Paket gerade nicht geladen → pflegePakete stellt es neu auf
  }
}

function laufeHinterher() {
  const reihe = {};
  for (const g of offen()) {
    const e = pakete.get(g.nr);
    const p = onlineSpieler(g.an);
    if (!e?.isValid || !p || e.dimension.id !== p.dimension.id) continue;
    const n = (reihe[g.an] = (reihe[g.an] ?? -1) + 1);
    const a = e.location;
    const z = p.location;
    const dx = z.x - a.x;
    const dy = z.y - a.y;
    const dz = z.z - a.z;
    const weit = Math.hypot(dx, dz);
    // Mehrere Geschenke laufen hintereinander. Steckt eins in der Wand, kommt es näher, damit man es anklicken kann.
    const abstand = istFrei(p.dimension, a) ? 2.5 + n * 1.1 : 0.9;
    if (weit <= abstand && Math.abs(dy) < 0.1) continue;
    // Weit weg (Teleport): gleich hinterher. Sonst je weiter, desto schneller.
    const k = weit > 24 ? (weit - abstand) / weit : weit > abstand ? ((weit - abstand) * 0.22) / weit : 0;
    const hoch = Math.abs(dy) > 24 ? dy : dy * 0.3;
    e.teleport({ x: a.x + dx * k, y: a.y + hoch, z: a.z + dz * k });
  }
}

function auspacken(p, e) {
  if (!e.isValid) return;
  const nr = [...pakete].find(([, x]) => x.id === e.id)?.[0];
  const g = offen().find((x) => x.nr === nr);
  if (!g) return e.remove();
  if (g.an !== p.id) return fehler(p, "Dieses Geschenk ist nicht für dich.");
  offen().splice(offen().indexOf(g), 1);
  sichern();
  pakete.delete(g.nr);
  gemeldet.delete(g.nr);
  const ort = e.location;
  e.remove();
  if (ItemTypes.get(g.id)) gibItems(p, g.id, 1);
  p.sendMessage(`§aFrohe Weihnachten! ${g.von} schenkt dir: §e${g.name}`);
  konfetti(p.dimension, p.location);
  p.dimension.playSound("firework.twinkle", ort, { volume: 1.5 });
  p.dimension.playSound("random.levelup", ort);
}

function konfetti(dim, ort) {
  try {
    dim.spawnParticle("geld:konfetti", { x: ort.x, y: ort.y + 4, z: ort.z });
  } catch (e) {
    console.warn(`[Geldsystem] Konfetti: ${e}`);
  }
}

// ---------- Weihnachtsbaum ----------

function stelleBaumAuf(p, typeId, unten) {
  if (inventar(p)?.getItem(p.selectedSlotIndex)?.typeId !== typeId) return;
  if (!darfBauen(p, unten)) return verboten(p, unten);
  const hoehe = BAEUME[typeId];
  for (let i = 0; i < hoehe; i++) {
    let b;
    try {
      b = unten.above(i);
    } catch {
      // über der Weltgrenze
    }
    if (!b?.isAir) return fehler(p, `Hier ist zu wenig Platz. Es braucht ${hoehe} Blöcke nach oben.`);
  }
  const ort = unten.bottomCenter();
  if (p.dimension.getEntities({ location: ort, maxDistance: 1.5 }).some((e) => Object.hasOwn(BAEUME, e.typeId))) return fehler(p, "Hier steht schon etwas.");
  const e = p.dimension.spawnEntity(/** @type {any} */ (typeId), ort);
  e.setRotation({ x: 0, y: Math.round(p.getRotation().y / 45) * 45 });
  e.setDynamicProperty("geld:besitzer", p.id);
  if (p.getGameMode() !== "Creative") entferne(p, typeId, 1);
  p.dimension.playSound("dig.grass", ort);
  p.sendMessage("§aAufgestellt! §7Einpacken: schleichen + anklicken.");
}

function klickBaum(p, e) {
  if (!e.isValid) return;
  const op = istOperator(p);
  if (p.isSneaking) {
    if (!op && e.getDynamicProperty("geld:besitzer") !== p.id) return fehler(p, "Das gehört dir nicht.");
    const typeId = e.typeId;
    e.remove();
    return gibItems(p, typeId, 1);
  }
  if (!istBaum(e.typeId)) return p.onScreenDisplay.setActionBar("§7Einpacken: schleichen + anklicken");
  if (!op) return p.onScreenDisplay.setActionBar("§7Geschenke legt ein Operator darunter.");
  const an = e.getProperty("geld:geschenke") !== true;
  e.setProperty("geld:geschenke", an);
  e.dimension.playSound(an ? "random.levelup" : "random.pop", e.location);
}

// ---------- Start ----------

export function initWeihnachten() {
  const letzter = new Map(); // Spieler-ID → Tick: Ein Klick kann zwei Ereignisse auslösen
  const klick = (p, e) => {
    if (system.currentTick - (letzter.get(p.id) ?? -99) < 5) return;
    letzter.set(p.id, system.currentTick);
    if (e.typeId === PAKET) auspacken(p, e);
    else klickBaum(p, e);
  };
  const meins = (e) => e?.typeId === PAKET || Object.hasOwn(BAEUME, e?.typeId ?? "");

  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    const { player: p, target: e } = ev;
    if (!meins(e)) return;
    ev.cancel = true;
    system.run(() => klick(p, e));
  });
  world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: e }) => {
    if (p instanceof Player && meins(e)) klick(p, e);
  });
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    const typeId = ev.itemStack?.typeId ?? "";
    if (!Object.hasOwn(BAEUME, typeId)) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const { player: p, block, blockFace } = ev;
    system.run(() => {
      const seite = { Up: [0, 1, 0], Down: [0, -1, 0], North: [0, 0, -1], South: [0, 0, 1], East: [1, 0, 0], West: [-1, 0, 0] }[blockFace] ?? [0, 1, 0];
      const unten = block.isAir ? block : block.offset({ x: seite[0], y: seite[1], z: seite[2] });
      if (unten) stelleBaumAuf(p, typeId, unten);
    });
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => letzter.delete(playerId));
  system.runInterval(pflegePakete, 20);
  system.runInterval(bewegePakete, 2);
}

// Überraschungseier: Operatoren stellen mit /gluecksstand einen Verkäufer auf. Klick auf ihn zeigt die Eier und was drin sein kann.
// Das Ei in der Hand benutzen = öffnen. Pro Spieler gibt es nur eine begrenzte Zahl in wenigen Minecraft-Tagen (config.js).
//
// Speicher: Wesen geld:eierhaendler: geld:name · Spieler: geld:eier [[Minecraft-Tag, Anzahl]]

import { Player, system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { UEBERRASCHUNG as U } from "./config.js";
import { abbuchen, fehler, fmt, geldGesperrt, gibItems, inventar, istOperator, ladeJson, saubererText, speichereJson, stand, zeige } from "./konto.js";
import { kasse, setzeKasse } from "./steuern.js";

const HAENDLER = "geld:eierhaendler";
const K_EIER = "geld:eier";
const STANDARD = "Glücksdesign";
const B = "§a[Glück]§f";
const STUFEN = [["haupt", "§6Hauptgewinn"], ["gut", "§dRichtig gut"], ["mittel", "§9Gut"], ["klein", "§2Kleinigkeit"]];
const standName = (e) => String(e.getDynamicProperty("geld:name") ?? STANDARD);
export const eiVon = (typeId) => U.eier.find((x) => `geld:ei_${x.preis}` === typeId);
const prozent = (n) => `${String(Math.round(n * 1000) / 1000).replace(".", ",")} %`;
const niete = (ei) => 100 - Object.values(ei.chancen).reduce((a, b) => a + b, 0);

async function menue(p, titel, body, eintraege) {
  const f = new ActionFormData().title(titel).body(body);
  for (const [t, , bild] of eintraege) f.button(t, bild);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return undefined;
  return eintraege[r.selection]?.[1]();
}

// ---------- Kaufen ----------

function gekauft(p) {
  const heute = world.getDay();
  return ladeJson(p, K_EIER, []).filter(([tag]) => tag > heute - U.tage && tag <= heute);
}
const nochFrei = (p) => U.max - gekauft(p).reduce((s, [, n]) => s + n, 0);
const grenze = `Höchstens ${U.max} Eier in ${U.tage} Minecraft-Tagen.`;

function laden(p, e) {
  if (!e.isValid || geldGesperrt(p)) return undefined;
  /** @type {[string, () => any, string?][]} */
  const a = U.eier.map((ei) => [`Überraschungsei\n§2${fmt(ei.preis)}`, () => eiMenue(p, e, ei), `textures/items/geld_ei_${ei.preis}`]);
  if (istOperator(p)) a.push(["§cStand verwalten (Operator)", () => verwalten(p, e)]);
  return menue(p, `§2${standName(e)}`, `Versuch dein Glück! Je teurer das Ei, desto besser die Chancen.\nKontostand: §a${fmt(stand(p))}§r\n§7${grenze} Du kannst noch ${Math.max(0, nochFrei(p))} kaufen.`, a);
}

function eiMenue(p, e, ei) {
  const wieder = () => eiMenue(p, e, ei);
  /** @type {[string, () => any, string?][]} */
  const a = [[`§2Kaufen für ${fmt(ei.preis)}`, () => kaufen(p, e, ei), `textures/items/geld_ei_${ei.preis}`]];
  for (const [stufe, name] of STUFEN) for (const x of U.preise[stufe]) a.push([`${x.n > 1 ? `${x.n}× ` : ""}${x.name}\n${name}`, wieder, `textures/${x.bild}`]);
  a.push(["§7« Zurück", () => laden(p, e)]);
  const chancen = STUFEN.map(([stufe, name]) => `${name}§r: ${prozent(ei.chancen[stufe])}`).join("\n");
  return menue(p, `Überraschungsei (${fmt(ei.preis)})`, `${chancen}\n§7Leer: ${prozent(niete(ei))}§r\n\nDas alles kann drin sein:`, a);
}

async function kaufen(p, e, ei) {
  const frei = nochFrei(p);
  if (frei < 1) return fehler(p, `Du hast schon genug Eier gekauft. ${grenze}`);
  const leistbar = Math.min(frei, Math.floor(stand(p) / ei.preis));
  if (leistbar < 1) return fehler(p, `Zu wenig Geld: Das Ei kostet ${fmt(ei.preis)}, du hast ${fmt(stand(p))}.`);
  const f = new ModalFormData().title("Überraschungsei kaufen").slider(`Anzahl (je ${fmt(ei.preis)})`, 1, Math.max(2, leistbar), { defaultValue: 1, valueStep: 1 }).submitButton("Kaufen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || !e.isValid) return undefined;
  const n = Math.floor(Number(r.formValues[0]));
  if (!(n >= 1) || n > nochFrei(p)) return fehler(p, `So viele darfst du gerade nicht kaufen. ${grenze}`);
  if (!abbuchen(p, n * ei.preis)) return fehler(p, `Zu wenig Geld für ${n} Eier (${fmt(n * ei.preis)}).`);
  setzeKasse(kasse() + n * ei.preis);
  speichereJson(p, K_EIER, [...gekauft(p), [world.getDay(), n]]);
  gibItems(p, `geld:ei_${ei.preis}`, n);
  return p.sendMessage(`${B} §a${n} ${n === 1 ? "Überraschungsei" : "Überraschungseier"} für ${fmt(n * ei.preis)}. §fIn die Hand nehmen und benutzen, dann geht es auf.`);
}

// ---------- Öffnen ----------

/** Zieht einen Gewinn. zufall: zwei Zahlen von 0 bis unter 1. */
export function ziehe(ei, zufall1 = Math.random(), zufall2 = Math.random()) {
  let rest = zufall1 * 100;
  for (const [stufe] of STUFEN) {
    rest -= ei.chancen[stufe];
    if (rest < 0) return { stufe, ...U.preise[stufe][Math.floor(zufall2 * U.preise[stufe].length)] };
  }
  return undefined;
}

export function oeffneEi(p, typeId) {
  const ei = eiVon(typeId);
  const inv = inventar(p);
  const s = inv.getItem(p.selectedSlotIndex);
  if (!ei || s?.typeId !== typeId || geldGesperrt(p)) return;
  if (s.amount > 1) {
    s.amount -= 1;
    inv.setItem(p.selectedSlotIndex, s);
  } else inv.setItem(p.selectedSlotIndex, undefined);
  const g = ziehe(ei);
  if (!g) {
    p.playSound("random.break");
    return p.sendMessage(`${B} §7Leider leer. Vielleicht beim nächsten Mal!`);
  }
  gibItems(p, g.id, g.n);
  const was = `${g.n > 1 ? `${g.n}× ` : ""}${g.name}`;
  p.sendMessage(`${B} §aIn deinem Ei war: §e${was}§a!`);
  p.playSound(g.stufe === "haupt" ? "random.totem" : "random.levelup");
  if (g.stufe !== "haupt") return;
  for (const x of world.getAllPlayers()) x.sendMessage(`§6§lHauptgewinn!§r §e${p.name}§f hat in einem Überraschungsei gefunden: §d${was}§f!`);
  try {
    p.dimension.spawnParticle("geld:konfetti", { x: p.location.x, y: p.location.y + 4, z: p.location.z });
  } catch {
    // nur Zierde
  }
}

// ---------- Operatoren ----------

export async function standAufstellen(p) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const ort = { x: Math.floor(p.location.x) + 0.5, y: p.location.y, z: Math.floor(p.location.z) + 0.5 };
  const dim = p.dimension;
  const y = p.getRotation().y;
  const r = await zeige(new ModalFormData().title("Stand für Überraschungseier").textField("Der Verkäufer steht dann genau hier und schaut in deine Richtung.\n\nName des Stands", STANDARD, { defaultValue: STANDARD }).submitButton("Aufstellen"), p);
  if (!r || r.canceled || !r.formValues || !istOperator(p)) return undefined;
  const e = dim.spawnEntity(/** @type {any} */ (HAENDLER), ort);
  e.setRotation({ x: 0, y });
  benenne(e, saubererText(r.formValues[0], 30) || STANDARD);
  return p.sendMessage(`${B} §a„${standName(e)}“ ist eröffnet. §7Umbenennen, umsetzen oder schließen: Verkäufer anklicken → Stand verwalten.`);
}

function benenne(e, name) {
  e.setDynamicProperty("geld:name", name);
  e.nameTag = `§a${name}`;
}

function verwalten(p, e) {
  const darf = () => e.isValid && istOperator(p);
  return menue(p, standName(e), "Was möchtest du ändern?", [
    ["Umbenennen", async () => {
      const r = await zeige(new ModalFormData().title("Umbenennen").textField("Name des Stands", "", { defaultValue: standName(e) }).submitButton("Speichern"), p);
      const name = saubererText(r?.formValues?.[0], 30);
      if (name && darf()) benenne(e, name);
    }],
    ["Zu mir holen\n§8Der Verkäufer steht dann, wo du gerade stehst", () => {
      if (darf()) e.teleport({ x: Math.floor(p.location.x) + 0.5, y: p.location.y, z: Math.floor(p.location.z) + 0.5 });
    }],
    ["§cStand schließen", () => menue(p, "Sicher?", "Der Verkäufer verschwindet. Gekaufte Eier lassen sich weiter öffnen.", [
      ["§cSchließen", () => {
        if (!darf()) return;
        p.sendMessage(`${B} „${standName(e)}“ ist geschlossen.`);
        e.remove();
      }],
      ["Abbrechen", () => undefined],
    ])],
    ["§7« Zurück", () => laden(p, e)],
  ]);
}

// ---------- Start ----------

export function initUeberraschung() {
  const letzter = new Map(); // Spieler-ID → Tick: Ein Klick kann zwei Ereignisse auslösen
  const einmal = (p, e) => {
    if (system.currentTick - (letzter.get(p.id) ?? -99) < 5) return;
    letzter.set(p.id, system.currentTick);
    void laden(p, e);
  };
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    if (ev.target.typeId !== HAENDLER) return;
    ev.cancel = true;
    const { player: p, target: e } = ev;
    system.run(() => einmal(p, e));
  });
  world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: e }) => {
    if (p instanceof Player && e.isValid && e.typeId === HAENDLER) einmal(p, e);
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => letzter.delete(playerId));
}

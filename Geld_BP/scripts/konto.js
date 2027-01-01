// Konto, Speicher und kleine Hilfen, die alle Module brauchen.
// Kontostand (Bargeld) = Scoreboard-Objective "geld" – dadurch steht er automatisch
// unter dem Spielernamen (BelowName). Rechts am Bildschirm zeigt ihn hud.js.

import {
  world,
  system,
  DisplaySlotId,
  CommandPermissionLevel,
  PlayerPermissionLevel,
  ItemStack,
  Player,
} from "@minecraft/server";
import { FormCancelationReason } from "@minecraft/server-ui";
import { fliege, SCHEIN_MINUS, SCHEIN_PLUS } from "./partikel.js";

const OBJ_ID = "geld";
const MAX_GELD = 2000000000; // Scoreboard-Grenze ~2,1 Mrd.
let obj;

export function initKonto() {
  const sb = world.scoreboard;
  obj = sb.getObjective(OBJ_ID) ?? sb.addObjective(OBJ_ID, "§a$");
  sb.setObjectiveAtDisplaySlot(DisplaySlotId.BelowName, { objective: obj });
  // Rechts zeigt hud.js den eigenen Kontostand (weiß, mit Punkten) statt der roten Sidebar.
  sb.clearObjectiveAtDisplaySlot(DisplaySlotId.Sidebar);
}

// ---------- Speicher ----------

export function ladeJson(quelle, key, standard = {}) {
  const raw = quelle.getDynamicProperty(key);
  if (typeof raw !== "string") return standard;
  try {
    return JSON.parse(raw) ?? standard;
  } catch {
    return standard;
  }
}

export function speichereJson(quelle, key, wert) {
  quelle.setDynamicProperty(key, wert === undefined ? undefined : JSON.stringify(wert));
}

export function ladeZahl(key, standard = 0) {
  const v = world.getDynamicProperty(key);
  return typeof v === "number" ? v : standard;
}

export function speichereZahl(key, wert) {
  world.setDynamicProperty(key, wert);
}

// ---------- Geld ----------

const begrenze = (n) => Math.max(0, Math.min(MAX_GELD, Math.floor(n)));

export function fmt(n) {
  const s = String(Math.trunc(n));
  const neg = s.startsWith("-");
  const ziffern = neg ? s.slice(1) : s;
  return (neg ? "-" : "") + ziffern.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " $";
}

/** Kontostand eines Spielers oder einer Scoreboard-Identität. */
export function stand(wer) {
  try {
    return obj.getScore(wer) ?? 0;
  } catch {
    return 0;
  }
}

export function setze(wer, betrag) {
  obj.setScore(wer, begrenze(betrag));
}

/** Geldscheine fliegen weg: einfach bei Einnahmen, mit Minus bei Ausgaben. */
function zeigeScheine(wer, delta) {
  if (delta && wer instanceof Player) fliege(wer, delta > 0 ? SCHEIN_PLUS : SCHEIN_MINUS);
}

export function buchen(wer, delta) {
  setze(wer, stand(wer) + delta);
  zeigeScheine(wer, delta);
  return stand(wer);
}

/** Zieht den Betrag ab, wenn genug da ist. */
export function abbuchen(wer, betrag) {
  const s = stand(wer);
  if (s < betrag) return false;
  setze(wer, s - betrag);
  zeigeScheine(wer, -betrag);
  return true;
}

/** Merkt sich, wer ein Spieler ist – reicht, um ihm später Geld zu schicken, auch offline. */
export function ref(p) {
  return { id: p.id, sb: p.scoreboardIdentity?.id, name: p.name };
}

export function onlineSpieler(id) {
  return world.getAllPlayers().find((p) => p.id === id);
}

const K_BEKANNT = "geld:bekannt"; // { <id>: { name, sb } } – jeder, der schon einmal da war
export function merkeSpieler(r) {
  const b = ladeJson(world, K_BEKANNT);
  if (b[r.id]?.name === r.name && b[r.id]?.sb === r.sb) return;
  b[r.id] = { name: r.name, sb: r.sb };
  speichereJson(world, K_BEKANNT, b);
}
/** Alle bekannten Spieler, auch offline: [{ id, name, sb }] */
export function bekannteSpieler() {
  return Object.entries(ladeJson(world, K_BEKANNT))
    .map(([id, x]) => ({ id, ...x }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Freitext von Spielern: ohne Farbcodes und Zeilenumbrüche, begrenzte Länge. */
export const saubererText = (v, max) => String(v ?? "").replace(/§./g, "").replace(/\s+/g, " ").trim().slice(0, max);

function identitaet(sbId) {
  if (sbId === undefined) return undefined;
  return obj.getParticipants().find((i) => i.id === sbId);
}

/** Geld gutschreiben – online sofort, offline über die Scoreboard-Identität, notfalls beim nächsten Login. */
export function gutschreiben(r, betrag) {
  const p = onlineSpieler(r.id);
  if (p) return buchen(p, betrag);
  const i = identitaet(r.sb);
  if (i) {
    setze(i, stand(i) + betrag);
    return;
  }
  const offen = ladeJson(world, "geld:offen");
  offen[r.id] = (offen[r.id] ?? 0) + betrag;
  speichereJson(world, "geld:offen", offen);
}

/** Bargeld eines Spielers, auch wenn er offline ist. */
export function standVon(r) {
  const ziel = onlineSpieler(r.id) ?? identitaet(r.sb);
  return ziel ? stand(ziel) : 0;
}

/** Zieht bis zu `betrag` ab (nie unter 0) und gibt zurück, wie viel tatsächlich abgebucht wurde. */
export function abbuchenBis(r, betrag) {
  const ziel = onlineSpieler(r.id) ?? identitaet(r.sb);
  if (!ziel) return 0;
  const s = stand(ziel);
  const b = Math.min(s, betrag);
  if (b > 0) setze(ziel, s - b);
  zeigeScheine(ziel, -b);
  return b;
}

export function offeneGutschriftenAuszahlen(p) {
  const offen = ladeJson(world, "geld:offen");
  const betrag = offen[p.id];
  if (!betrag) return;
  delete offen[p.id];
  speichereJson(world, "geld:offen", offen);
  buchen(p, betrag);
  p.sendMessage(`§aGutschrift während du offline warst: §e${fmt(betrag)}`);
}

// ---------- Spieler ----------

export function istOperator(p) {
  try {
    return (
      p.playerPermissionLevel === PlayerPermissionLevel.Operator ||
      p.commandPermissionLevel >= CommandPermissionLevel.GameDirectors
    );
  } catch {
    return false;
  }
}

export const TAG_SPERRE_GELD = "sperre_geld";
export const TAG_SPERRE_TP = "sperre_teleport"; // wird vom Teleport-Pack geprüft

/** true (mit Meldung), wenn dem Spieler das Geldsystem gesperrt ist (Operator oder Urteil). */
export function geldGesperrt(p) {
  if (!p.hasTag(TAG_SPERRE_GELD)) return false;
  fehler(p, "Das Geldsystem ist dir gerade gesperrt.");
  return true;
}

export function fehler(p, text) {
  p.sendMessage(`§c${text}`);
}

export function inventar(p) {
  return p.getComponent("minecraft:inventory")?.container;
}

/** Items geben; was nicht ins Inventar passt, fällt vor die Füße. */
export function gibStack(p, stack) {
  const rest = inventar(p)?.addItem(stack);
  if (rest) p.dimension.spawnItem(rest, p.location);
}

export function gibItems(p, typeId, anzahl) {
  const max = new ItemStack(typeId).maxAmount;
  while (anzahl > 0) {
    const n = Math.min(max, anzahl);
    gibStack(p, new ItemStack(typeId, n));
    anzahl -= n;
  }
}

/** Zählt normale (nicht gesperrte) Items eines Typs im Inventar. */
export function zaehle(p, typeId) {
  const inv = inventar(p);
  let n = 0;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s && s.typeId === typeId && s.lockMode === "none") n += s.amount;
  }
  return n;
}

export function entferne(p, typeId, anzahl) {
  const inv = inventar(p);
  for (let i = 0; i < inv.size && anzahl > 0; i++) {
    const s = inv.getItem(i);
    if (!s || s.typeId !== typeId || s.lockMode !== "none") continue;
    const n = Math.min(s.amount, anzahl);
    anzahl -= n;
    if (n === s.amount) inv.setItem(i, undefined);
    else {
      s.amount -= n;
      inv.setItem(i, s);
    }
  }
}

/** Übersetzter Item-Name als RawMessage-Teil. */
export function itemName(stack) {
  return { translate: stack.localizationKey };
}

// ---------- Formulare ----------

const warte = (ticks) => new Promise((res) => system.runTimeout(() => res(undefined), ticks));

/** Formular zeigen; solange der Chat noch offen ist (UserBusy), erneut versuchen. */
export async function zeige(form, p) {
  for (let i = 0; i < 40; i++) {
    if (!p.isValid) return undefined;
    let r;
    try {
      r = await form.show(p);
    } catch {
      return undefined; // Spieler hat sich bei offenem Menü ausgeloggt
    }
    if (r.canceled && r.cancelationReason === FormCancelationReason.UserBusy) {
      await warte(10);
      continue;
    }
    return r;
  }
  return undefined;
}

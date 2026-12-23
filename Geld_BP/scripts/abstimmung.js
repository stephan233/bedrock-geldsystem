// Abstimmungen: Ein Operator stellt eine Frage mit 2–5 Antworten und einer Laufzeit. Die Wahl ist geheim.
// Sie endet, wenn alle Spieler abgestimmt haben, die gerade online sind, wenn die Zeit um ist
// oder wenn ein Operator sie beendet. Das Ergebnis sehen nur Operatoren.
//
// Speicher (Welt): geld:abstimmung { frage, optionen, ende (ms), von: { id, name }, zahlen, dabei: [<id>] }, geld:abstimmungAlt (Text)

import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { fehler, istOperator, ladeJson, saubererText, speichereJson, zeige } from "./konto.js";
import { hinweis } from "./bank.js";

const K = "geld:abstimmung";
const K_ALT = "geld:abstimmungAlt";
const A = "§3Abstimmung§r";
const MAX_MINUTEN = 1440;

const laden = () => ladeJson(world, K, null);
const speichern = (a) => speichereJson(world, K, a ?? undefined);
export const darfAbstimmen = (p) => {
  const a = laden();
  return a !== null && !a.dabei.includes(p.id);
};

function restzeit(a) {
  const min = Math.max(1, Math.ceil((a.ende - Date.now()) / 60000));
  return min >= 120 ? `${Math.round(min / 60)} Stunden` : `${min} Min.`;
}

/** Für Operatoren die Verwaltung, für alle anderen der Stimmzettel (Shop-Knopf und /abstimmen). */
export function abstimmungMenue(p) {
  return istOperator(p) ? verwalten(p) : abstimmen(p);
}

export async function abstimmen(p) {
  const a = laden();
  if (!a) return p.sendMessage(`${A} §7Gerade läuft keine Abstimmung.`);
  if (a.dabei.includes(p.id)) return p.sendMessage(`${A} §7Du hast schon abgestimmt.`);
  const f = new ActionFormData().title("§3Abstimmung").body(`§l${a.frage}§r\n\n§7Geheime Wahl, noch ${restzeit(a)}. Du kannst deine Stimme nicht mehr ändern.`);
  for (const o of a.optionen) f.button(o);
  const r = await zeige(f, p);
  if (!p.isValid) return;
  if (!r || r.canceled || r.selection === undefined) return p.sendMessage(`${A} §7Später abstimmen: §e/abstimmen`);
  const jetzt = laden();
  if (!jetzt || jetzt.start !== a.start) return fehler(p, "Diese Abstimmung ist schon vorbei.");
  if (jetzt.dabei.includes(p.id)) return;
  jetzt.dabei.push(p.id);
  jetzt.zahlen[r.selection] += 1;
  speichern(jetzt);
  p.sendMessage(`${A} §aDeine Stimme zählt. Danke!`);
}

function ergebnis(a, grund) {
  const summe = a.zahlen.reduce((s, x) => s + x, 0);
  return [
    `§6Ergebnis: „${a.frage}“ §7(${grund})`,
    ...a.optionen.map((o, i) => `§f- ${o}: §e${a.zahlen[i]}§7 (${summe ? Math.round((a.zahlen[i] / summe) * 100) : 0} %)`),
    `§7Abgegebene Stimmen: ${summe}`,
  ].join("\n");
}

function beenden(a, grund) {
  const text = ergebnis(a, grund);
  speichern(null);
  world.setDynamicProperty(K_ALT, text);
  hinweis(a.von.id, text, A);
  for (const p of world.getAllPlayers()) {
    if (p.id === a.von.id) continue;
    p.sendMessage(`${A} ${istOperator(p) ? text : "§7Die Abstimmung ist beendet."}`);
  }
}

async function verwalten(p) {
  const a = laden();
  const knoepfe = [];
  const alt = world.getDynamicProperty(K_ALT);
  const f = new ActionFormData()
    .title("§3Abstimmungen")
    .body(
      a
        ? `§f„${a.frage}“\n§7von ${a.von.name}, noch ${restzeit(a)}\n§fAbgestimmt: §e${a.dabei.length}`
        : `§7Gerade läuft keine Abstimmung.${typeof alt === "string" ? `\n\n§fLetztes Mal:\n${alt}` : ""}`
    );
  const knopf = (text, tun) => {
    f.button(text);
    knoepfe.push(tun);
  };
  if (!a) knopf("§2Neue Abstimmung", () => neu(p));
  else {
    if (!a.dabei.includes(p.id)) knopf("§2Selbst abstimmen", () => abstimmen(p));
    const noch = (tun) => () => {
      const b = laden();
      if (!b || b.start !== a.start) return fehler(p, "Diese Abstimmung ist schon vorbei.");
      tun(b);
    };
    knopf("§6Jetzt beenden\n§8und Ergebnis zeigen", noch((b) => beenden(b, `beendet von ${p.name}`)));
    knopf(
      "§cAbbrechen\n§8ohne Ergebnis",
      noch(() => {
        speichern(null);
        for (const s of world.getAllPlayers()) s.sendMessage(`${A} §cDie Abstimmung wurde abgebrochen.`);
      })
    );
  }
  knopf("§7Schließen", () => undefined);
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  return knoepfe[r.selection]?.();
}

async function neu(p) {
  const f = new ModalFormData().title("§3Neue Abstimmung").textField("Frage", "z. B. Welches Minispiel am Samstag?", { defaultValue: "" });
  for (let i = 1; i <= 5; i++) f.textField(`Antwort ${i}${i > 2 ? " (freiwillig)" : ""}`, "", { defaultValue: "" });
  f.textField(`Laufzeit in Minuten (1–${MAX_MINUTEN})\n§7Sie endet früher, sobald alle abgestimmt haben, die online sind.`, "z. B. 10", { defaultValue: "10" }).submitButton("Starten");
  const r = await zeige(f, p);
  if (!r || r.canceled) return;
  const w = r.formValues ?? [];
  const frage = saubererText(w[0], 150);
  const optionen = [1, 2, 3, 4, 5].map((i) => saubererText(w[i], 60)).filter((x) => x);
  const minuten = Number(String(w[6] ?? "").trim());
  if (!frage) return fehler(p, "Bitte eine Frage eingeben.");
  if (optionen.length < 2) return fehler(p, "Es braucht mindestens 2 Antworten.");
  if (!(Number.isInteger(minuten) && minuten >= 1 && minuten <= MAX_MINUTEN)) return fehler(p, `Laufzeit: 1 bis ${MAX_MINUTEN} Minuten.`);
  if (laden()) return fehler(p, "Es läuft schon eine Abstimmung.");
  const start = Date.now();
  speichern({ start, frage, optionen, ende: start + minuten * 60000, von: { id: p.id, name: p.name }, zahlen: optionen.map(() => 0), dabei: [] });
  for (const s of world.getAllPlayers()) {
    s.sendMessage(`${A} §e${p.name} fragt: „${frage}“ §7(${minuten} Min.) – §e/abstimmen`);
    abstimmen(s);
  }
}

export function abstimmungLogin(p) {
  if (darfAbstimmen(p)) p.sendMessage(`${A} §eEs läuft eine Abstimmung: „${laden().frage}“ – §6/abstimmen`);
}

export function initAbstimmung() {
  system.runInterval(() => {
    const a = laden();
    if (!a) return;
    const online = world.getAllPlayers();
    if (Date.now() >= a.ende) beenden(a, "Zeit ist um");
    else if (a.dabei.length > 0 && online.length > 0 && online.every((p) => a.dabei.includes(p.id))) beenden(a, "alle haben abgestimmt");
  }, 40);
}

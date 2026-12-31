// /whisper: jemandem etwas zuflüstern, nur er sieht es (wie das eingebaute /msg). /werbung: Angebot an alle.
// Befehle nehmen ohne Anführungszeichen nur einfache Wörter an. Ohne Text öffnet sich deshalb ein Eingabefenster.

import { world } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { WERBUNG_PAUSE } from "./config.js";
import { fehler, geldGesperrt, saubererText, zeige } from "./konto.js";

export const WOERTER = 8; // so viele Wörter gehen direkt im Befehl (Minecraft erlaubt 8 Angaben, bei /whisper zählt der Spieler mit)
const zuletzt = new Map(); // Spieler-ID → Zeitpunkt der letzten Werbung

async function text(p, woerter, titel, beispiel, max) {
  const direkt = woerter.filter((w) => w !== undefined).join(" ");
  if (direkt) return saubererText(direkt, max);
  const f = new ModalFormData().title(titel).textField(`Text (höchstens ${max} Zeichen)`, beispiel).submitButton("Senden");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return undefined;
  const t = saubererText(r.formValues[0], max);
  if (!t) fehler(p, "Du hast nichts eingegeben.");
  return t;
}

export async function fluestern(p, ziele, ...woerter) {
  if (!Array.isArray(ziele) || ziele.length !== 1) return fehler(p, "Bitte genau einen Spieler angeben, der online ist.");
  const z = ziele[0];
  if (z.id === p.id) return fehler(p, "Du flüsterst mit dir selbst?");
  const t = await text(p, woerter, `${z.name} zuflüstern`, "z. B. Treffen am Brunnen!", 200);
  if (!t) return;
  if (!z.isValid) return fehler(p, "Der Spieler ist nicht mehr online.");
  z.sendMessage(`§d§o${p.name} hat dir zugeflüstert:§r §7${t}`);
  p.sendMessage(`§d§oDu hast ${z.name} zugeflüstert:§r §7${t}`);
}

export async function werben(p, ...woerter) {
  const warten = () => Math.ceil(((zuletzt.get(p.id) ?? 0) + WERBUNG_PAUSE * 1000 - Date.now()) / 1000);
  const zuFrueh = () => fehler(p, `Du kannst in ${warten()} Sekunden wieder werben.`);
  if (warten() > 0) return zuFrueh();
  const t = await text(p, woerter, "Werbung", "z. B. 64 Eichenholz für nur 100 $!", 150);
  if (!t || geldGesperrt(p)) return;
  if (warten() > 0) return zuFrueh();
  zuletzt.set(p.id, Date.now());
  for (const s of world.getAllPlayers()) s.sendMessage(`§6§l[Werbung]§r §e${p.name}:§f ${t}`);
}

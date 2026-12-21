// Kontoanzeige rechts am Bildschirm: weiß, mit Tausenderpunkten.
// Die Sidebar des Spiels zeigt Zahlen immer rot und ohne Punkte. Deshalb schickt das Skript
// jedem Spieler einen unsichtbaren Titel mit Kennung. Das Resource Pack
// (Geld_RP/ui/hud_screen.json) blendet Titel mit dieser Kennung in der Mitte aus und
// zeigt ihren Text stattdessen rechts an.
// Sparsam: Es wird nur gesendet, wenn sich der Betrag ändert, sonst alle 30 Sekunden
// (der Titel bleibt 60 Sekunden stehen, läuft also nie ab).

import { world, system } from "@minecraft/server";
import { stand, fmt } from "./konto.js";

export const HUD_KENNUNG = "GELDHUD:"; // muss gleich sein wie in hud_screen.json
const AUS = "geld:hudAus"; // Spieler-Eigenschaft: Anzeige abgeschaltet
const AUFFRISCHEN = 600; // Ticks
const STEHEN = 1200; // Ticks

const zuletzt = new Map(); // Spieler-ID → { text, tick }

export function hudAn(p) {
  return p.getDynamicProperty(AUS) !== true;
}

export function schalteHud(p) {
  const an = !hudAn(p);
  p.setDynamicProperty(AUS, an ? undefined : true);
  zuletzt.delete(p.id);
  if (!an) p.onScreenDisplay.setTitle(" ", { fadeInDuration: 0, stayDuration: 0, fadeOutDuration: 0 });
  return an;
}

export function initHud() {
  world.afterEvents.playerSpawn.subscribe(({ player }) => zuletzt.delete(player.id));
  world.afterEvents.playerLeave.subscribe(({ playerId }) => zuletzt.delete(playerId));
  system.runInterval(() => {
    const jetzt = system.currentTick;
    for (const p of world.getAllPlayers()) {
      if (!hudAn(p)) continue;
      const text = `${HUD_KENNUNG}§fKonto: ${fmt(stand(p))}`;
      const z = zuletzt.get(p.id);
      if (z && z.text === text && jetzt - z.tick < AUFFRISCHEN) continue;
      try {
        p.onScreenDisplay.setTitle(text, { fadeInDuration: 0, stayDuration: STEHEN, fadeOutDuration: 0 });
        zuletzt.set(p.id, { text, tick: jetzt });
      } catch {
        // Spieler gerade beim Ein-/Ausloggen
      }
    }
  }, 20);
}

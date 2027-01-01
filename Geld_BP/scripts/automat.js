// Geldautomat: zwei Blöcke hoch (geld:automat unten, geld:automat_oben oben).
// Operatoren stellen ihn auf (Item mit /automat); Spieler nur nach genehmigtem Antrag.
// Abbauen nur Operatoren. Drehen: Operatoren (schleichen + anklicken), Bankdirektor (mit der Kreditkarte anklicken). Alle anderen öffnen per Klick das Bankmenü.

import { world, system, BlockPermutation, MolangVariableMap, Player } from "@minecraft/server";
import { istOperator, fehler, gibItems } from "./konto.js";
import { bankMenue } from "./bank.js";
import { NAMEN } from "./namen.js";
import { istBankdirektor } from "./berufe.js";
import { merkeDrehung } from "./kreditkarte.js";
import { darfAutomatAufstellen, automatAufgestellt } from "./antraege.js";

export const AUTOMAT = "geld:automat";
const KREDITKARTE = "geld:kreditkarte";
const OBEN = "geld:automat_oben";
const istAutomat = (b) => b?.typeId === AUTOMAT || b?.typeId === OBEN;

function setze(block, typ, richtung) {
  block.setPermutation(BlockPermutation.resolve(typ, /** @type {any} */ ({ "geld:richtung": richtung })));
}

/** Vorderseite zeigt zum Spieler, der den Automaten aufstellt. */
export function richtungZu(p) {
  const v = p.getViewDirection();
  if (Math.abs(v.x) > Math.abs(v.z)) return v.x > 0 ? 1 : 3;
  return v.z > 0 ? 0 : 2;
}

function teile(block) {
  if (block.typeId === AUTOMAT) return { unten: block, oben: block.above() };
  return { unten: block.below(), oben: block };
}

// Wohin die Vorderseite zeigt, je geld:richtung
export const VORNE = [{ x: 0, z: -1 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 1, z: 0 }];

/** Geldscheinbündel fliegen vorn aus dem Automaten (Partikel in Geld_RP/particles). */
function geldscheine(block) {
  try {
    const { unten } = teile(block);
    if (unten?.typeId !== AUTOMAT) return;
    const v = VORNE[Number(unten.permutation.getState(/** @type {any} */ ("geld:richtung"))) || 0];
    const vars = new MolangVariableMap();
    vars.setFloat("variable.vorne_x", v.x);
    vars.setFloat("variable.vorne_z", v.z);
    const { x, y, z } = unten.location;
    unten.dimension.spawnParticle("geld:geldscheine", { x: x + 0.5 + v.x * 0.6, y: y + 0.3, z: z + 0.5 + v.z * 0.6 }, vars);
  } catch (e) {
    console.warn(`[Geldsystem] Geldschein-Partikel: ${e}`); // nur Zierde, das Geld ist schon ausgezahlt
  }
}

export function initAutomat() {
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (block.typeId !== AUTOMAT) return;
    const zurueck = (text) => {
      block.setType("minecraft:air");
      gibItems(p, AUTOMAT, 1);
      fehler(p, text);
    };
    const op = istOperator(p);
    if (!op && !darfAutomatAufstellen(p))
      return zurueck("Geldautomaten stellen nur Operatoren auf. Du kannst einen beantragen: Shop → Beantragen und Anklage.");
    const oben = block.above();
    if (!oben || !oben.isAir) return zurueck("Der Geldautomat ist 2 Blöcke hoch – darüber muss Platz sein.");
    if (!op) automatAufgestellt(p);
    const r = richtungZu(p);
    setze(block, AUTOMAT, r);
    setze(oben, OBEN, r);
    p.sendMessage(`§2${NAMEN.kurz}§f: Geldautomat aufgestellt. §7Falsch herum? Schleichen + anklicken dreht ihn.`);
  });

  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    if (!istAutomat(ev.block)) return;
    if (!istOperator(ev.player)) {
      ev.cancel = true;
      const p = ev.player;
      system.run(() => fehler(p, "Geldautomaten können nur Operatoren abbauen."));
    }
  });

  world.afterEvents.playerBreakBlock.subscribe(({ player: p, block, brokenBlockPermutation: alt }) => {
    if (alt.type.id !== AUTOMAT && alt.type.id !== OBEN) return;
    const anderer = alt.type.id === AUTOMAT ? block.above() : block.below();
    if (istAutomat(anderer)) anderer.setType("minecraft:air");
    gibItems(p, AUTOMAT, 1);
  });

  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!istAutomat(ev.block)) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const p = ev.player;
    const block = ev.block;
    const mitKarte = ev.itemStack?.typeId === KREDITKARTE;
    system.run(() => {
      if (!(p instanceof Player)) return;
      if (mitKarte) merkeDrehung(p);
      if ((p.isSneaking && istOperator(p)) || (mitKarte && istBankdirektor(p))) {
        const { unten, oben } = teile(block);
        const r = ((Number(unten?.permutation.getState(/** @type {any} */ ("geld:richtung"))) || 0) + 1) % 4;
        if (unten?.typeId === AUTOMAT) setze(unten, AUTOMAT, r);
        if (oben?.typeId === OBEN) setze(oben, OBEN, r);
        return;
      }
      bankMenue(p, { geldscheine: () => geldscheine(block) });
    });
  });
}

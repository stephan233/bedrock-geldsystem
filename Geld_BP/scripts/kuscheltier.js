// Kuscheltiere kann man nicht kaufen, nur Operatoren verschenken sie (Shop → Verschenken), ebenso die Sprenkel-Werkzeuge.
// Es sind kleine Blöcke zum Hinstellen. Mit dem Kuscheltier ein Bett anklicken legt es aufs Kissen.

import { BlockPermutation, ItemStack, system, world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { entferne, fehler, gibItems, inventar, istOperator, zeige } from "./konto.js";
import { WERKZEUGE } from "./werkzeuge.js";
import { EXTRA_FIGUREN, EXTRA_KUSCHELTIERE } from "./extras.js";
import { darfBauen, verboten } from "./bereiche.js";
import { richtungZu, VORNE } from "./automat.js";

const TIERE = {
  "geld:kuscheltier": "Creeper",
  "geld:kuschel_schattenling": "Schattenling",
  "geld:kuschel_hai": "Hai",
  "geld:kuschel_wolf": "Wolf",
  "geld:kuschel_schwein": "Schwein",
  ...EXTRA_KUSCHELTIERE,
};
const istTier = (typeId) => Object.hasOwn(TIERE, typeId ?? "");
const BETT = "minecraft:bed";
const RINGSUM = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];

function setze(block, typeId, richtung, imBett) {
  block.setPermutation(BlockPermutation.resolve(typeId, /** @type {any} */ ({ "geld:richtung": richtung, "geld:bett": imBett })));
}
const istKissen = (b) => b.permutation.getState("head_piece_bit") === true;
const bettrichtung = (b) => b.permutation.getState("direction");

/** Beide Hälften des Betts und die Richtung vom Fuß zum Kissen. */
function bettVon(block) {
  const kissen = istKissen(block);
  for (const v of RINGSUM) {
    const b = block.offset({ x: v.x, y: 0, z: v.z });
    if (b?.typeId !== BETT || istKissen(b) === kissen || bettrichtung(b) !== bettrichtung(block)) continue;
    return kissen ? { kopf: block, zum: { x: -v.x, z: -v.z } } : { kopf: b, zum: v };
  }
  return undefined;
}

function insBett(p, block) {
  const bett = bettVon(block);
  const platz = bett?.kopf.above();
  if (!platz?.isAir) return;
  const inHand = inventar(p)?.getItem(p.selectedSlotIndex);
  if (!istTier(inHand?.typeId)) return;
  if (!darfBauen(p, platz)) return verboten(p, platz);
  // Im Bett liegt der Kopf auf der Rückseite, daher zeigt „vorne“ zum Fußende
  const r = VORNE.findIndex((v) => v.x === -bett.zum.x && v.z === -bett.zum.z);
  setze(platz, inHand.typeId, Math.max(0, r), true);
  if (p.getGameMode() !== "Creative") entferne(p, inHand.typeId, 1);
}

/** Nur Operatoren: ein Kuscheltier, eine Figur oder ein Sprenkel-Werkzeug an einen Spieler geben, der online ist. */
export async function verschenkeKuscheltier(p, zurueck) {
  if (!istOperator(p)) return fehler(p, "Nur für Operatoren.");
  const liste = [...Object.entries(TIERE), ...Object.entries(EXTRA_FIGUREN).map(([id, x]) => [id, x.name]), ...Object.entries(WERKZEUGE)];
  const f = new ActionFormData().title("Verschenken").body("Was? Im Shop gibt es sie nicht zu kaufen.");
  for (const [id, name] of liste) f.button(name, `textures/items/${id.replace(":", "_")}`);
  f.button("§7« Zurück");
  const r = await zeige(f, p);
  if (!r || r.canceled || r.selection === undefined) return;
  const wahl = liste[r.selection];
  if (!wahl) return zurueck?.(p);
  const da = world.getAllPlayers();
  const g = new ActionFormData().title(wahl[1]).body("Für wen? Der Spieler muss online sein.");
  for (const x of da) g.button(x.name);
  const rg = await zeige(g, p);
  if (!rg || rg.canceled || rg.selection === undefined || !istOperator(p)) return;
  const z = da[rg.selection];
  if (!z?.isValid) return fehler(p, "Der Spieler ist nicht mehr da.");
  gibItems(z, wahl[0], 1);
  z.sendMessage(`§aDu hast ein Geschenk bekommen: §e${wahl[1]}§a!`);
  if (z.id !== p.id) p.sendMessage(`§a${wahl[1]} an ${z.name} verschenkt.`);
}

export function initKuscheltier() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!istTier(ev.itemStack?.typeId) || ev.block.typeId !== BETT) return;
    ev.cancel = true; // nicht schlafen gehen
    const { player: p, block } = ev;
    if (ev.isFirstEvent) system.run(() => insBett(p, block));
  });
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (istTier(block.typeId)) setze(block, block.typeId, richtungZu(p), false);
  });
  // Bett weg → Kuscheltier fällt herunter
  world.afterEvents.playerBreakBlock.subscribe(({ block, brokenBlockPermutation: alt }) => {
    if (alt.type.id !== BETT) return;
    for (const v of [{ x: 0, z: 0 }, ...RINGSUM]) {
      const b = block.offset({ x: v.x, y: 1, z: v.z });
      if (!istTier(b?.typeId) || b.permutation.getState(/** @type {any} */ ("geld:bett")) !== true || b.below()?.typeId === BETT) continue;
      const typeId = b.typeId;
      b.setType("minecraft:air");
      b.dimension.spawnItem(new ItemStack(typeId, 1), b.center());
    }
  });
}

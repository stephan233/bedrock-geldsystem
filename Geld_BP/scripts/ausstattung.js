// Sorgt dafür, dass jeder Spieler immer genau einen Geldbeutel hat und die Ämter ihre Kleidung:
// Bürgermeister den Zylinder, Richter Perücke und Hammer, Bankdirektor Schnurrbart und Kreditkarte.
// Der Weihnachtsmann trägt ein ganzes Kostüm, der Präsident Anzug und graue Haare.
// Der Winterdienst (gekaufter Beruf) bekommt die Wintermütze, der Minengräber den Grubenhelm, der Fischer den Fischerhut,
// der Restaurantbetreiber Kochmütze und Kochlöffel, der Makler Hemd und Krawatte. Wer Amt oder Beruf verliert, verliert auch die Kleidung.
// Ist das Inventar voll, wird gewartet, bis ein Platz frei ist – nichts fällt auf den Boden.

import { world, system, EquipmentSlot, ItemLockMode, ItemStack, Player } from "@minecraft/server";
import { inventar } from "./konto.js";
import { gewerbeVon, istBankdirektor, istBuergermeister, istPraesident, istRichter, istWeihnachtsmann, zeigeRang } from "./berufe.js";

import { HANDSCHELLEN, istGefangen } from "./gefaengnis.js";
import { KOCHLOEFFEL } from "./restaurant.js";

export const SHOP_ITEM = "geld:shop";
const ZYLINDER = "geld:zylinder";
const PERUECKE = "geld:peruecke";
const HAMMER = "geld:hammer";
const SCHNURRBART = "geld:schnurrbart";
const MUETZE = "geld:wintermuetze";
const KOCHMUETZE = "geld:kochmuetze";
const FISCHERHUT = "geld:fischerhut";
const HEMD = "geld:maklerhemd";
const GRUBENHELM = "geld:grubenhelm";
const ANZUG = [
  ["geld:graue_haare", EquipmentSlot.Head],
  ["geld:anzug", EquipmentSlot.Chest],
  ["geld:anzughose", EquipmentSlot.Legs],
];
const KOSTUEM = [
  ["geld:weihnachtsmuetze", EquipmentSlot.Head],
  ["geld:weihnachtsjacke", EquipmentSlot.Chest],
  ["geld:weihnachtshose", EquipmentSlot.Legs],
  ["geld:weihnachtsstiefel", EquipmentSlot.Feet],
];
export const KREDITKARTE = "geld:kreditkarte";
const gemeldet = new Set(); // Spieler-IDs, die schon auf das volle Inventar hingewiesen wurden

const ruestung = (p) => p.getComponent("minecraft:equippable");
const amMauszeiger = (p) => p.getComponent("minecraft:cursor_inventory")?.item?.typeId;

/** Festes Item: bleibt im Inventar, auch nach dem Tod. */
function fest(typeId) {
  const s = new ItemStack(typeId, 1);
  s.lockMode = ItemLockMode.inventory;
  s.keepOnDeath = true;
  return s;
}

/** Behält höchstens `behalten` Items dieses Typs und gibt zurück, wie viele es noch sind. */
function begrenze(p, typeId, behalten) {
  const inv = inventar(p);
  let n = 0;
  for (let i = 0; i < inv.size; i++) {
    if (inv.getItem(i)?.typeId !== typeId) continue;
    if (n < behalten) n++;
    else inv.setItem(i, undefined);
  }
  return n;
}

export function pruefeGeldbeutel(p) {
  if (amMauszeiger(p) === SHOP_ITEM) return; // wird gerade verschoben
  if (begrenze(p, SHOP_ITEM, 1) > 0) return;
  const inv = inventar(p);
  if (inv.emptySlotsCount > 0) {
    inv.addItem(fest(SHOP_ITEM));
    if (gemeldet.delete(p.id)) p.sendMessage("§aDa ist dein §6Geldbeutel§a!");
  } else if (!gemeldet.has(p.id)) {
    gemeldet.add(p.id);
    p.sendMessage("§eDein Inventar ist voll. Mach einen Platz frei, dann bekommst du den §6Geldbeutel§e. Bis dahin geht §f/shop§e.");
  }
}

/** Kleidung eines Amts: anziehen, wenn der Platz frei ist, sonst ins Inventar. */
function pruefeKleidung(p, typeId, darf, slot = EquipmentSlot.Head) {
  if (amMauszeiger(p) === typeId) return;
  const k = ruestung(p);
  const traegt = k?.getEquipment(slot);
  const angezogen = traegt?.typeId === typeId;
  if (!darf && angezogen) k.setEquipment(slot, undefined);
  if (!darf || angezogen) {
    begrenze(p, typeId, 0);
    return;
  }
  if (begrenze(p, typeId, 1) > 0) return;
  if (!traegt && k) k.setEquipment(slot, fest(typeId));
  else if (inventar(p).emptySlotsCount > 0) inventar(p).addItem(fest(typeId));
}

/** Werkzeug eines Amts im Inventar: Hammer, Kreditkarte. */
function pruefeWerkzeug(p, typeId, darf) {
  if (amMauszeiger(p) === typeId) return;
  if (begrenze(p, typeId, darf ? 1 : 0) === 0 && darf && inventar(p).emptySlotsCount > 0) inventar(p).addItem(fest(typeId));
}

// ---------- Hammer: klopft auf Blöcke, baut nichts ab ----------

const inDerHand = (p) => inventar(p)?.getItem(p.selectedSlotIndex)?.typeId;
function klopfen(block) {
  const l = block.location;
  block.dimension.playSound("mob.zombie.wood", { x: l.x + 0.5, y: l.y + 1, z: l.z + 0.5 }, { volume: 1.5, pitch: 1.1 });
}

function initHammer() {
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId !== HAMMER) return;
    ev.cancel = true; // Werkbank, Truhe usw. nicht öffnen
    if (ev.isFirstEvent) system.run(() => klopfen(ev.block));
  });
  world.afterEvents.entityHitBlock.subscribe(({ damagingEntity: p, hitBlock }) => {
    if (p instanceof Player && inDerHand(p) === HAMMER) klopfen(hitBlock);
  });
  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    if (ev.itemStack?.typeId === HAMMER) ev.cancel = true;
  });
}

export function pruefeAusstattung(p) {
  if (!p.isValid) return;
  pruefeGeldbeutel(p);
  const beruf = gewerbeVon(p);
  const praesident = istPraesident(p);
  /** @type {[string, boolean, EquipmentSlot?][]} */
  const kleidung = [
    [ZYLINDER, istBuergermeister(p) && !praesident],
    [PERUECKE, istRichter(p)],
    [SCHNURRBART, istBankdirektor(p)],
    [MUETZE, beruf === "winterdienst"],
    [GRUBENHELM, beruf === "minengraeber"],
    [KOCHMUETZE, beruf === "restaurant"],
    [FISCHERHUT, beruf === "fischer"],
    [HEMD, beruf === "makler", EquipmentSlot.Chest],
    ...ANZUG.map(([typeId, slot]) => /** @type {any} */ ([typeId, praesident, slot])),
    ...KOSTUEM.map(([typeId, slot]) => /** @type {any} */ ([typeId, istWeihnachtsmann(p), slot])),
  ];
  if (!istGefangen(p)) kleidung.push([HANDSCHELLEN, false, EquipmentSlot.Chest]); // Reste wegräumen
  // Erst ausziehen, was nicht mehr passt, dann ist der Platz für das Neue frei
  kleidung.sort((a, b) => Number(a[1]) - Number(b[1]));
  for (const [typeId, darf, slot] of kleidung) pruefeKleidung(p, typeId, darf, slot);
  pruefeWerkzeug(p, HAMMER, istRichter(p));
  pruefeWerkzeug(p, KREDITKARTE, istBankdirektor(p));
  pruefeWerkzeug(p, KOCHLOEFFEL, beruf === "restaurant");
  zeigeRang(p);
}

export function initAusstattung() {
  initHammer();
  world.afterEvents.playerLeave.subscribe(({ playerId }) => gemeldet.delete(playerId));
  system.runInterval(() => {
    for (const p of world.getAllPlayers()) {
      try {
        pruefeAusstattung(p);
      } catch (e) {
        console.warn(`[Geldsystem] Ausstattung ${p.name}: ${e}`);
      }
    }
  }, 200); // alle 10 Sekunden
}

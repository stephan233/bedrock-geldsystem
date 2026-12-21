// Truhen-Shops: Schild an eine Truhe, „Preis: 10“ draufschreiben → andere kaufen per Klick aufs Schild.
//
// Regeln:
// - Besitzer ist, wer das Schild an die Truhe setzt. War die Truhe von jemand anderem
//   (seit Installation gemerkt), wird kein Shop daraus.
// - Aktiv ist der Shop, sobald auf dem Schild „Preis: <Zahl>“ steht (Preis pro Stück).
// - Aktiver Shop: nur der Besitzer kann die Truhe öffnen, abbauen oder das Schild ändern
//   (Operatoren dürfen abbauen). Explosionen und Trichter darunter werden abgewehrt.

import { world, system, SignSide } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import {
  ladeJson,
  speichereJson,
  ref,
  stand,
  abbuchen,
  gutschreiben,
  onlineSpieler,
  fmt,
  fehler,
  gibStack,
  gibItems,
  itemName,
  istOperator,
  zeige, geldGesperrt } from "./konto.js";

const TRUHEN = new Set(["minecraft:chest", "minecraft:trapped_chest", "minecraft:barrel"]);
const istTruhe = (b) => !!b && TRUHEN.has(b.typeId);
const istSchild = (b) => !!b && b.typeId.endsWith("sign");

const K_TRUHE = "geld:truhe:"; // Truhe → Besitzer (wer sie gesetzt hat)
const K_SCHILD = "geld:schild:"; // Shop-Schild → { owner, truhe }
const K_SHOPTRUHE = "geld:shoptruhe:"; // Truhe → Schild-Key

function key(b) {
  const l = b.location;
  return `${b.dimension.id}|${l.x},${l.y},${l.z}`;
}

function blockAus(k) {
  const [dim, xyz] = k.split("|");
  const [x, y, z] = xyz.split(",").map(Number);
  try {
    return world.getDimension(dim).getBlock({ x, y, z });
  } catch {
    return undefined; // Chunk nicht geladen
  }
}

function nachbarn(b) {
  const out = [];
  for (const f of ["north", "south", "east", "west", "below"]) {
    try {
      const n = b[f]();
      if (n) out.push(n);
    } catch {
      /* Rand der Welt / nicht geladen */
    }
  }
  return out;
}

function preisVon(schild) {
  const sign = schild.getComponent("minecraft:sign");
  if (!sign) return undefined;
  for (const seite of [SignSide.Front, SignSide.Back]) {
    const m = (sign.getText(seite) ?? "").match(/preis\s*:?\s*(\d[\d.]*)/i);
    if (m) {
      const n = parseInt(m[1].replace(/\./g, ""), 10);
      if (n > 0) return n;
    }
  }
  return undefined;
}

/** Aktiver Shop zu einer Truhe (auch über die zweite Hälfte einer Doppeltruhe). */
function shopVonTruhe(truhe) {
  for (const b of [truhe, ...nachbarn(truhe).filter(istTruhe)]) {
    const sk = world.getDynamicProperty(K_SHOPTRUHE + key(b));
    if (typeof sk !== "string") continue;
    const info = ladeJson(world, K_SCHILD + sk, null);
    const schild = blockAus(sk);
    if (info && istSchild(schild) && preisVon(schild) !== undefined) return info;
  }
  return undefined;
}

function entferneShopZuSchild(sk) {
  const info = ladeJson(world, K_SCHILD + sk, null);
  if (info) world.setDynamicProperty(K_SHOPTRUHE + info.truhe, undefined);
  world.setDynamicProperty(K_SCHILD + sk, undefined);
}

function entferneTruhe(tk) {
  const sk = world.getDynamicProperty(K_SHOPTRUHE + tk);
  if (typeof sk === "string") world.setDynamicProperty(K_SCHILD + sk, undefined);
  world.setDynamicProperty(K_SHOPTRUHE + tk, undefined);
  world.setDynamicProperty(K_TRUHE + tk, undefined);
}

// ---------- Kaufen ----------

async function kaufDialog(p, sk) {
  if (geldGesperrt(p)) return;
  const info = ladeJson(world, K_SCHILD + sk, null);
  const schild = blockAus(sk);
  const truhe = info ? blockAus(info.truhe) : undefined;
  if (!info || !istSchild(schild)) return;
  if (!istTruhe(truhe)) {
    entferneShopZuSchild(sk);
    return fehler(p, "Zu diesem Schild gehört keine Truhe mehr.");
  }
  const preis = preisVon(schild);
  if (preis === undefined) {
    return fehler(p, `Der Shop von ${info.owner.name} hat noch keinen Preis.`);
  }
  const inv = truhe.getComponent("minecraft:inventory")?.container;
  const waren = new Map();
  for (let i = 0; i < (inv?.size ?? 0); i++) {
    const s = inv.getItem(i);
    if (!s) continue;
    const w = waren.get(s.typeId) ?? { typeId: s.typeId, stack: s, anzahl: 0 };
    w.anzahl += s.amount;
    waren.set(s.typeId, w);
  }
  if (waren.size === 0) return fehler(p, `Der Shop von ${info.owner.name} ist leer.`);

  const liste = [...waren.values()];
  const f = new ModalFormData()
    .title(`Shop von ${info.owner.name}`)
    .dropdown(
      `Preis: ${fmt(preis)} pro Stück · du hast ${fmt(stand(p))}`,
      liste.map((w) => ({ rawtext: [itemName(w.stack), { text: ` (${w.anzahl}×)` }] }))
    )
    .slider("Anzahl", 1, 64, { defaultValue: 1, valueStep: 1 })
    .submitButton("Kaufen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues) return;

  const ware = liste[Number(r.formValues[0])];
  // Alles neu prüfen – Truhe, Preis oder Kontostand können sich geändert haben
  if (!istTruhe(truhe) || !istSchild(blockAus(sk))) return fehler(p, "Den Shop gibt es nicht mehr.");
  if (preisVon(blockAus(sk)) !== preis) return fehler(p, "Der Preis hat sich gerade geändert – bitte nochmal.");
  let verfuegbar = 0;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s?.typeId === ware.typeId) verfuegbar += s.amount;
  }
  const anzahl = Math.min(Math.floor(Number(r.formValues[1])), verfuegbar);
  if (anzahl < 1) return fehler(p, "Ausverkauft.");
  const kosten = anzahl * preis;
  if (!abbuchen(p, kosten)) return fehler(p, `Zu wenig Geld: ${anzahl} Stück kosten ${fmt(kosten)}, du hast ${fmt(stand(p))}.`);

  let rest = anzahl;
  for (let i = 0; i < inv.size && rest > 0; i++) {
    const s = inv.getItem(i);
    if (!s || s.typeId !== ware.typeId) continue;
    const n = Math.min(s.amount, rest);
    const teil = s.clone();
    teil.amount = n;
    if (n === s.amount) inv.setItem(i, undefined);
    else {
      s.amount -= n;
      inv.setItem(i, s);
    }
    gibStack(p, teil);
    rest -= n;
  }
  gutschreiben(info.owner, kosten);

  p.sendMessage({ rawtext: [{ text: `§aGekauft: §e${anzahl}× ` }, itemName(ware.stack), { text: `§a für §e${fmt(kosten)}§a bei ${info.owner.name}.` }] });
  onlineSpieler(info.owner.id)?.sendMessage({
    rawtext: [{ text: `§a${p.name} hat §e${anzahl}× ` }, itemName(ware.stack), { text: `§a in deinem Truhen-Shop gekauft: §e+${fmt(kosten)}` }],
  });
}

// ---------- Events ----------

export function initTruhen() {
  world.afterEvents.playerPlaceBlock.subscribe(({ player: p, block }) => {
    if (istTruhe(block)) {
      speichereJson(world, K_TRUHE + key(block), ref(p));
      return;
    }

    if (block.typeId === "minecraft:hopper") {
      const oben = block.above();
      if (istTruhe(oben)) {
        const shop = shopVonTruhe(oben);
        if (shop && shop.owner.id !== p.id) {
          block.setType("minecraft:air");
          gibItems(p, "minecraft:hopper", 1);
          fehler(p, `Unter den Truhen-Shop von ${shop.owner.name} darf kein Trichter.`);
        }
      }
      return;
    }

    if (!istSchild(block)) return;
    const truhe = nachbarn(block).find(istTruhe);
    if (!truhe) return;
    const tk = key(truhe);
    const besitzer = ladeJson(world, K_TRUHE + tk, null);
    if (besitzer && besitzer.id !== p.id) {
      return p.sendMessage(`§7Diese Truhe hat ${besitzer.name} aufgestellt – daraus kannst du keinen Shop machen.`);
    }
    if (typeof world.getDynamicProperty(K_SHOPTRUHE + tk) === "string") {
      const alt = world.getDynamicProperty(K_SHOPTRUHE + tk);
      if (istSchild(blockAus(alt))) return; // hat schon ein Shop-Schild
      entferneShopZuSchild(alt);
    }
    const sk = key(block);
    if (!besitzer) speichereJson(world, K_TRUHE + tk, ref(p));
    speichereJson(world, K_SCHILD + sk, { owner: ref(p), truhe: tk });
    world.setDynamicProperty(K_SHOPTRUHE + tk, sk);
    p.sendMessage("§6Truhen-Shop: §fSchreib §ePreis: 10§f aufs Schild (Preis pro Stück). Dann kaufen andere per Klick aufs Schild, und nur du kannst die Truhe öffnen.");
    if (truhe.below()?.typeId === "minecraft:hopper") {
      fehler(p, "Achtung: Unter der Truhe ist ein Trichter – darüber könnten Items verschwinden. Bau ihn ab.");
    }
  });

  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    const { block, player: p } = ev;
    if (istSchild(block)) {
      const sk = key(block);
      const info = ladeJson(world, K_SCHILD + sk, null);
      if (!info || info.owner.id === p.id) return;
      ev.cancel = true; // fremde Shop-Schilder nie bearbeiten
      if (ev.isFirstEvent) system.run(() => kaufDialog(p, sk));
      return;
    }
    if (istTruhe(block)) {
      const shop = shopVonTruhe(block);
      if (!shop || shop.owner.id === p.id) return;
      ev.cancel = true;
      if (ev.isFirstEvent) {
        system.run(() => fehler(p, `Das ist der Truhen-Shop von ${shop.owner.name}. Zum Kaufen aufs Schild klicken.`));
      }
    }
  });

  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    const { block, player: p } = ev;
    if (istSchild(block)) {
      const sk = key(block);
      const info = ladeJson(world, K_SCHILD + sk, null);
      if (!info) return;
      if (info.owner.id !== p.id && !istOperator(p)) {
        ev.cancel = true;
        system.run(() => fehler(p, `Das Schild gehört zum Truhen-Shop von ${info.owner.name}.`));
        return;
      }
      system.run(() => entferneShopZuSchild(sk));
      return;
    }
    if (istTruhe(block)) {
      const shop = shopVonTruhe(block);
      if (shop && shop.owner.id !== p.id && !istOperator(p)) {
        ev.cancel = true;
        system.run(() => fehler(p, `Das ist der Truhen-Shop von ${shop.owner.name}.`));
        return;
      }
      const tk = key(block);
      system.run(() => entferneTruhe(tk));
    }
  });

  world.beforeEvents.explosion.subscribe((ev) => {
    const bloecke = ev.getImpactedBlocks();
    const geschuetzt = (b) =>
      (istSchild(b) && ladeJson(world, K_SCHILD + key(b), null) !== null) || (istTruhe(b) && shopVonTruhe(b) !== undefined);
    const rest = bloecke.filter((b) => !geschuetzt(b));
    if (rest.length !== bloecke.length) ev.setImpactedBlocks(rest);
  });
}

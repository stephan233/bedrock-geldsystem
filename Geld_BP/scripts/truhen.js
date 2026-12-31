// Truhen-Shops: Schild an eine Truhe, „Preis: 10“ draufschreiben → andere kaufen per Klick aufs Schild.
//
// Ankauf-Truhe: Schild „Ankauf: 5“ (oder „Verkaufen: 5“) → andere verkaufen dem Besitzer dieses Item.
// Welches, zeigt der Rahmen an der Truhe: Der Besitzer legt ein Muster hinein.
//
// Regeln:
// - Besitzer ist, wer das Schild an die Truhe setzt. War die Truhe von jemand anderem
//   (seit Installation gemerkt), wird kein Shop daraus.
// - Aktiv ist der Shop, sobald auf dem Schild „Preis: <Zahl>“ steht (Preis pro Stück).
// - Aktiver Shop: nur der Besitzer kann die Truhe öffnen, abbauen oder das Schild ändern
//   (Operatoren dürfen abbauen). Explosionen und Trichter darunter werden abgewehrt.

import { world, system, ItemStack, Player, SignSide } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { darfBauen, istGeschuetzt } from "./bereiche.js";
import {
  ladeJson,
  speichereJson,
  ref,
  stand,
  standVon,
  abbuchen,
  abbuchenBis,
  buchen,
  gutschreiben,
  inventar,
  onlineSpieler,
  fmt,
  fehler,
  gibStack,
  gibItems,
  itemName,
  istOperator,
  zeige, geldGesperrt } from "./konto.js";

const TRUHEN = new Set(["minecraft:chest", "minecraft:trapped_chest", "minecraft:barrel"]);
const istTruhe = (b) => TRUHEN.has(typ(b));
const istRahmen = (b) => typ(b) === "minecraft:frame" || typ(b) === "minecraft:glow_frame";
/** Der Nachbarblock kann in einem nicht geladenen Gebiet liegen, dann gibt es keinen Typ. */
function typ(b) {
  try {
    return b?.typeId ?? "";
  } catch {
    return "";
  }
}
const istSchild = (b) => typ(b).endsWith("sign");

const K_TRUHE = "geld:truhe:"; // Truhe → Besitzer (wer sie gesetzt hat)
const K_SCHILD = "geld:schild:"; // Shop-Schild → { owner, truhe }
const K_SHOPTRUHE = "geld:shoptruhe:"; // Truhe → Schild-Key
const K_RAHMEN = "geld:rahmen:"; // Rahmen an einer Truhe → typeId des Musters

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

/** Was auf dem Schild steht: { ankauf, preis } oder undefined. */
function angebot(schild) {
  const sign = schild.getComponent("minecraft:sign");
  if (!sign) return undefined;
  for (const seite of [SignSide.Front, SignSide.Back]) {
    const m = (sign.getText(seite) ?? "").match(/(preis|ankauf|verkaufen)\s*:?\s*(\d[\d.]*)/i);
    if (m) {
      const n = parseInt(m[2].replace(/\./g, ""), 10);
      if (n > 0) return { ankauf: m[1].toLowerCase() !== "preis", preis: n };
    }
  }
  return undefined;
}
const preisVon = (schild) => angebot(schild)?.preis;

/** Schild oder Truhe eines Truhen-Shops: Klicks regelt dieses Modul, auch im geschützten Bereich. */
export function istShopTeil(block) {
  if (istSchild(block)) return ladeJson(world, K_SCHILD + key(block), null) !== null;
  return istTruhe(block) && shopVonTruhe(block) !== undefined;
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
  if (angebot(schild)?.ankauf) return ankaufDialog(p, sk, info, truhe);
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
  if (preisVon(blockAus(sk)) !== preis || angebot(blockAus(sk))?.ankauf) return fehler(p, "Der Preis hat sich gerade geändert – bitte nochmal.");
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

// ---------- Ankauf ----------

const DAZU = [
  { x: 0, y: 1, z: 0 }, // Rahmen zeigt nach unten → hängt am Block darüber
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 }, // zeigt nach Norden → Truhe im Süden
  { x: 0, y: 0, z: -1 },
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
];
/** Truhe, an der der Rahmen hängt. */
function truheZuRahmen(rahmen) {
  const v = DAZU[Number(rahmen.permutation.getState("facing_direction"))];
  try {
    const b = v && rahmen.offset(v);
    return istTruhe(b) ? b : undefined;
  } catch {
    return undefined;
  }
}

/** typeId des Musters im Rahmen an der Truhe (auch an der zweiten Hälfte einer Doppeltruhe). */
function musterVon(truhe) {
  for (const t of [truhe, ...nachbarn(truhe).filter(istTruhe)]) {
    for (const v of DAZU) {
      let r;
      try {
        r = t.offset(v);
      } catch {
        continue; // nicht geladen
      }
      if (!istRahmen(r)) continue;
      const an = truheZuRahmen(r);
      const typ = world.getDynamicProperty(K_RAHMEN + key(r));
      if (an && key(an) === key(t) && typeof typ === "string") return typ;
    }
  }
  return undefined;
}

// Bei diesen steckt der Wert nicht im Item-Typ, sondern in den Daten
const KEIN_MUSTER = /potion|enchanted_book|written_book|writable_book|shulker_box|bundle|filled_map|firework|geld:(shop|zylinder|peruecke|hammer|schnurrbart|kreditkarte|wintermuetze)/;

/** Unbenutzt und ohne Besonderheiten – nur solche Items werden angekauft. */
function istNormal(s) {
  if (s.lockMode !== "none" || s.nameTag) return false;
  if (s.maxAmount > 1) return s.isStackableWith(new ItemStack(s.typeId, 1));
  return !((s.getComponent("minecraft:durability")?.damage ?? 0) > 0);
}
const zaehleNormale = (inv, typeId) => {
  let n = 0;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s?.typeId === typeId && istNormal(s)) n += s.amount;
  }
  return n;
};
function platzFuer(inv, typeId) {
  const neu = new ItemStack(typeId, 1);
  let n = inv.emptySlotsCount * neu.maxAmount;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s?.typeId === typeId && s.maxAmount > 1 && s.isStackableWith(neu)) n += s.maxAmount - s.amount;
  }
  return n;
}

async function ankaufDialog(p, sk, info, truhe) {
  const wer = info.owner.name;
  const { preis } = angebot(blockAus(sk));
  const typ = musterVon(truhe);
  if (!typ) return fehler(p, `${wer} hat noch kein Muster in den Rahmen an der Truhe gelegt.`);
  if (KEIN_MUSTER.test(typ)) return fehler(p, `Dieses Item kann ${wer} nicht ankaufen.`);
  const name = itemName(new ItemStack(typ, 1));
  const lage = () => {
    const lager = truhe.getComponent("minecraft:inventory")?.container;
    return {
      lager,
      habe: zaehleNormale(inventar(p), typ),
      platz: lager ? platzFuer(lager, typ) : 0,
      geld: Math.floor(standVon(info.owner) / preis),
    };
  };
  const vorher = lage();
  if (vorher.habe < 1) return p.sendMessage({ rawtext: [{ text: `§c${wer} kauft hier §e` }, name, { text: `§c für §e${fmt(preis)}§c pro Stück. Du hast keins dabei (nur unbenutzte zählen).` }] });
  if (vorher.platz < 1) return fehler(p, `Die Truhe von ${wer} ist voll.`);
  if (vorher.geld < 1) return fehler(p, `${wer} hat gerade nicht genug Geld.`);
  const max = Math.min(vorher.habe, vorher.platz, vorher.geld);
  const f = new ModalFormData()
    .title(`Ankauf von ${wer}`)
    .slider({ rawtext: [name, { text: ` für ${fmt(preis)} pro Stück · du hast ${vorher.habe}\nAnzahl` }] }, 0, max, { defaultValue: max, valueStep: 1 })
    .submitButton("Verkaufen");
  const r = await zeige(f, p);
  if (!r || r.canceled || !r.formValues || geldGesperrt(p)) return;

  // Alles neu prüfen
  const schild = blockAus(sk);
  if (!truhe.isValid || !istTruhe(truhe) || !istSchild(schild) || ladeJson(world, K_SCHILD + sk, null)?.owner.id !== info.owner.id) return fehler(p, "Den Ankauf gibt es nicht mehr.");
  const jetzt = angebot(schild);
  if (!jetzt?.ankauf || jetzt.preis !== preis || musterVon(truhe) !== typ) return fehler(p, "Das Angebot hat sich gerade geändert – bitte nochmal.");
  const l = lage();
  const anzahl = Math.min(Math.floor(Number(r.formValues[0])), l.habe, l.platz, l.geld);
  if (!(anzahl > 0)) return;

  const inv = inventar(p);
  let rest = anzahl;
  for (let i = 0; i < inv.size && rest > 0; i++) {
    const s = inv.getItem(i);
    if (s?.typeId !== typ || !istNormal(s)) continue;
    const teil = s.clone();
    teil.amount = Math.min(s.amount, rest);
    const uebrig = l.lager.addItem(teil)?.amount ?? 0;
    const weg = Math.min(s.amount, rest) - uebrig;
    if (weg === s.amount) inv.setItem(i, undefined);
    else if (weg > 0) {
      s.amount -= weg;
      inv.setItem(i, s);
    }
    rest -= weg;
    if (uebrig > 0) break; // Truhe voll
  }
  const verkauft = anzahl - rest;
  if (verkauft < 1) return fehler(p, `Die Truhe von ${wer} ist voll.`);
  const geld = abbuchenBis(info.owner, verkauft * preis);
  buchen(p, geld);
  p.sendMessage({ rawtext: [{ text: `§aVerkauft: §e${verkauft}× ` }, name, { text: `§a für §e${fmt(geld)}§a an ${wer}.` }] });
  onlineSpieler(info.owner.id)?.sendMessage({ rawtext: [{ text: `§a${p.name} hat dir §e${verkauft}× ` }, name, { text: `§a verkauft: §c-${fmt(geld)}§a. Liegt in deiner Ankauf-Truhe.` }] });
}

/** Rahmen an Truhen: Muster merken, fremde Hände abwehren. */
function initRahmen() {
  const vergiss = (b) => world.setDynamicProperty(K_RAHMEN + key(b), undefined);
  const fremderShop = (b, p) => {
    const t = truheZuRahmen(b);
    const shop = t && shopVonTruhe(t);
    return shop && shop.owner.id !== p.id ? shop : undefined;
  };

  world.afterEvents.playerPlaceBlock.subscribe(({ block }) => {
    if (istRahmen(block)) vergiss(block);
  });
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!istRahmen(ev.block)) return;
    const shop = fremderShop(ev.block, ev.player);
    if (!shop) return;
    ev.cancel = true;
    const p = ev.player;
    if (ev.isFirstEvent) system.run(() => fehler(p, `Der Rahmen gehört zum Truhen-Shop von ${shop.owner.name}. Klick aufs Schild.`));
  });
  world.afterEvents.playerInteractWithBlock.subscribe(({ player: p, block, beforeItemStack: vor, itemStack: nach }) => {
    if (!istRahmen(block) || !vor) return;
    const t = truheZuRahmen(block);
    if (!t) return;
    const k = K_RAHMEN + key(block);
    const abgegeben = vor.amount > (nach?.typeId === vor.typeId ? nach.amount : 0);
    const kreativ = p.getGameMode() === "Creative" && world.getDynamicProperty(k) === undefined;
    if (!abgegeben && !kreativ) return; // nur gedreht
    world.setDynamicProperty(k, vor.typeId);
    const sk = world.getDynamicProperty(K_SHOPTRUHE + key(t));
    const schild = typeof sk === "string" ? blockAus(sk) : undefined;
    if (!istSchild(schild) || !angebot(schild)?.ankauf) return;
    if (KEIN_MUSTER.test(vor.typeId)) return fehler(p, "Dieses Item geht nicht als Muster. Nimm ein anderes.");
    p.sendMessage({ rawtext: [{ text: "§aDu kaufst jetzt §e" }, itemName(vor), { text: `§a für §e${fmt(angebot(schild).preis)}§a pro Stück an.` }] });
  });
  world.afterEvents.entityHitBlock.subscribe(({ damagingEntity: p, hitBlock: b }) => {
    if (!(p instanceof Player) || !istRahmen(b)) return;
    const typ = world.getDynamicProperty(K_RAHMEN + key(b));
    if (typeof typ !== "string") return;
    vergiss(b);
    const shop = fremderShop(b, p);
    if (!shop) return;
    // Das Muster fällt heraus: zurück in die Truhe des Besitzers
    const truhe = truheZuRahmen(b);
    const ort = b.center();
    system.runTimeout(() => {
      for (const e of b.dimension.getEntities({ type: "minecraft:item", location: ort, maxDistance: 2 })) {
        const s = e.getComponent("minecraft:item")?.itemStack;
        if (s?.typeId !== typ || s.amount !== 1) continue;
        if (truhe.getComponent("minecraft:inventory")?.container?.addItem(s)) return;
        e.remove();
        return;
      }
    }, 2);
    fehler(p, `Das Muster gehört ${shop.owner.name}.`);
    onlineSpieler(shop.owner.id)?.sendMessage(`§e${p.name} hat das Muster aus deinem Rahmen geschlagen. Leg es neu hinein, sonst ist der Ankauf zu.`);
  });
  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    if (!istRahmen(ev.block) || !darfBauen(ev.player, ev.block)) return;
    const p = ev.player;
    const b = ev.block;
    const shop = fremderShop(b, p);
    if (shop && !istOperator(p)) {
      ev.cancel = true;
      return void system.run(() => fehler(p, `Der Rahmen gehört zum Truhen-Shop von ${shop.owner.name}.`));
    }
    system.run(() => vergiss(b));
  });
}

// ---------- Events ----------

export function initTruhen() {
  initRahmen();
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
    p.sendMessage("§6Truhen-Shop: §fSchreib §ePreis: 10§f aufs Schild (Preis pro Stück). Dann kaufen andere per Klick aufs Schild, und nur du kannst die Truhe öffnen.\n§7Willst du ankaufen? Rahmen an die Truhe, Muster hinein, aufs Schild §eAnkauf: 5§7.");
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
        system.run(() => fehler(p, `Das ist der Truhen-Shop von ${shop.owner.name}. Klick aufs Schild.`));
      }
    }
  });

  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    const { block, player: p } = ev;
    if (!darfBauen(p, block)) return; // bereiche.js bricht das Abbauen ab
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
      istGeschuetzt(b) ||
      (istSchild(b) && ladeJson(world, K_SCHILD + key(b), null) !== null) || (istTruhe(b) && shopVonTruhe(b) !== undefined) ||
      (istRahmen(b) && !!truheZuRahmen(b) && shopVonTruhe(truheZuRahmen(b)) !== undefined);
    const rest = bloecke.filter((b) => !geschuetzt(b));
    if (rest.length !== bloecke.length) ev.setImpactedBlocks(rest);
  });
}

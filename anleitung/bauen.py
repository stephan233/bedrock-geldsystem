#!/usr/bin/env python3
"""Erzeugt anleitung.html für Spieler und amtstraeger.html für Admins und Ämter, mit Argument 'pdf' auch die PDFs.
Preise, Startgeld und Kristallwert werden aus Geld_BP/scripts/config.js gelesen.

    python3 bauen.py        # nur HTML
    python3 bauen.py pdf    # HTML + ../Anleitung-Geldsystem.pdf + ../Anleitung-Amtstraeger.pdf (Chrome headless)

Steht in anleitung/servername.txt ein Name, erscheint er in Kopf- und Fußzeile.
"""
import re
import subprocess
import sys
from pathlib import Path

HIER = Path(__file__).resolve().parent
CONFIG = HIER.parent / "Geld_BP/scripts/config.js"
PDF = HIER.parent / "Anleitung-Geldsystem.pdf"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

src = CONFIG.read_text(encoding="utf-8")
SERVERDATEI = HIER / "servername.txt"
SERVER = SERVERDATEI.read_text(encoding="utf-8").strip() if SERVERDATEI.exists() else ""
zahl = lambda name: int(re.search(rf"{name}\s*=\s*(\d+)", src).group(1))
START, KRISTALL, STEUER_MAX = zahl("START_GELD"), zahl("KRISTALL_WERT"), zahl("STEUER_MAX")
KOFFER = zahl("GELDKOFFER_WERT")
BUENDEL, GBOERSE, SACK = zahl("GELDBUENDEL_WERT"), zahl("GELDBOERSE_WERT"), zahl("GELDSACK_WERT")
wert = lambda w: int(w) if w.isdigit() else zahl(w)  # Preis als Zahl oder Konstante
bank_src = src.split("export const BANK")[1].split("};")[0]
BK = {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", bank_src)}

gericht_src = src.split("export const GERICHT")[1].split("};")[0]
GE = {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", gericht_src)}

gew_src = src.split("export const GEWERBE")[1].split("};")[0]
GW = {k: {a: int(b) for a, b in re.findall(r"(\w+): (\d+)", v)} for k, v in re.findall(r"(\w+): \{([^}]*)\}", gew_src)}

block = lambda name: {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", src.split(f"export const {name}")[1].split("};")[0])}
CL, MA = block("BEREICH"), block("MAKLER")
UE = src.split("export const UEBERRASCHUNG")[1].split("\n};")[0]
UETAGE, UEMAX = (int(re.search(rf"\b{k}: (\d+)", UE)[1]) for k in ("tage", "max"))
EIER = re.findall(r"preis: (\d+), chancen: \{ klein: ([\d.]+), mittel: ([\d.]+), gut: ([\d.]+), haupt: ([\d.]+)", UE)
komma = lambda x: f"{round(float(x), 2):g}".replace(".", ",") + " %"
EIERTABELLE = "".join(
    f"<tr><td><b>{p} $</b></td><td class='z'>{komma(100 - sum(map(float, c)))}</td>" + "".join(f"<td class='z'>{komma(x)}</td>" for x in c) + "</tr>" for p, *c in EIER
)
tausend = lambda n: f"{n:,}".replace(",", ".")
HAFT = f"{tausend(GE['maxHaft'])} Minecraft-Tage, das sind rund {round(GE['maxHaft'] * 20 / 1440)} echte Tage"
tiere = sorted(((int(p), n) for n, p in re.findall(r'name: "([^"]+)", preis: (\d+), (?:wasser: true, )?arten', src)))

NAMEN = dict(re.findall(r'(\w+):\s*"([^"]*)"', (CONFIG.parent / "namen.js").read_text(encoding="utf-8")))
BANK, KURZ, AUTOMAT = NAMEN["bank"], NAMEN["kurz"], NAMEN["automat"]
PRAESIDENT = NAMEN["praesident"]
BANKTITEL = BANK if BANK == KURZ else f"{BANK} ({KURZ})"

kategorien = []
for block in re.split(r"\{\s*name:\s*\"", src.split("export const SHOP")[1].split("\n];")[0])[1:]:
    items = re.findall(r'name:\s*"([^"]+)",\s*preis:\s*(\w+)(?:,\s*vk:\s*(\d+))?', block)
    kategorien.append((block.split('"', 1)[0], [(n, wert(p), int(vk) if vk else wert(p)) for n, p, vk in items]))
fmt = lambda n: f"{n:,}".replace(",", ".") + " $"


def preistabelle(kname, items):
    zeilen = "".join(
        f"<tr><td>{n}</td><td class='z'>{fmt(p)}</td><td class='z v'>{'' if v == p else fmt(v)}</td></tr>" for n, p, v in items
    )
    return f"<div class='pt'><h3>{kname}</h3><table><tr><th>Item</th><th class='z'>Preis</th><th class='z'>Verkauf</th></tr>{zeilen}</table></div>"


RE = lambda k: re.search(rf"export const RESTAURANT = .*?\b{k}: (\d+)", src, re.S)[1].replace("1000", "1.000")
ORTE = (CONFIG.parent / "strukturen_daten.js").read_text(encoding="utf-8").split("export const ORTE")[1]
strukt = [(n, int(p)) for k, n, p in re.findall(r'(\w+): \{ name: "([^"]+)", preis: (\d+), dim', src) if re.search(rf"\b{k}: ?\"", ORTE)]
STRUKTUREN = "" if not strukt else (
    "<h2><span class='nr'>21</span>Strukturen</h2><p>Shop → Kaufen → <b>Strukturen</b>: Du kaufst die Koordinaten der nächsten bekannten Struktur, die du noch nicht hast. "
    f"Für {zahl('KARTE_PREIS'):,} $ mehr".replace(",", ".") + " gibt es eine <b>Karte</b>: In der Hand zeigt sie dir Richtung und Entfernung. Gekaufte Orte findest du jederzeit unter „Meine Strukturen“.</p><p>"
    + " · ".join(f"{n} <b>{p:,} $</b>".replace(",", ".") for n, p in strukt) + "</p>"
)
TIERE = " · ".join(f"{n} <b>{fmt(p)}</b>" for p, n in tiere)
preise = "".join(preistabelle(*k) for k in kategorien)

KOPF = f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>Geldsystem – Anleitung</title>
<style>
  @page {{ size: A4; margin: 15mm 15mm 13mm; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; color: #2a2414; font-size: 10.3pt; line-height: 1.42; margin: 0; }}
  header {{ background: linear-gradient(120deg, #7a5a12, #b8892a); color: #fff; border-radius: 10px; padding: 15px 20px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }}
  header h1 {{ margin: 0 0 3px; font-size: 22pt; }}
  header p {{ margin: 0; font-size: 11pt; opacity: .93; }}
  header .gross {{ font-size: 30pt; font-weight: 800; opacity: .9; }}
  h2 {{ font-size: 12.5pt; color: #7a5a12; margin: 13px 0 5px; display: flex; align-items: center; gap: 8px; }}
  h2 .nr {{ background: #7a5a12; color: #fff; border-radius: 50%; width: 21px; height: 21px; display: inline-flex; align-items: center; justify-content: center; font-size: 10pt; flex: none; }}
  p {{ margin: 3px 0 5px; }}
  .cmd {{ display: inline-block; font-family: "SF Mono", Menlo, Consolas, monospace; background: #2a2414; color: #f5d36b; border-radius: 6px; padding: 2px 8px; font-size: 10pt; margin: 1px 0; white-space: nowrap; }}
  code {{ font-family: "SF Mono", Menlo, monospace; background: #f6efdc; border-radius: 4px; padding: 0 4px; font-size: 9.6pt; }}
  .bsp span.erkl {{ color: #666; margin-left: 8px; }}
  .bsp {{ margin: 3px 0; }}
  .zwei {{ display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }}
  .box {{ border: 1.5px solid #e6d6a8; border-radius: 8px; padding: 7px 11px; background: #fffcf3; }}
  .box h3 {{ margin: 0 0 3px; font-size: 10.5pt; color: #7a5a12; }}
  .tipp {{ border-left: 4px solid #3a8a4a; background: #eef7ef; padding: 6px 11px; border-radius: 0 6px 6px 0; margin: 8px 0; }}
  .warn {{ border-left-color: #c0392b; background: #fbeeec; }}
  ul, ol {{ margin: 3px 0 5px; padding-left: 18px; }}
  li {{ margin: 2px 0; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 9.8pt; }}
  th {{ text-align: left; background: #f6efdc; color: #7a5a12; padding: 5px 7px; }}
  td {{ padding: 4px 7px; border-bottom: 1px solid #efe5c8; vertical-align: middle; }}
  .z {{ text-align: right; white-space: nowrap; }}
  .v {{ color: #3a7a3a; }}
  .pt h3 {{ margin: 8px 0 3px; font-size: 10.5pt; color: #7a5a12; }}
  .preise {{ columns: 2; column-gap: 16px; }}
  .preise tr, .preise h3 {{ break-inside: avoid; break-after: auto; }}
  .preise .pt h3 {{ break-after: avoid; }}
  .preise table {{ font-size: 8.5pt; }}
  .preise td {{ padding: 1.2px 6px; }}
  .preise th {{ padding: 3px 6px; }}
  .preise .pt h3 {{ margin: 5px 0 2px; }}
  .seite {{ break-before: page; }}
  .admin {{ border: 1.5px dashed #b8892a; border-radius: 8px; padding: 7px 11px; margin-top: 10px; font-size: 9.6pt; }}
  .admin h3 {{ margin: 0 0 3px; font-size: 10.3pt; color: #7a5a12; }}
  footer {{ margin-top: 10px; font-size: 8.5pt; color: #888; text-align: center; }}
</style></head><body>
"""

html = KOPF + f"""

<header><div><h1>Das Geldsystem</h1><p>Dollar verdienen, kaufen, verkaufen und handeln{f" – auf {SERVER}" if SERVER else ""}</p></div><div class="gross">$</div></header>

<h2><span class="nr">1</span>Dein Konto</h2>
<p>Beim ersten Einloggen bekommst du <b>{fmt(START)} Startgeld</b> und einen <b>Geldbeutel</b> ins Inventar. Dein Kontostand steht <b>unter deinem Namen</b> und
<b>rechts am Bildschirmrand</b> (weiß, z.&nbsp;B. <i>Konto: 1.250 $</i>). Ausblenden und wieder einblenden: <span class="cmd">/geldanzeige</span> Befehle tippst du im Chat mit <code>/</code> am Anfang.</p>
<div class="bsp"><span class="cmd">/geld</span><span class="erkl">zeigt deinen Kontostand</span> &nbsp; <span class="cmd">/geldhilfe</span><span class="erkl">zeigt alle Befehle</span></div>

<h2><span class="nr">2</span>Der Shop</h2>
<p><b>Geldbeutel benutzen</b> (wie Essen oder Werfen: rechte Maustaste bzw. auf dem Handy tippen und halten) oder <span class="cmd">/shop</span> tippen.
Dann <b>Kaufen</b> oder <b>Verkaufen</b> wählen, Item aussuchen, Anzahl einstellen – fertig.</p>
<ul>
  <li><b>Verkaufen</b> bringt genauso viel wie Kaufen kostet. Nur wenige Items bringen weniger, weil man sie billiger selbst bauen kann. Die Preisliste steht am Ende.</li>
  <li><b>Essen bestellen:</b> fertige Menüs für 50 $ (Steak, Burger, Hähnchenbeine, Lamm, Döner, Schnitzel mit Pommes, Pizza, Nudeln mit Tomatensoße oder Pesto, Spiegelei auf Brot, Kürbissuppe, Sushirollen, Eisbecher, Geburtstagskuchen mit Kerze) oder einzelne Zutaten: Fleisch 10 $, alles andere 6 $. Bei Fleisch wählst du Bio, Freiland oder Massentierhaltung. Zu jeder Menü-Bestellung bekommst du ein Messer (Steinschwert), außer beim Kuchen. Essen kannst du nicht zurückverkaufen.</li>
  <li><b>Wirkung:</b> Jedes Gericht füllt alle 10 Hungerkeulen und heilt dich 10 Sekunden lang (nur der Kuchen ist ein normaler Kuchen).</li>
  <li><b>Getränk dazu:</b> Zu jedem Menü wählst du eins. <b>Kohla</b> macht dich 10 Sekunden sehr schnell, mit <b>Rote Kuh</b> schwebst du 10 Sekunden nach oben und landest sanft, <b>Wasser</b> entfernt schlechte Effekte wie Gift, und bei <b>Kohla mit Eis</b> frierst du 10 Sekunden lang.</li>
  <li>Der Geldbeutel bleibt immer bei dir – auch nach dem Tod. Wegwerfen geht nicht. Fehlt er mal, weil dein Inventar voll war: Mach einen Platz frei, nach ein paar Sekunden ist er da.</li>
</ul>

<h2><span class="nr">3</span>Geld überweisen und Items verkaufen</h2>
<div class="zwei">
  <div class="box"><h3>Geld schicken</h3>
    <span class="cmd">/pay Anna 50</span>
    <p>Anna bekommt 50 $ von deinem Konto. Anna muss online sein; das Spiel schlägt die Namen beim Tippen vor. Mit <code>/pay Staatskasse 500</code> zahlst du an den Staat, mit <code>/pay Bank 500</code> an die Bank. Wähle dann im Fenster das Ziel aus.</p></div>
  <div class="box"><h3>Item verkaufen</h3>
    <span class="cmd">/swap Anna 300</span>
    <p>Nimm das Item in die Hand. Anna bekommt ein Fenster <b>Annehmen / Ablehnen</b>. Erst wenn sie annimmt, wechseln Item und Geld – nicht vorher wegpacken!</p></div>
</div>

<h2><span class="nr">4</span>Deinen eigenen Truhen-Shop eröffnen</h2>
<ol>
  <li>Stell eine <b>Truhe</b> auf und leg hinein, was du verkaufen willst.</li>
  <li>Häng ein <b>Schild</b> an die Truhe (oder stell es oben drauf).</li>
  <li>Schreib aufs Schild: <code>Preis: 20</code> – das ist der Preis <b>pro Stück</b>.</li>
</ol>
<p>Ab jetzt kannst nur noch du die Truhe öffnen. Andere <b>klicken aufs Schild</b>, wählen Ware und Anzahl – das Geld landet auf deinem Konto, auch wenn du gerade offline bist.
Auffüllen: einfach Truhe öffnen und neue Ware reinlegen. Preis ändern: Schild neu beschreiben.</p>
<div class="tipp warn"><b>Wichtig:</b> Keinen Trichter unter deine Shop-Truhe stellen – darüber könnten Items verschwinden. Truhen anderer Spieler kannst du nicht zum Shop machen.</div>
<div class="zwei">
  <div class="box"><h3>Ankauf-Truhe: andere verkaufen an dich</h3>
    <ol><li>Truhe aufstellen, <b>Rahmen</b> auf oder an die Truhe setzen.</li><li>Schild an die Truhe, darauf <code>Ankauf: 5</code> (Preis pro Stück).</li><li>Ein Stück von dem, was du haben willst, als Muster in den Rahmen legen.</li></ol>
    <p>Andere klicken aufs Schild und verkaufen dir das Item. Bezahlt wird von deinem Bargeld, auch wenn du offline bist. Beschädigte Items, Tränke und verzauberte Bücher gehen nicht.</p></div>
  <div class="box"><h3>Gruppentruhe: eine Truhe teilen</h3>
    <p><b>Schleichen + Klick auf eine Endertruhe</b> öffnet das Menü. Dort legst du eine Gruppentruhe mit 27 Plätzen an und wählst aus, wer zugreifen darf. Ihr erreicht sie an jeder Endertruhe. Ohne Schleichen öffnet sich wie immer deine eigene.</p></div>
</div>

<h2><span class="nr">5</span>Geld zum Anfassen</h2>
<table>
  <tr><th>Dollarmünze</th><th>Dollarschein</th><th>Geldbündel</th><th>Kristall</th><th>Geldbörse</th><th>Geldsack</th><th>Geldkoffer</th></tr>
  <tr><td>{fmt(zahl("DOLLARMUENZE_WERT"))}</td><td>{fmt(zahl("DOLLARSCHEIN_WERT"))}</td><td>{fmt(BUENDEL)}</td><td>{fmt(KRISTALL)}</td><td>{fmt(GBOERSE)}</td><td>{fmt(SACK)}</td><td>{fmt(KOFFER)}</td></tr>
</table>
<p>Alle gibt es im Shop unter <b>Spezialitems</b>. So kannst du Geld als Gegenstand weitergeben oder in einer Truhe aufbewahren. Kristalle gibt es auch als Preis bei Minispielen.</p>
<ul>
  <li><b>Einlösen:</b> in die Hand nehmen und benutzen → Bargeld. <b>Beim Schleichen</b> benutzen löst den ganzen Stapel ein. Am <b>Geldautomaten</b> löst „Geld-Items einlösen“ alle auf einmal ein.</li>
  <li><b>Verschenken:</b> Einfach wegwerfen (Taste Q) oder in eine Truhe legen – wer ihn aufhebt, kann ihn einlösen.</li>
</ul>

<h2><span class="nr">6</span>Codes</h2>
<p>Manchmal gibt es Codes mit Geschenken. Einlösen mit <span class="cmd">/code &lt;code&gt;</span> – jeden Code kannst du nur einmal benutzen, und manche bekommt nur der Schnellste. Den Code bekommst du vom Admin.</p>

<h2><span class="nr">7</span>Steuern und Staatskasse</h2>
<p>Die Admins können eine Steuer von bis zu {fmt(STEUER_MAX)} pro Minecraft-Tag festlegen. Wer an einem Tag online war, zahlt sie beim nächsten Tagesanbruch in die
<b>Staatskasse</b> – nie mehr, als er hat. Aus der Kasse bezahlen die Admins zum Beispiel Preise für Minispiele.</p>
<div class="bsp"><span class="cmd">/kasse</span><span class="erkl">zeigt, wie viel in der Staatskasse ist und wie hoch die Steuer gerade ist</span></div>

<h2><span class="nr">8</span>Alle Befehle auf einen Blick</h2>
<table>
  <tr><th>Befehl</th><th>Was passiert</th></tr>
  <tr><td><span class="cmd">/geld</span></td><td>deinen Kontostand anzeigen</td></tr>
  <tr><td><span class="cmd">/shop</span></td><td>Shop öffnen (oder Geldbeutel benutzen)</td></tr>
  <tr><td><span class="cmd">/pay &lt;spieler&gt; &lt;betrag&gt;</span></td><td>Geld überweisen</td></tr>
  <tr><td><span class="cmd">/msg &lt;spieler&gt; &lt;text&gt;</span></td><td>Nachricht, die nur dieser Spieler sieht (gehört zu Minecraft)</td></tr>
  <tr><td><span class="cmd">/whisper &lt;spieler&gt;</span></td><td>jemandem etwas zuflüstern, es öffnet sich ein Fenster für den Text</td></tr>
  <tr><td><span class="cmd">/werbung</span></td><td>allen etwas anbieten, höchstens einmal pro Minute. Einfache Wörter gehen auch direkt: <span class="cmd">/werbung Holz für wenig Geld</span></td></tr>
  <tr><td><span class="cmd">/swap &lt;spieler&gt; &lt;preis&gt;</span></td><td>Item in der Hand an einen Spieler verkaufen</td></tr>
  <tr><td><span class="cmd">/code &lt;code&gt;</span></td><td>Code einlösen</td></tr>
  <tr><td><span class="cmd">/kasse</span></td><td>Staatskasse und Steuersatz</td></tr>
  <tr><td><span class="cmd">/bank</span></td><td>{BANK}: Konten, Einzahlen, Kredit</td></tr>
  <tr><td><span class="cmd">/gericht</span></td><td>deine Gerichtsfälle ansehen, Anklage erheben</td></tr>
  <tr><td><span class="cmd">/abstimmen</span></td><td>bei der laufenden Abstimmung mitmachen</td></tr>
  <tr><td><span class="cmd">/clan</span></td><td>Clans, Clankonto, Clantruhe, Versammlung</td></tr>
  <tr><td><span class="cmd">/zeitung</span></td><td>Zeitungen kaufen und lesen</td></tr>
  <tr><td><span class="cmd">/lokale</span></td><td>Restaurants ansehen und hinteleportieren</td></tr>
  <tr><td><span class="cmd">/restaurant</span></td><td>dein Restaurant verwalten oder als Mitarbeiter nachfüllen</td></tr>
  <tr><td><span class="cmd">/claim</span></td><td>Bereich sichern, vergrößern, teilen, verkaufen; Grundstücke kaufen</td></tr>
  <tr><td><span class="cmd">/makler</span></td><td>Angebote der Makler ansehen, etwas verkaufen lassen</td></tr>
  <tr><td><span class="cmd">/geldanzeige</span></td><td>Kontoanzeige rechts aus- oder einschalten</td></tr>
  <tr><td><span class="cmd">/geldbuch</span></td><td>Buch mit der Kurzanleitung bekommen (neue Spieler haben es schon)</td></tr>
  <tr><td><span class="cmd">/geldhilfe</span></td><td>Befehlsübersicht im Spiel</td></tr>
</table>
<div class="tipp">Klappt ein Kurzbefehl mal nicht, geht immer die lange Form mit <code>geld:</code> davor, z.&nbsp;B. <code>/geld:pay Anna 50</code>.</div>


<h2 class="seite"><span class="nr">9</span>{BANKTITEL}</h2>
<p>Die <b>{BANK}</b> verwahrt dein Geld auf Konten, zahlt Zinsen und verleiht Geld. Alles läuft über <span class="cmd">/bank</span> oder einen <b>{AUTOMAT}en</b>
(2 Blöcke hoch, mit „{NAMEN["schild"]}“-Schild). Am Automaten einfach <b>anklicken</b>.</p>
<div class="zwei">
  <div class="box"><h3>Konten</h3>
    <ul>
      <li>Bis zu <b>{BK["maxKonten"]} Konten</b>, jedes kostet einmalig <b>{fmt(BK["kontoGebuehr"])}</b> (geht an die Bank). Ein leeres Konto kannst du wieder löschen.</li>
      <li><b>Eigener Geldautomat</b> für deine Basis: im Shop unter <b>Beantragen und Anklage</b>. Wird der Antrag erledigt, bekommst du den Automaten und stellst ihn selbst auf.</li>
      <li><b>Einzahlen</b> geht überall mit <span class="cmd">/bank</span>, <b>Abheben</b> nur am Geldautomaten – höchstens <b>{fmt(BK["maxAbhebenProTag"])}</b> pro Konto und Minecraft-Tag. Dabei fliegen Geldscheinbündel aus dem Automaten.</li>
      <li><b>Zinsen:</b> {fmt(BK["zinsProHundert"])} je volle 100 $ auf dem Konto, alle {BK["zinsAlleTage"]} Minecraft-Tage, an denen du online warst.</li>
    </ul></div>
  <div class="box"><h3>Kredit</h3>
    <ul>
      <li>Leih dir bis zu <b>{fmt(BK["maxKredit"])}</b>. Die Zinsen (0 bis {BK["kreditzinsMax"]} %) legt die Bank fest; du siehst sie vorher und zahlst sie einmal. Du hast immer nur einen Kredit.</li>
      <li>Zurückzahlen innerhalb von <b>{fmt(BK["kreditFrist"])[:-2]} Minecraft-Tagen</b>, auch in Raten (im Menü „Mein Kredit“).</li>
      <li>Reicht die Zeit nicht? <b>„Mehr Zeit beantragen“</b> – du bekommst Bescheid.</li>
      <li>Der <b>Bankdirektor</b> kann dir mit Begründung die Bank verweigern. Deinen Kredit kannst du dann trotzdem zurückzahlen.</li>
    </ul></div>
</div>
<div class="tipp warn"><b>Achtung:</b> Wer die Frist verpasst, wird <b>gepfändet</b>: dein ganzes Bargeld, alle Konten und alle Items im Inventar,
die im Shop mehr als {fmt(BK["pfandAb"])} wert sind, gehen an die Bank.</div>

<h2><span class="nr">10</span>Berufe und Ränge</h2>
<p>Neben deinem Namen über dem Kopf steht farbig dein Rang, z.&nbsp;B. <i>Anna | Richter | Holzfäller</i>.</p>
<p><b>Diese Berufe kannst du kaufen</b> (Shop → Kaufen → Berufe). Du kannst einen haben, ein Wechsel kostet neu:</p>
<table>
  <tr><th>Beruf</th><th>Preis</th><th>Bonus sofort</th></tr>
  <tr><td><b>Holzfäller</b></td><td>{fmt(GW["holzfaeller"]["preis"])}</td><td>+{fmt(GW["holzfaeller"]["stamm"])} pro Holzstamm (mit dem Verkauf für 9 $ also {9 + GW["holzfaeller"]["stamm"]} $)</td></tr>
  <tr><td><b>Minengräber</b></td><td>{fmt(GW["minengraeber"]["preis"])}</td><td>+{fmt(GW["minengraeber"]["erz"])} pro Erz, +{fmt(GW["minengraeber"]["stein"])} pro Stein (Bruchstein zählt nicht), dazu ein gelber <b>Grubenhelm</b> mit Lampe</td></tr>
  <tr><td><b>Winterdienst</b></td><td>{fmt(GW["winterdienst"]["preis"])}</td><td>+{fmt(GW["winterdienst"]["schnee"])} pro Schnee und Eis (Schnee von Schneegolems zählt nicht), dazu eine <b>Wintermütze</b></td></tr>
  <tr><td><b>Fischer</b></td><td>{fmt(GW["fischer"]["preis"])}</td><td>+{fmt(GW["fischer"]["fisch"])} pro geangeltem Fisch, dazu ein großer <b>Fischerhut</b></td></tr>
  <tr><td><b>Restaurantbetreiber</b></td><td>{fmt(GW["restaurant"]["preis"])}</td><td>eigenes Restaurant (Kapitel 16), dazu <b>Kochmütze</b> und <b>Kochlöffel</b></td></tr>
  <tr><td><b>Makler</b></td><td>{fmt(GW["makler"]["preis"])}</td><td>{MA["anteil"]} % von jedem Verkauf (Kapitel 18), dazu <b>Hemd und Krawatte</b></td></tr>
</table>
<p>Blöcke, die ein Spieler gesetzt hat, bringen keinen Bonus. <b>Diese Ämter vergeben die Operatoren:</b></p>
<table>
  <tr><th>Amt</th><th>Aufgabe</th></tr>
  <tr><td><b>Bankdirektor</b></td><td>leitet die Bank: Kredite, Anträge, kann Spielern mit Begründung die Banknutzung verweigern; trägt einen <b>Schnurrbart</b> und hat eine <b>Kreditkarte</b></td></tr>
  <tr><td><b>Richter</b></td><td>bearbeitet Anklagen, führt Verhandlungen und fällt Urteile; trägt <b>Perücke</b> und <b>Hammer</b></td></tr>
  <tr><td><b>Bürgermeister</b></td><td>bearbeitet Anträge und trägt in seiner Amtszeit einen <b>Zylinder</b></td></tr>
  <tr><td><b>{PRAESIDENT}</b></td><td>darf alles, was der Bürgermeister darf, verwaltet die Staatskasse und legt die Steuer fest; trägt <b>Anzug, Krawatte und graue Haare</b></td></tr>
  <tr><td><b>Weihnachtsmann</b></td><td>verschenkt Items aus dem Shop und trägt das ganze <b>Kostüm</b> mit Bart und Bauch</td></tr>
  <tr><td><b>Journalist</b></td><td>schreibt die Zeitung und bekommt Verkaufspreis und Trinkgeld</td></tr>
  <tr><td><b>Gesundheitsamt</b></td><td>prüft Restaurants und kann sie schließen</td></tr>
  <tr><td><b>Operator</b></td><td>Admin des Servers</td></tr>
</table>
<p>Zylinder, Perücke, Schnurrbart, graue Haare, Grubenhelm, Wintermütze, Fischerhut und Kochmütze schützen wie ein <b>Netherithelm</b>, Weihnachtskostüm und Anzug wie Netheritrüstung, das Hemd des Maklers etwas weniger als ein Eisenharnisch. Alles geht nie kaputt.</p>
<p><b>Kuscheltiere</b> gibt es nicht zu kaufen, nur Operatoren verschenken sie. Klick mit einem Kuscheltier auf ein Bett, dann liegt es auf dem Kissen.
<b>Waffen:</b> Verzauberte Armbrüste sehen aus wie Blaster, mit <b>Schnellladen</b> schießen sie rot.</p>

<h2><span class="nr">11</span>Weihnachten</h2>
<ul>
  <li><b>Geschenk:</b> Hat dir der Weihnachtsmann etwas geschickt, steht nach dem Einloggen ein Paket bei dir und läuft dir hinterher. Klick es an, dann regnet es Konfetti und du bekommst das Item.</li>
  <li><b>Weihnachtsbaum:</b> gibt es im Shop unter „Besonderes“, 6 Blöcke hoch für 250 $ oder 3 Blöcke hoch für 100 $. Klick damit auf den Boden. Schleichen + Klick packt deinen Baum wieder ein.</li>
</ul>

<h2><span class="nr">12</span>Gericht</h2>
<p>Hat dir jemand Unrecht getan? Dann kannst du ihn vor Gericht bringen.</p>
<ol>
  <li><b>Anklage erheben:</b> im Shop unter <b>Beantragen und Anklage</b>. Grund aufschreiben und Spieler auswählen. Das kostet <b>{fmt(GE["kosten"])}</b> an den Staat – auch wenn die Anklage abgelehnt wird.</li>
  <li><b>Prüfung:</b> Admins und Richter sehen die Anklage und legen einen Termin fest oder lehnen sie ab. Erst mit dem Termin bekommen alle Beteiligten Ort, Zeit und Grund – auch wer gerade offline ist.</li>
  <li><b>Verhandlung:</b> Ein Richter eröffnet sie. Das geht nur, wenn Ankläger, alle Angeklagten, der Richter und ein Operator online sind.</li>
  <li><b>Urteil:</b> Der Richter schlägt es vor, der Operator muss zustimmen. Erst dann gilt es, und alle erfahren davon.</li>
</ol>
<div class="zwei">
  <div class="box"><h3>Recht für den Angeklagten</h3>
    <p>Der Ankläger zahlt jedem Angeklagten <b>{fmt(GE["entschaedigung"])} Entschädigung</b>.</p></div>
  <div class="box"><h3>Recht für den Ankläger</h3>
    <p><b>Verwarnung</b> oder <b>Strafe</b>: Gefängnis, Sperre, Exil, Geldstrafe, Pfändung wertvoller Items oder eine eigene Entscheidung – auch mehreres zusammen.</p></div>
</div>
<div class="tipp warn"><b>Gefängnis:</b> höchstens {HAFT}. Die Zeit läuft auch, während du offline bist. Du trägst so lange <b>Handschellen</b>, deinen Brustpanzer bekommst du danach zurück. Dann kommst du auch dorthin zurück, wo du vorher warst. <b>Besuch</b> für {GE["besuchMinuten"]} Minuten kann jeder beantragen: Shop → Beantragen und Anklage → Beantragen → Gefängnisbesuch. Ist er erlaubt, trittst du ihn an derselben Stelle an.<br><b>Sperre:</b> Eine Zeit lang kein Teleportieren und kein Geldsystem. <b>Exil:</b> Du landest weit weg von zu Hause und bist dort zusätzlich gesperrt. Hier läuft die Zeit nur online, und nach dem Exil kommst du von selbst zurück.</div>

<h2><span class="nr">13</span>Abstimmungen</h2>
<p>Startet ein Operator eine Abstimmung, öffnet sich bei allen ein Stimmzettel. Später abstimmen: <span class="cmd">/abstimmen</span> oder im Shop. Jeder hat eine Stimme, die Wahl ist geheim, und nur die Operatoren sehen das Ergebnis.</p>

<h2><span class="nr">14</span>Clans</h2>
<p>Alles unter <span class="cmd">/clan</span> oder im Shop → <b>Clans</b>. Du kannst bis zu <b>3 Clans gründen</b> und in höchstens <b>3 Mitglied</b> sein. Welcher neben deinem Namen steht, suchst du selbst aus.</p>
<ul>
  <li><b>Einladen:</b> macht der Chef, auch wenn der Spieler offline ist. Die Einladung beantwortest du mit <span class="cmd">/clan</span>.</li>
  <li><b>Clankonto:</b> Alle dürfen einzahlen, abheben darf nur der Chef. Jede Buchung sehen alle Mitglieder, die online sind.</li>
  <li><b>Clantruhe:</b> 27 Plätze für alle Mitglieder. Du erreichst sie auch an jeder Endertruhe (schleichen + anklicken).</li>
  <li><b>Versammlung:</b> Jedes Mitglied kann eine einberufen. Die anderen können sich 10 Minuten lang dorthin teleportieren.</li>
</ul>

<h2><span class="nr">15</span>Zeitung</h2>
<p>Mit <span class="cmd">/zeitung</span> oder im Shop → <b>Zeitung</b> kaufst du Ausgaben für 1 bis 300 $. <b>Online</b> kannst du sie immer wieder lesen. Von jeder Ausgabe gibt es außerdem <b>20 gedruckte Exemplare</b>:
benutzen = lesen, auf einen Block klicken = hinlegen, dann kann sie jeder lesen. Schleichen + Klick nimmt sie wieder mit. Beim Lesen kannst du einmal bis zu 100 $ Trinkgeld geben.</p>

<h2><span class="nr">16</span>Restaurants</h2>
<p><b>Essen gehen:</b> Shop → <b>Lokale</b> (oder <span class="cmd">/lokale</span>) zeigt alle Restaurants mit Betreiber und Speisekarte und bringt dich hin. Setz dich dort auf ein <b>Sitzkissen</b>, dann öffnet sich die Karte zum Bestellen. Ein Getränk gehört immer dazu.</p>
<p><b>Eigenes Restaurant:</b> Kauf den Beruf <b>Restaurantbetreiber</b>. Alles Weitere steht unter <span class="cmd">/restaurant</span>:</p>
<ol>
  <li>Namen geben und <b>Eingang hier festlegen</b>. Dorthin teleportieren sich die Gäste, und du selbst auch: einfach den <b>Kochlöffel</b> benutzen. Schleichen + benutzen öffnet das Menü.</li>
  <li><b>Speisen auswählen</b> und <b>Preise festlegen</b> (1 bis {RE("maxPreis")} $).</li>
  <li>Geld in die Kasse legen und <b>Gerichte einkaufen</b>: {RE("einkauf")} $ pro Stück. Zwölf Gerichte gibt es nur im Restaurant, zum Beispiel Königsberger Klopse, Salat, Kaiserschmarrn und Crêpe. Die Einnahmen landen in der Kasse, auch wenn du offline bist.</li>
  <li><b>Sitzkissen</b> aufstellen, höchstens {RE("umkreis")} Blöcke vom Eingang entfernt. Es gibt sie im Shop unter „Besonderes“. Schleichen + Klick hebt sie wieder auf.</li>
  <li><b>Mitarbeiter</b> eintragen: Sie dürfen Gerichte aus der Kasse nachkaufen und sich zum Restaurant teleportieren, sonst nichts.</li>
</ol>
<p>Das <b>Gesundheitsamt</b> kann ein Restaurant für eine Weile schließen. Wechselst du den Beruf, schließt dein Restaurant. Die Kasse bekommst du ausgezahlt, der Vorrat ist weg.</p>

<h2><span class="nr">17</span>Bereiche und Grundstücke</h2>
<p>Mit <span class="cmd">/claim</span> → <b>Hier sichern</b> (oder Shop → Grundstücke und Makler) gehört dir das Gebiet um dich herum: <b>{CL["breite"]} × {CL["breite"]} Blöcke, {CL["hoehe"]} hoch</b>, davon {CL["unten"]} Blöcke unter deinen Füßen. Das kostet <b>{fmt(CL["preis"])}</b>. Bereiche dürfen sich nicht überschneiden.</p>
<ul>
  <li><b>Geschützt:</b> Andere können dort nichts setzen, abbauen, ausschütten oder anzünden und keine Truhen, Öfen und Schilder benutzen. Auch Explosionen machen nichts kaputt. Türen, Knöpfe, Werkbänke, Geldautomaten und Truhen-Shops funktionieren für alle.</li>
  <li><b>Mitbenutzer:</b> Wähle aus, wer bei dir mitbauen und alles benutzen darf.</li>
  <li><b>Vergrößern:</b> {fmt(CL["proBlock"])} pro Block und Richtung (Norden, Süden, Osten, Westen, oben, unten), höchstens {CL["maxLaenge"]} Blöcke pro Seite. „Grenze zeigen“ lässt die Kanten funkeln.</li>
  <li><b>Verkaufen:</b> Lege einen Preis fest. Andere finden dein Grundstück unter „Grundstücke kaufen“ und bekommen es mit allem, was darauf steht.</li>
</ul>
<div class="tipp warn"><b>Achtung:</b> Kolben, Wasser und Lava von außerhalb hält der Schutz nicht auf, und Tiere sind nicht geschützt. Lass am Rand etwas Platz. Du kannst höchstens {CL["maxProSpieler"]} Bereiche haben.</div>

<h2><span class="nr">18</span>Makler</h2>
<p>Ein Makler verkauft Items und Grundstücke für dich, auch wenn du offline bist. Alles unter <span class="cmd">/makler</span> oder Shop → <b>Grundstücke und Makler</b>.</p>
<ul>
  <li><b>Beauftragen:</b> Item in die Hand nehmen, <b>Makler beauftragen</b>, Makler und Preis (mindestens {fmt(MA["mindestpreis"])}) angeben. Beim Verkauf bekommt er <b>{MA["anteil"]} %</b>, du den Rest. Bis zum Verkauf kannst du dein Item unter „Meine Aufträge“ zurückholen.</li>
  <li><b>Kaufen:</b> unter <b>Angebote der Makler</b> oder mit einem Klick auf eine Werbetafel.</li>
  <li><b>Selbst Makler werden:</b> Der Beruf kostet {fmt(GW["makler"]["preis"])}, dazu gibt es <b>Hemd und Krawatte</b>. Im <b>Büro</b> nimmst du Aufträge an oder lehnst sie ab. <b>Werbetafeln</b> mit Bild und Text stellst du an den Orten auf, die die Operatoren festgelegt haben: 3 breit und 2 hoch für {fmt(MA["tafelKlein"])}, 4 breit und 3 hoch für {fmt(MA["tafelGross"])}.</li>
</ul>

<h2><span class="nr">19</span>Tierheim</h2>
<p>Klick einen <b>Tierpfleger</b> an (grüne Mütze mit Pfote). Nur bei ihm bekommst du Tiere, und jedes hat einen Namen, den du beim Adoptieren ändern kannst. Du bekommst eine <b>Transportbox</b>: Klick damit auf den Boden, dann kommt dein Tier heraus. Hund, Katze, Papagei, Pferd, Esel und Lama sind schon zahm. Fische kannst du nur im Wasser freilassen.</p>
<p>{TIERE}</p>

<h2><span class="nr">20</span>Überraschungseier und Sprenkel-Werkzeuge</h2>
<p>Der Eierhändler mit dem grünen Hut verkauft Überraschungseier. Klick ihn an: Du siehst mit Bildern, was drin sein kann. Nimm das Ei in die Hand und benutze es, dann geht es auf. Jeder kann höchstens <b>{UEMAX} Eier in {UETAGE} Minecraft-Tagen</b> kaufen.</p>
<table>
  <tr><th>Ei</th><th class="z">leer</th><th class="z">Kleinigkeit</th><th class="z">gut</th><th class="z">richtig gut</th><th class="z">Hauptgewinn</th></tr>
  {EIERTABELLE}
</table>
<p>Der <b>Hauptgewinn</b> ist ein Leuchtfeuer (Beacon) oder eines von zwei Werkzeugen, die es nirgends zu kaufen gibt und die nie kaputtgehen:</p>
<ul>
  <li><b>Sprenkel-Spitzhacke:</b> baut 3 × 3 Blöcke auf einmal ab. Schaust du nach vorn, steht die Fläche aufrecht, schaust du steil nach oben oder unten, liegt sie.</li>
  <li><b>Sprenkel-Axt:</b> fällt den ganzen Baum, die Blätter verschwinden danach von selbst. Gebaute Holzhäuser bleiben stehen.</li>
</ul>
<p>Beide sind so stark wie Netherit und lassen Truhen und fremde Bereiche in Ruhe. Auch der Bonus für Minengräber und Holzfäller zählt für jeden Block.</p>

{STRUKTUREN}
<h2 class="seite"><span class="nr">{22 if STRUKTUREN else 21}</span>Preisliste des Shops</h2>
<p>Für den <b>Preis</b> kaufst und verkaufst du. Steht rechts ein eigener Betrag, bekommst du beim <b>Verkauf</b> nur diesen.</p>
<div class="preise">{preise}</div>

<footer>Geldsystem{f" · {SERVER}" if SERVER else ""} · Stand Januar 2027</footer>
</body></html>
"""

amt = KOPF + f"""
<header><div><h1>Anleitung für Amtsträger</h1><p>Operatoren, {PRAESIDENT}, Bürgermeister, Richter, Bankdirektor, Weihnachtsmann, Journalist und Gesundheitsamt{f" – {SERVER}" if SERVER else ""}</p></div><div class="gross">§</div></header>

<p>Im Shop-Menü (Geldbeutel) gibt es für euch den Knopf <b>„Klagen und Beantragungen“</b>. Jeder sieht dort nur seinen Bereich:</p>
<table>
  <tr><th></th><th>Klagen</th><th>Beantragungen und Kreditfristen</th><th>Bank-Verwaltung</th></tr>
  <tr><td><b>Operator</b></td><td>ja</td><td>ja</td><td>ja</td></tr>
  <tr><td><b>{PRAESIDENT}</b></td><td>–</td><td>ja</td><td>–</td></tr>
  <tr><td><b>Bürgermeister</b></td><td>–</td><td>ja</td><td>–</td></tr>
  <tr><td><b>Richter</b></td><td>ja</td><td>–</td><td>–</td></tr>
  <tr><td><b>Bankdirektor</b></td><td>–</td><td>ja</td><td>ja</td></tr>
</table>
<p>Neues wird euch gemeldet: sofort im Chat und noch einmal beim Einloggen.</p>

<h2><span class="nr">1</span>Bürgermeister</h2>
<p>Du bearbeitest Beantragungen: im Shop-Menü oder mit <span class="cmd">/antraege</span>. Der Spieler bekommt bei jeder Änderung Bescheid.</p>
<ul>
  <li><b>Als gesehen markieren</b>, <b>In Bearbeitung</b>, <b>Später</b>: Der Antrag bleibt offen.</li>
  <li><b>Bearbeitet</b>: erledigt. Bei einem Geldautomaten bekommt der Spieler ihn sofort und darf ihn selbst aufstellen. Einen Gefängnisbesuch darf er danach selbst antreten.</li>
  <li><b>Ablehnen</b>: am besten mit Begründung.</li>
  <li><b>„… Tage mehr für Kredit“</b>: Der Spieler möchte seinen Kredit später zurückzahlen. Genehmigen, ablehnen oder als gesehen markieren.</li>
</ul>
<p>In deiner Amtszeit trägst du den <b>Zylinder</b>. Er schützt wie ein Netherithelm und geht nie kaputt.</p>

<h2><span class="nr">2</span>Bankdirektor</h2>
<p>Du bekommst einen <b>Schnurrbart</b> und eine <b>Kreditkarte</b>. Alles unter <span class="cmd">/{NAMEN["verwaltung"]}</span> oder <span class="cmd">/bank</span> → Bank-Verwaltung. Beantragungen bearbeitest du wie der Bürgermeister.</p>
<ul>
  <li><b>Kreditzinsen einstellen:</b> 0 bis {BK["kreditzinsMax"]} %, einmalig beim Aufnehmen. Laufende Kredite ändern sich nicht.</li>
  <li><b>Banknutzung verweigern/erlauben:</b> nur mit Begründung, der Spieler bekommt sie zu lesen. Er kann dann nur noch seinen Kredit zurückzahlen.</li>
  <li><b>Kreditkarte:</b> Klick damit auf einen Geldautomaten, dann dreht er sich. Benutzt du sie in der Luft, kannst du dich zur Bank teleportieren.</li>
  <li><b>Geld vom Staat leihen:</b> höchstens so viel, wie in der Staatskasse ist, dazu kommen die Zinsen, die {PRAESIDENT} oder Operatoren festlegen. Ist die Frist vorbei, wird das Geld von selbst vom Konto der Bank abgebucht. Das Leihen kann auch verboten sein. Die Schulden stehen oben in der Verwaltung, zurück geht es mit <b>Dem Staat zurückzahlen</b>. Operatoren und Bürgermeister bekommen jedes Mal eine Meldung.</li>
  <li><b>Standort der Bank hier festlegen:</b> einmal in der Bank stehen und anklicken, vorher funktioniert das Teleportieren nicht. Operatoren können das auch.</li>
  <li><b>Meldungen anzeigen:</b> was in der Bank passiert ist.</li>
</ul>

<h2 class="seite"><span class="nr">3</span>Richter</h2>
<p>Du bekommst <b>Perücke</b> und <b>Hammer</b>. Benutze den Hammer auf einem Tisch oder Block, dann klopft er. Kaputt machen kann er nichts.</p>
<ol>
  <li><b>Klage prüfen</b> (Shop-Menü oder <span class="cmd">/gericht</span>): Termin mit Ort und Zeit festlegen oder ablehnen. Erst mit dem Termin erfahren alle Beteiligten davon.</li>
  <li><b>Eröffnen:</b> <span class="cmd">/gericht eröffnen</span>. Ankläger, alle Angeklagten und ein Operator (nicht du selbst) müssen online sein.</li>
  <li><b>Beenden:</b> <span class="cmd">/gericht beenden</span>. Du schlägst das Urteil vor, der Operator muss zustimmen. Lehnt er ab, entscheidest du neu. Du kannst auch vertagen.</li>
</ol>
<table>
  <tr><th>Urteil</th><th>Folge</th></tr>
  <tr><td>Recht für den Angeklagten</td><td>Der Ankläger zahlt jedem Angeklagten {fmt(GE["entschaedigung"])}.</td></tr>
  <tr><td>Verwarnung</td><td>Alle erfahren davon, sonst passiert nichts.</td></tr>
  <tr><td>Geldstrafe</td><td>geht an die Staatskasse, erst vom Bargeld, dann von den Konten</td></tr>
  <tr><td>Gefängnis</td><td>1 bis {tausend(GE["maxHaft"])} Minecraft-Tage. Ein Tag dauert 20 Minuten, 72 Tage sind ein echter Tag. Die Zeit läuft auch offline. Bevor du das Urteil vorlegst, siehst du die echte Dauer</td></tr>
  <tr><td>Sperre</td><td>1 bis {GE["maxSperre"]} Minuten ohne Teleportieren und Geldsystem, die Zeit läuft nur online</td></tr>
  <tr><td>Exil</td><td>1 bis {GE["maxExil"]} Minuten, {fmt(GE["exilAbstand"]).replace(" $", "")} Blöcke weit weg und zusätzlich gesperrt. Geht nicht zusammen mit Gefängnis</td></tr>
  <tr><td>Pfändung</td><td>Items im Inventar, die im Shop mehr als {fmt(BK["pfandAb"])} kosten, gehen an die Staatskasse. Truhen bleiben unberührt.</td></tr>
  <tr><td>Eigene Entscheidung</td><td>frei formuliert, darum kümmert ihr euch selbst</td></tr>
</table>
<div class="tipp warn">Einen Fall, an dem du selbst beteiligt bist, darfst du nicht verhandeln.</div>

<h2 class="seite"><span class="nr">4</span>Operatoren</h2>
<table>
  <tr><th>Befehl</th><th>Was passiert</th></tr>
  <tr><td><span class="cmd">/job &lt;spieler&gt; &lt;amt&gt;</span></td><td>Bankdirektor, Richter, Bürgermeister, Präsident, Weihnachtsmann, Journalist oder Gesundheitsamt ernennen, mit <code>Spieler</code> endet das Amt. Einfacher im Shop-Menü: <b>Ämter vergeben</b>, auch für Spieler, die offline sind</td></tr>
  <tr><td><span class="cmd">/gefaengnis</span></td><td><b>Zellen</b> dort festlegen, wo du stehst, so viele du willst; Gefangene jederzeit freilassen oder verlegen, Exil und Sperren beenden</td></tr>
  <tr><td><span class="cmd">/praesident</span></td><td>Staatskasse, Steuer und Regeln für das Geld, das die Bank beim Staat leiht (Kapitel 8)</td></tr>
  <tr><td><span class="cmd">/gluecksstand</span></td><td>Verkäufer für Überraschungseier genau dort aufstellen, wo du stehst. Umbenennen, umsetzen und schließen: anklicken → <b>Stand verwalten</b></td></tr>
  <tr><td><span class="cmd">/gericht</span></td><td>Klagen bearbeiten, Urteilen zustimmen</td></tr>
  <tr><td><span class="cmd">/abstimmen</span></td><td>Abstimmungen verwalten (auch im Shop-Menü)</td></tr>
  <tr><td><span class="cmd">/geben &lt;spieler&gt; &lt;betrag&gt;</span></td><td>Geld geben, negativ = abziehen, <code>@a</code> = alle</td></tr>
  <tr><td><span class="cmd">/kristall &lt;spieler&gt; &lt;anzahl&gt;</span></td><td>Kristalle vergeben</td></tr>
  <tr><td><span class="cmd">/steuer &lt;0–{STEUER_MAX}&gt;</span></td><td>Steuer pro Minecraft-Tag, 0 = aus. Neue Spieler starten mit nur {fmt(START)}!</td></tr>
  <tr><td><span class="cmd">/auszahlen &lt;spieler&gt; &lt;betrag&gt;</span></td><td>aus der Staatskasse zahlen</td></tr>
  <tr><td><span class="cmd">/automat</span></td><td>Geldautomat bekommen; schleichen + anklicken dreht ihn</td></tr>
  <tr><td><span class="cmd">/bankbeauftragter &lt;spieler&gt; ja|nein</span></td><td>Helfer für die Bank, ohne Rang und ohne Zinsen einzustellen</td></tr>
  <tr><td><span class="cmd">/sperre &lt;spieler&gt; teleport|geld|alles</span></td><td>Spieler sperren, <span class="cmd">/entsperre …</span> hebt es auf</td></tr>
  <tr><td><span class="cmd">/tierheim</span></td><td>Tierpfleger genau dort aufstellen, wo du stehst, und dem Tierheim einen Namen geben</td></tr>
  <tr><td><span class="cmd">/werbeplatz</span></td><td>Orte für Werbetafeln festlegen, Tafeln abnehmen</td></tr>
  <tr><td><span class="cmd">/claim</span></td><td><b>Alle Bereiche</b> ansehen und löschen. Operatoren dürfen in jedem Bereich bauen</td></tr>
</table>
<h3>Tierheim</h3>
<p>Der Pfleger schaut in deine Richtung, dreht sich, läuft aber nicht weg. Umbenennen, umsetzen und schließen: anklicken → ganz unten <b>Tierheim verwalten</b>. Du kannst mehrere Tierheime aufstellen. Die Einnahmen gehen an die Staatskasse.</p>
<h3>Werbeplätze</h3>
<p>Stell dich dorthin, wo die Mitte der Tafel stehen soll, und schau in die Richtung, in die sie zeigen soll. Halte 4 Blöcke Breite und 3 Blöcke Höhe frei. Ist ein Platz festgelegt, stellt ein Makler dort seine Tafel auf. Sie bleibt, bis er oder ein Operator sie abnimmt.</p>
<h3>Spieler-Zugriff</h3>
<p>Shop-Menü → <b>Spieler-Zugriff</b> → Spieler wählen: Bargeld, Bankkonten, Inventar, Rüstung und Endertruhe ansehen und ändern. <b>Jede Änderung wird allen Operatoren gemeldet</b> und steht im Protokoll.
Ist der Spieler offline, siehst du bei den Items den letzten Stand und kannst nur Geld ändern.</p>
<h3>Pflanzer</h3>
<p>Den Stab gibt es nur im Kreativmodus, und er funktioniert nur bei Operatoren. Klick damit auf einen Grasblock mit 6 Blöcken Platz darüber, dann wächst sofort eine kleine Eiche.</p>
<h3>Kuscheltiere und Sprenkel-Werkzeuge verschenken</h3>
<p>Shop-Menü → <b>Verschenken</b>: Kuscheltier, Sprenkel-Spitzhacke oder Sprenkel-Axt und dann den Spieler wählen. Der Spieler muss online sein.</p>
<h3>Geschenke unter dem Weihnachtsbaum</h3>
<p>Klick einen Weihnachtsbaum an, dann erscheinen Geschenke darunter. Noch ein Klick räumt sie weg. Sie sind nur Dekoration. Schleichen + Klick packt jeden Baum ein.</p>
<h3>Abstimmung starten</h3>
<p>Shop-Menü → <b>Abstimmungen</b> → <b>Neue Abstimmung</b>: Frage, 2 bis 5 Antworten und Laufzeit in Minuten. Sie endet, wenn alle abgestimmt haben, die gerade online sind, oder wenn die Zeit um ist.
Du kannst sie auch früher beenden (mit Ergebnis) oder abbrechen (ohne). Das Ergebnis sehen nur Operatoren.</p>
<div class="tipp">Klappt ein Kurzbefehl nicht, geht immer die lange Form, z.&nbsp;B. <code>/geld:job Anna Richter</code>.</div>

<h2><span class="nr">5</span>Weihnachtsmann</h2>
<ol><li><b>Shop-Menü → Geschenk verschicken</b>, dann ein Item aussuchen (Shop-Preis höchstens 15.000 $). Du bezahlst nichts.</li><li>Spieler auswählen. Es geht auch, wenn er offline ist.</li></ol>
<p>Das Paket erscheint bei ihm, sobald er online ist, und folgt ihm, bis er es anklickt. Jeder Spieler kann <b>ein Geschenk pro Tag</b> bekommen.
Das Kostüm ziehst du automatisch an. Trägst du schon eine Rüstung, liegt es im Inventar.</p>

<h2><span class="nr">6</span>Journalist</h2>
<ol><li><span class="cmd">/zeitung</span> → <b>Redaktion</b>: Titel, Art (Tages-, Wochen-, Monatszeitung oder Sonderausgabe) und Preis von 1 bis 300 $ festlegen.</li>
<li>Bis zu 10 Artikel mit je 1.000 Zeichen schreiben. Der Entwurf bleibt gespeichert, bis du ihn veröffentlichst.</li>
<li><b>Veröffentlichen:</b> Alle Spieler werden informiert, danach lässt sich nichts mehr ändern. Verkaufspreis und Trinkgeld gehen an dich, auch wenn du offline bist.</li></ol>
<p>Operatoren können eine Ausgabe löschen.</p>

<h2><span class="nr">7</span>Gesundheitsamt</h2>
<ol><li>Shop-Menü → <b>Gesundheitsamt</b>: Restaurant wählen, Speisekarte ansehen, bei Bedarf hinteleportieren.</li>
<li><b>Schließen:</b> Grund und Dauer (30 Minuten bis 7 Tage) angeben. Alle Spieler sehen die Meldung, und das Restaurant kann so lange nichts verkaufen. Danach öffnet es von selbst, früher geht es mit <b>Wieder öffnen</b>.</li>
<li><b>Absperrband holen</b> und vor den Eingang stellen. Nur das Gesundheitsamt und Operatoren können es aufstellen und entfernen.</li></ol>
<p>Operatoren finden das Menü unter Shop → Lokale → <b>Gesundheitsamt</b>.</p>

<h2><span class="nr">8</span>{PRAESIDENT}</h2>
<p>Du darfst alles, was der Bürgermeister darf (Kapitel 1). Dazu kommt <span class="cmd">/praesident</span> oder Shop-Menü → <b>Regierung</b>:</p>
<ul>
  <li><b>Aus der Staatskasse auszahlen:</b> Spieler, Betrag und Grund angeben. Jede Auszahlung wird den Operatoren gemeldet.</li>
  <li><b>Steuer festlegen:</b> 0 bis {fmt(STEUER_MAX)} pro Minecraft-Tag.</li>
  <li><b>Bank das Leihen verbieten</b> oder wieder erlauben.</li>
  <li><b>Frist und Zinsen für die Bank:</b> Zinsen von 0 bis {BK["staatZinsMax"]} % gelten für neu geliehenes Geld. Die Frist (am Anfang {BK["staatFrist"]} Minecraft-Tage) kannst du auch für die jetzigen Schulden setzen. Danach wird von selbst abgebucht, notfalls in Teilen.</li>
</ul>
<p>Du trägst <b>Anzug, Krawatte und graue Haare</b>. Hast du schon eine Rüstung an, liegt alles im Inventar.</p>

<footer>Geldsystem für Amtsträger{f" · {SERVER}" if SERVER else ""} · Stand Januar 2027</footer>
</body></html>
"""

for name, text, pdf in (("anleitung", html, PDF), ("amtstraeger", amt, HIER.parent / "Anleitung-Amtstraeger.pdf")):
    datei = HIER / f"{name}.html"
    datei.write_text(text, encoding="utf-8")
    print(f"HTML: {datei}")
    if len(sys.argv) > 1 and sys.argv[1] == "pdf":
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={pdf}", datei.as_uri()],
            check=True,
            stderr=subprocess.DEVNULL,
        )
        print(f"PDF: {pdf}")

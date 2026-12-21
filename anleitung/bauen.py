#!/usr/bin/env python3
"""Erzeugt anleitung.html (und mit Argument 'pdf' auch die PDF) für das Geldsystem.
Preise, Startgeld und Kristallwert werden aus Geld_BP/scripts/config.js gelesen.

    python3 bauen.py        # nur HTML
    python3 bauen.py pdf    # HTML + ../Anleitung-Geldsystem.pdf (Chrome headless)

Steht in anleitung/servername.txt ein Name, erscheint er in Kopf- und Fußzeile.
"""
import re
import subprocess
import sys
from pathlib import Path

HIER = Path(__file__).resolve().parent
CONFIG = HIER.parent / "Geld_BP/scripts/config.js"
HTML = HIER / "anleitung.html"
PDF = HIER.parent / "Anleitung-Geldsystem.pdf"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

src = CONFIG.read_text(encoding="utf-8")
SERVERDATEI = HIER / "servername.txt"
SERVER = SERVERDATEI.read_text(encoding="utf-8").strip() if SERVERDATEI.exists() else ""
zahl = lambda name: int(re.search(rf"{name}\s*=\s*(\d+)", src).group(1))
START, KRISTALL, STEUER_MAX = zahl("START_GELD"), zahl("KRISTALL_WERT"), zahl("STEUER_MAX")
KOFFER = zahl("GELDKOFFER_WERT")
wert = lambda w: int(w) if w.isdigit() else zahl(w)  # Preis als Zahl oder Konstante
bank_src = src.split("export const BANK")[1].split("};")[0]
BK = {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", bank_src)}

NAMEN = dict(re.findall(r'(\w+):\s*"([^"]*)"', (CONFIG.parent / "namen.js").read_text(encoding="utf-8")))
BANK, KURZ, AUTOMAT = NAMEN["bank"], NAMEN["kurz"], NAMEN["automat"]
BANKTITEL = BANK if BANK == KURZ else f"{BANK} ({KURZ})"

kategorien = []
for block in re.split(r"\{\s*name:\s*\"", src.split("export const SHOP")[1].split("export const")[0])[1:]:
    kname = block.split('"', 1)[0]
    voll = re.search(r"verkaufVoll:\s*true", block) is not None
    items = re.findall(r'name:\s*"([^"]+)",\s*preis:\s*(\w+)(,\s*nurKauf:\s*true)?', block)
    kategorien.append((kname, voll, [(n, wert(p), bool(nk)) for n, p, nk in items]))

verkauf = lambda p, voll=False: p if voll else max(1, p * 5 // 6)
volle = [k for k, v, _ in kategorien if v]
regel = "Kaufen = Listenpreis, Verkaufen = 5/6 davon (abgerundet, mindestens 1 $)" + (
    f"; {', '.join(volle)} verkaufst du zum vollen Preis" if volle else ""
) + ". Bei „–“ kauft der Shop nichts zurück." 
fmt = lambda n: f"{n:,}".replace(",", ".") + " $"


def preistabelle(kname, voll, items):
    zeilen = "".join(
        f"<tr><td>{n}</td><td class='z'>{fmt(p)}</td><td class='z v'>{'–' if nk else fmt(verkauf(p, voll))}</td></tr>" for n, p, nk in items
    )
    return f"<div class='pt'><h3>{kname}</h3><table><tr><th>Item</th><th class='z'>Kaufen</th><th class='z'>Verkaufen</th></tr>{zeilen}</table></div>"


# Kategorien auf zwei Spalten verteilen, damit die Preisliste auf eine Seite passt
spalten, hoehe = ([], []), [0, 0]
for k, v, i in kategorien:
    s = 0 if hoehe[0] <= hoehe[1] else 1
    spalten[s].append(preistabelle(k, v, i))
    hoehe[s] += len(i) + 3
preise = "".join(f"<div>{''.join(sp)}</div>" for sp in spalten)

html = f"""<!DOCTYPE html>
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
  .preise {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start; }}
  .preise .pt {{ break-inside: avoid; }}
  .preise table {{ font-size: 8.8pt; }}
  .preise td {{ padding: 1.5px 6px; }}
  .preise th {{ padding: 3px 6px; }}
  .preise .pt h3 {{ margin: 5px 0 2px; }}
  .seite {{ break-before: page; }}
  .admin {{ border: 1.5px dashed #b8892a; border-radius: 8px; padding: 7px 11px; margin-top: 10px; font-size: 9.6pt; }}
  .admin h3 {{ margin: 0 0 3px; font-size: 10.3pt; color: #7a5a12; }}
  footer {{ margin-top: 10px; font-size: 8.5pt; color: #888; text-align: center; }}
</style></head><body>

<header><div><h1>Das Geldsystem</h1><p>Dollar verdienen, kaufen, verkaufen und handeln{f" – auf {SERVER}" if SERVER else ""}</p></div><div class="gross">$</div></header>

<h2><span class="nr">1</span>Dein Konto</h2>
<p>Beim ersten Einloggen bekommst du <b>{fmt(START)} Startgeld</b> und einen <b>Geldbeutel</b> ins Inventar. Dein Kontostand steht <b>unter deinem Namen</b> und
<b>rechts am Bildschirmrand</b> (weiß, z.&nbsp;B. <i>Konto: 1.250 $</i>). Ausblenden und wieder einblenden: <span class="cmd">/geldanzeige</span> Befehle tippst du im Chat mit <code>/</code> am Anfang.</p>
<div class="bsp"><span class="cmd">/geld</span><span class="erkl">zeigt deinen Kontostand</span> &nbsp; <span class="cmd">/geldhilfe</span><span class="erkl">zeigt alle Befehle</span></div>

<h2><span class="nr">2</span>Der Shop</h2>
<p><b>Geldbeutel benutzen</b> (wie Essen oder Werfen: rechte Maustaste bzw. auf dem Handy tippen und halten) oder <span class="cmd">/shop</span> tippen.
Dann <b>Kaufen</b> oder <b>Verkaufen</b> wählen, Item aussuchen, Anzahl einstellen – fertig.</p>
<ul>
  <li><b>Kaufen</b> kostet den Listenpreis, <b>Verkaufen</b> bringt 5/6 davon (Diamant: kaufen 100 $, verkaufen 83 $). <b>Baublöcke</b> und <b>Spezialitems</b> verkaufst du zum vollen Preis. Die Preisliste steht am Ende dieser Anleitung.</li>
  <li>Der Geldbeutel bleibt immer bei dir – auch nach dem Tod. Wegwerfen geht nicht.</li>
</ul>

<h2><span class="nr">3</span>Geld überweisen und Items verkaufen</h2>
<div class="zwei">
  <div class="box"><h3>Geld schicken</h3>
    <span class="cmd">/pay Anna 50</span>
    <p>Anna bekommt 50 $ von deinem Konto. Anna muss online sein; das Spiel schlägt die Namen beim Tippen vor.</p></div>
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

<h2 class="seite"><span class="nr">5</span>Kristalle und Geldkoffer</h2>
<p>Ein <b>Kristall</b> ist <b>{fmt(KRISTALL)}</b> wert, ein <b>Geldkoffer</b> <b>{fmt(KOFFER)}</b>. Kristalle gibt es als Preis bei Minispielen; beide kannst du im Shop
unter <b>Spezialitems</b> kaufen und zum vollen Preis zurückverkaufen. So kannst du Geld als Gegenstand weitergeben oder in einer Truhe aufbewahren.</p>
<ul>
  <li><b>Einlösen:</b> in die Hand nehmen und benutzen → Bargeld. <b>Beim Schleichen</b> benutzen löst den ganzen Stapel ein. Am <b>Geldautomaten</b> löst „Kristalle/Geldkoffer einlösen“ alle auf einmal ein.</li>
  <li><b>Verschenken:</b> Einfach wegwerfen (Taste Q) oder in eine Truhe legen – wer ihn aufhebt, kann ihn einlösen.</li>
</ul>

<h2><span class="nr">6</span>Codes</h2>
<p>Manchmal gibt es Codes mit Geschenken. Einlösen mit <span class="cmd">/code &lt;code&gt;</span> – jeden Code kannst du nur einmal benutzen. Den Code bekommst du vom Admin.</p>

<h2><span class="nr">7</span>Steuern und Staatskasse</h2>
<p>Die Admins können eine Steuer von 1 bis {STEUER_MAX} $ pro Minecraft-Tag festlegen. Wer an einem Tag online war, zahlt sie beim nächsten Tagesanbruch in die
<b>Staatskasse</b> – nie mehr, als er hat. Aus der Kasse bezahlen die Admins zum Beispiel Preise für Minispiele.</p>
<div class="bsp"><span class="cmd">/kasse</span><span class="erkl">zeigt, wie viel in der Staatskasse ist und wie hoch die Steuer gerade ist</span></div>

<h2><span class="nr">8</span>Alle Befehle auf einen Blick</h2>
<table>
  <tr><th>Befehl</th><th>Was passiert</th></tr>
  <tr><td><span class="cmd">/geld</span></td><td>deinen Kontostand anzeigen</td></tr>
  <tr><td><span class="cmd">/shop</span></td><td>Shop öffnen (oder Geldbeutel benutzen)</td></tr>
  <tr><td><span class="cmd">/pay &lt;spieler&gt; &lt;betrag&gt;</span></td><td>Geld überweisen</td></tr>
  <tr><td><span class="cmd">/swap &lt;spieler&gt; &lt;preis&gt;</span></td><td>Item in der Hand an einen Spieler verkaufen</td></tr>
  <tr><td><span class="cmd">/code &lt;code&gt;</span></td><td>Code einlösen</td></tr>
  <tr><td><span class="cmd">/kasse</span></td><td>Staatskasse und Steuersatz</td></tr>
  <tr><td><span class="cmd">/bank</span></td><td>{BANK}: Konten, Einzahlen, Kredit</td></tr>
  <tr><td><span class="cmd">/geldanzeige</span></td><td>Kontoanzeige rechts aus- oder einschalten</td></tr>
  <tr><td><span class="cmd">/geldhilfe</span></td><td>Befehlsübersicht im Spiel</td></tr>
</table>
<div class="tipp">Klappt ein Kurzbefehl mal nicht, geht immer die lange Form mit <code>geld:</code> davor, z.&nbsp;B. <code>/geld:pay Anna 50</code>.</div>

<div class="admin"><h3>Nur für Admins (Operatoren)</h3>
<span class="cmd">/geben &lt;spieler&gt; &lt;betrag&gt;</span> Geld geben (negativ = abziehen, <code>@a</code> = alle) ·
<span class="cmd">/kristall &lt;spieler&gt; &lt;anzahl&gt;</span> Kristalle vergeben ·
<span class="cmd">/steuer &lt;0–{STEUER_MAX}&gt;</span> Steuer pro Tag (0 = aus) ·
<span class="cmd">/auszahlen &lt;spieler&gt; &lt;betrag&gt;</span> aus der Staatskasse zahlen</div>

<h2 class="seite"><span class="nr">9</span>{BANKTITEL}</h2>
<p>Die <b>{BANK}</b> verwahrt dein Geld auf Konten, zahlt Zinsen und verleiht Geld. Alles läuft über <span class="cmd">/bank</span> oder einen <b>{AUTOMAT}en</b>
(2 Blöcke hoch, mit „{NAMEN["schild"]}“-Schild). Am Automaten einfach <b>anklicken</b>.</p>
<div class="zwei">
  <div class="box"><h3>Konten</h3>
    <ul>
      <li>Bis zu <b>{BK["maxKonten"]} Konten</b>, jedes kostet einmalig <b>{fmt(BK["kontoGebuehr"])}</b> (geht an die Staatskasse).</li>
      <li><b>Eigener Geldautomat</b> für deine Basis: im Shop unter <b>Kaufen → Beantragen</b>. Wird der Antrag erledigt, bekommst du den Automaten und stellst ihn selbst auf.</li>
      <li><b>Einzahlen</b> geht überall mit <span class="cmd">/bank</span>, <b>Abheben</b> nur am Geldautomaten – höchstens <b>{fmt(BK["maxAbhebenProTag"])}</b> pro Konto und Minecraft-Tag.</li>
      <li><b>Zinsen:</b> {fmt(BK["zinsProHundert"])} je volle 100 $ auf dem Konto, alle {BK["zinsAlleTage"]} Minecraft-Tage, an denen du online warst.</li>
    </ul></div>
  <div class="box"><h3>Kredit</h3>
    <ul>
      <li>Leih dir bis zu <b>{fmt(BK["maxKredit"])}</b> – ohne Zinsen. Du hast immer nur einen Kredit.</li>
      <li>Zurückzahlen innerhalb von <b>{fmt(BK["kreditFrist"])[:-2]} Minecraft-Tagen</b>, auch in Raten (im Menü „Mein Kredit“).</li>
      <li>Reicht die Zeit nicht? <b>„Mehr Zeit beantragen“</b> – ein Admin oder Bankbeauftragter entscheidet.</li>
    </ul></div>
</div>
<div class="tipp warn"><b>Achtung:</b> Wer die Frist verpasst, wird <b>gepfändet</b>: dein ganzes Bargeld, alle Konten und alle Items im Inventar,
die im Shop mehr als {fmt(BK["pfandAb"])} wert sind, gehen an die Bank.</div>
<div class="admin"><h3>Nur für Admins und Bankbeauftragte</h3>
<span class="cmd">/{NAMEN["verwaltung"]}</span> Bank-Verwaltung: Bankkonto, Kredite, Fristverlängerungen; unter <b>Anträge</b> jeden Antrag auf „in Bearbeitung“, „später“, „bearbeitet“ oder „abgelehnt“ setzen (der Spieler bekommt Bescheid; „bearbeitet“ bei einem Automaten-Antrag gibt ihm den Automaten). Beim Einloggen siehst du alles Neue. ·
<span class="cmd">/automat</span> Geldautomat bekommen (Operatoren; schleichen + anklicken dreht ihn) ·
<span class="cmd">/bankbeauftragter &lt;spieler&gt; ja|nein</span> ernennen/abberufen ·
<span class="cmd">/sperre &lt;spieler&gt; teleport|geld|alles</span> und <span class="cmd">/entsperre …</span> Spieler sperren</div>

<h2 class="seite"><span class="nr">10</span>Preisliste des Shops</h2>
<p>{regel}</p>
<div class="preise">{preise}</div>

<footer>Geldsystem{f" · {SERVER}" if SERVER else ""} · Stand Dezember 2026</footer>
</body></html>
"""

HTML.write_text(html, encoding="utf-8")
print(f"HTML: {HTML}")
if len(sys.argv) > 1 and sys.argv[1] == "pdf":
    subprocess.run(
        [CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={PDF}", HTML.as_uri()],
        check=True,
        stderr=subprocess.DEVNULL,
    )
    print(f"PDF: {PDF}")

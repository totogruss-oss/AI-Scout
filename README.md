# AI Scout

Persönlicher Research-Agent, der die Arbeit ausgewählter KI-Expertinnen und -Experten beobachtet und in Kurzüberblicken, ausführlichen Berichten und einem durchsuchbaren Archiv aufbereitet. Grundlage ist Googles Gemini mit Google-Suche.

## Eigener API-Key (Bring Your Own Key)

AI Scout enthält **keinen** API-Key. Jede Person hinterlegt ihren eigenen Gemini-Key direkt in der App (**Einstellungen → Google-Schlüssel**, oben rechts). Die App führt in drei Schritten durch die Einrichtung und prüft den Key vor dem Speichern bei Google.

- Einen kostenlosen Key gibt es bei [Google AI Studio](https://aistudio.google.com/app/apikey). Für ausführliche Berichte und Profil-Recherchen können Kosten entstehen; diese laufen über das eigene Google-Konto.
- Der Key wird nur im Browser gespeichert und ausschließlich an Google gesendet. Es gibt keinen eigenen Server und keine Benutzerkonten.
- **Geteiltes oder schulisches Gerät:** Der Key gilt nur für die aktuelle Sitzung und wird beim Schließen des Tabs gelöscht. Im Browser ist das vorausgewählt.
- **Eigenes Gerät:** Der Key bleibt dauerhaft im Browser gespeichert. In der installierten App ist das vorausgewählt. Die Verantwortung dafür liegt bei der nutzenden Person.
- Empfehlung: In Google AI Studio ein Ausgabenlimit setzen.

## Wie der ausführliche Bericht geprüft wird

Der Bericht entsteht in drei Schritten:

1. **Suche in kleinen Gruppen.** Die aktiven Personen werden nach Kategorie in Gruppen von höchstens vier aufgeteilt und einzeln gesucht, damit niemand untergeht. Zeitraum: die letzten 14 Tage.
2. **Prüfung jedes Fundes.** Einträge ohne sicheres Datum oder außerhalb des Zeitraums werden aussortiert. Jeder verbleibende Eintrag wird mit den Treffern abgeglichen, die die Google-Suche tatsächlich geliefert hat.
3. **Einordnung und Auswahl.** Überschrift, Einleitung und Impulse entstehen ohne weitere Suche, nur aus den Funden, die die Suche stützt. Dabei werden höchstens zehn Einträge als „Das Wichtigste“ ausgewählt (höchstens zwei pro Person). Nur diese stehen aufgeklappt im Bericht; weitere und unbelegte Einträge sind eingeklappt und mit einem Klick erreichbar.

| Kennzeichnung | Bedeutung |
|---|---|
| **Quelle belegt** | Die Suche stützt genau diesen Eintrag, mit einem Treffer von derselben Website wie der Link. |
| **Teilweise belegt** | Die Suche stützt den Eintrag nur über eine andere Website, oder die Website des Links kam in der Suche vor, aber nicht zu diesem Eintrag. |
| **Unbelegt** | Kein Suchtreffer stützt den Eintrag. Link und Zuschreibung können falsch sein. |

Der **Prüfbericht** unter der Einleitung zeigt, zu wie vielen Personen gesucht wurde, was aussortiert wurde und für wen die Suche fehlgeschlagen ist.

**Abbrechen** stoppt die Recherche: Es starten keine weiteren Anfragen. Anfragen, die in diesem Moment schon laufen, kann Google trotzdem noch berechnen.

Der **Kurzüberblick** ist davon unabhängig: Er sucht allgemein nach KI-Nachrichten der letzten ein bis zwei Tage, nicht nach den Personen der Liste.

Grenzen: „Belegt“ heißt, dass die Suche den Eintrag stützt, nicht, dass jede Aussage stimmt. Beiträge auf X und LinkedIn erfasst die Google-Suche nur lückenhaft. Vor dem Weitergeben eines Eintrags gehört der eigene Blick in die Quelle dazu.

Für die Suche braucht der API-Key ein Kontingent für „Grounding with Google Search“. Meldet die App ein erschöpftes Kontingent, lässt sich das unter [ai.dev/rate-limit](https://ai.dev/rate-limit) prüfen.

## Prognose-Landkarte und Prognose-Wächter

Der Reiter **Landkarte** zeigt, wann die Expert:innen transformative KI erwarten und wie groß ihre Sorge vor katastrophalen Folgen ist. Jede Angabe trägt Quelle und Datum.

- **● gefüllter Punkt:** Risikostufe ist durch ein Zitat oder eine Zahl belegt. **○ hohler Punkt:** eigene Einordnung ohne Quelle.
- **Gestrichelte Spur:** frühere Aussagen derselben Person. So wird sichtbar, wie sich Prognosen verschieben.
- **Blasser Punkt:** Die neueste belegte Aussage ist älter als sechs Monate.

Der **Prognose-Wächter** sucht nach jedem ausführlichen Bericht (und auf Knopfdruck) nach neuen Aussagen aller aktiven Personen. Er prüft Funde wie beim ausführlichen Bericht gegen die Treffer der Google-Suche und legt sie als Vorschlag in den Eingang der Landkarte. Die Karte ändert sich erst, wenn ein Vorschlag übernommen wird. Wie der ausführliche Bericht braucht der Wächter ein Kontingent für „Grounding with Google Search“.

Über **PNG** und **SVG** lässt sich die Karte herunterladen, etwa zur Weiterverarbeitung in Canva.

## Daten sichern und auf mehreren Geräten nutzen

Recherchen, Markierungen und die Expertenliste liegen zunächst nur im Browser. Unter **Einstellungen → Daten & Sicherung** (oben rechts) gibt es drei Wege:

| Weg | Funktioniert auf | Hinweis |
|---|---|---|
| **Google Drive** | allen Geräten | speichert automatisch in `ai-scout-daten.json` im eigenen Drive; Einrichtung siehe [docs/google-drive-einrichtung.md](docs/google-drive-einrichtung.md) |
| **Automatisch in Datei** | Chrome, Edge, Dia, Arc am Computer | Datei am besten in einen OneDrive-, Google-Drive- oder iCloud-Ordner legen |
| **Manuelle Sicherung** | überall | Datei herunterladen und auf einem anderen Gerät einspielen |

Weichen zwei Stände voneinander ab, gewinnt der neuere. Bevor ein neuerer Stand aus der Cloud die Daten im Browser ersetzt, fragt die App nach. Der API-Key wird nie mitgesichert.

## Als App auf dem Handy installieren

AI Scout lässt sich wie eine App auf den Startbildschirm legen, ohne App-Store:

- **Android (Chrome):** Seite öffnen → Menü (drei Punkte) → **App installieren** bzw. **Zum Startbildschirm hinzufügen**.
- **iPhone/iPad (Safari):** Teilen-Symbol → **Zum Home-Bildschirm**.
- **Computer (Chrome, Edge, Dia, Arc):** Installieren-Symbol rechts in der Adresszeile.

Die installierte App nutzt dieselben Daten wie die Seite im Browser desselben Geräts. Für denselben Stand auf mehreren Geräten die Sicherung über Google Drive einrichten (siehe oben). Der API-Key muss auf jedem Gerät einmal hinterlegt werden. Die Oberfläche öffnet sich auch ohne Verbindung; Recherchen brauchen Internet.

## Lokal starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
npm run dev
```

Danach `http://localhost:3000` öffnen und den eigenen Key unter „Einstellungen“ hinterlegen. Eine `.env`-Datei wird nicht mehr benötigt.

Tests ausführen (Prüflogik und Ablauf der Recherche, ohne echte API-Aufrufe):

```bash
npm test
```

## Veröffentlichung über GitHub Pages

Der Workflow `.github/workflows/deploy-pages.yml` baut die App bei jedem Push auf `main` und veröffentlicht sie unter `https://<github-user>.github.io/<repo>/`.

Einmalig einrichten: Im Repository unter **Settings → Pages → Build and deployment → Source** die Option **GitHub Actions** wählen.

## Lizenz

Veröffentlicht unter der [MIT-Lizenz](LICENSE). Die Nutzung erfolgt ohne Gewähr; insbesondere für Kosten, die über den eigenen API-Key entstehen, ist jede Person selbst verantwortlich.

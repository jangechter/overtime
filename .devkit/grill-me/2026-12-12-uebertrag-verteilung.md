# Grill-me: Übertrag – Stunden über 10 h pro Tag auf andere Tage verteilen

- Mode: both
- Date: 2026-12-12
- Source: interview only

## Clarified
- Ziel und Erfolgskriterium: Die Stunden werden in einem anderen Programm gebucht; Erfolg ist, wenn Overtime pro Tag eine fertige Stundenzahl (gearbeitete Stunden) zum Abtippen zeigt, ohne Kopfrechnen.
- Rahmenbedingungen: Verteilt wird nur innerhalb derselben Woche und desselben Monats, Mo–Fr, ohne Feiertage, Krank und Urlaub; vergangene Tage der Woche dürfen Stunden aufnehmen. Gebucht wird wochenweise, gespeichert im anderen Programm erst am Monatsende.
- Grenze: fest 10 h netto (ohne Pause), keine Einstellung.
- Genauigkeit: Das andere Programm nimmt Zehntelstunden (5:30 = 5,5 h); einige Minuten Abweichung pro Woche durch Rundung sind in Ordnung.
- Krank/Urlaub: werden im anderen Programm nicht eingetragen.
- Arbeitgeber: Das Umverteilen der Stunden ist mit dem Arbeitgeber in Ordnung.

## Decisions
- Nur die Zeit über 10 h wird verschoben, nicht alle Tage zum Soll ausgeglichen – möglichst wenige Tage sollen von den echten Zeiten abweichen.
- Ziel der Verschiebung ist jeweils der Tag, der am weitesten unter dem Tagessoll liegt (Wasserstand-Prinzip, höchstens bis 10 h) – „möglichst nah am Tagessoll“.
- Nur Tage mit eingetragener Arbeitszeit nehmen Überzeit auf – kein Tag ohne Anwesenheit bekommt Stunden.
- Was sich nicht verteilen lässt, wird als „nicht verteilbar“ angezeigt; der Nutzer verteilt es manuell auf die nächste Woche.
- Anzeige in der Wochenansicht als Spalte „Buchen“: jeder Arbeitstag zeigt seinen Zehntelwert, abweichende Tage mit Markierung (z. B. „(+0,5)“), übrige Tage leer – einfach von oben nach unten abtippen.
- Der Rest erscheint als Hinweis bei der Wochensumme, pro Monatsteil bei Wochen über den Monatswechsel.
- Immer live berechnen, nichts speichern – einfach und ohne Datenbankänderung umkehrbar.
- Als Ganzes in einem Release ausliefern, ohne Zwischenstufe.
- Keine Alternativen erwogen – die Verteilung selbst ist das Ziel.

## Challenged
- Vergangene Tage nehmen Stunden auf vs. „einfach buchen“ → bereits gebuchte Tage müssten geändert werden → aufgelöst: Speichern erst am Monatsende, Änderungen innerhalb der Woche unproblematisch.
- Wochen über den Monatswechsel → Überzeit könnte in den bereits gespeicherten Vormonat wandern → geändert: nur innerhalb Woche und Monat verteilen.
- Rundung auf Zehntel → Wochensumme weicht von der echten Zeit ab („keine Zeit schenken“) → Nutzer hält fest: einige Minuten sind egal.
- Rest manuell in die nächste Woche vs. „nur innerhalb von Woche und Monat“ sowie Komplexität eines Übertrags → geändert: Übertrag bleibt draußen, nur Rest anzeigen.
- Gebuchte Werte weichen von tatsächlichen Tageszeiten ab (Arbeitszeitaufzeichnung) → Nutzer hält fest: vom Arbeitgeber gedeckt.
- Live-Berechnung ändert den Vorschlag still, wenn nach dem Buchen ein Eintrag korrigiert wird → Nutzer hält fest: immer live berechnen.

## Open
- none

## Not checked
- none

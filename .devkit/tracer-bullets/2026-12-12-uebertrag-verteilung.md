# Tracer bullets: Übertrag – Stunden über 10 h pro Tag auf andere Tage verteilen

- Date: 2026-12-12
- Source: .devkit/grill-me/2026-12-12-uebertrag-verteilung.md
- Entry point: UI – Wochenansicht (`src/WeekView.vue` mit `src/components/WeekRow.vue`), Daten über einen Tauri-Befehl aus dem Rust-Backend (`src-tauri/src/lib.rs`)

## How to work with this file

1. Take the first slice with `Status: todo` whose `Depends on` slices are all `done`. Set it to `in progress`.
2. Implement it including its tests. Stay within the slice.
3. Set `Status: done` only when the slice's tests pass (shown in tool output), the `Demo` steps were executed,
   and nothing was skipped. If the demo could not be executed, keep `in progress` and say why under `Notes`.
4. If a slice turns out too big, split it: `S2` becomes `S2a`, `S2b`, each with `Added: split from S2 – <reason>`;
   mark `S2` as `Status: split`. If a slice is missing, add it with the next free number and
   `Added: during S<k> – <reason>`. Never delete or renumber existing slices.
5. Every added or split slice must meet the same rules: end to end through the entry point, tested, demonstrable.

## Assumptions
- Rundung: Verteilt wird in Minuten. Erst der gebuchte Wert je Tag wird in Rust kaufmännisch auf Zehntelstunden gerundet (5:33 h = 5,55 h → 5,6; 5:32 h → 5,5; 5:27 h = 5,45 h → 5,5; 5:26 h → 5,4). Vue formatiert nur die gelieferten Zehntel (z. B. 55 → „5,5“), es rechnet nicht.
- Gleichstand: Liegen mehrere Zieltage gleich tief, steigen sie gemeinsam (Wasserstand). Einzelne übrige Minuten gehen an den frühesten dieser Tage.
- Markierung: Ein Tag gilt als abweichend, wenn der gebuchte Zehntelwert vom gerundeten echten Zehntelwert abweicht. Die Markierung zeigt diese Differenz mit Vorzeichen: Ziel-Tage „(+0,5)“, Tage über 10 h „(−2,0)“.
- Arbeit am Wochenende oder an einem Feiertag: Der Tag zeigt in „Buchen“ seinen eigenen Zehntelwert unverändert. Er gibt keine Zeit ab und nimmt keine auf. Krank, Urlaub und Tage ohne Eintrag bleiben in „Buchen“ leer.
- Rest: Der nicht verteilbare Rest wird in Zehntelstunden angezeigt, in Rust gerundet wie die Tageswerte.
- Das Tagessoll für „am weitesten unter dem Tagessoll“ ist das der angezeigten Woche (`History::at` mit dem Montag, wie in `week_summary`, `src-tauri/src/target.rs:72`). Es ist für alle Tage der Woche gleich. Damit ist der Tag mit den wenigsten gearbeiteten Minuten das Ziel, auch über das Soll hinaus bis höchstens 10 h.

## Open
- none

## Not checked
- none

## S1: Spalte „Buchen“ zeigt je Arbeitstag den Zehntelwert (noch ohne Verteilung)
- Goal: Die Wochenansicht hat eine Spalte „Buchen“, in der jeder Montag-bis-Freitag-Tag mit Arbeitszeit seinen in Rust auf Zehntel gerundeten Wert zeigt, live nach jedem Speichern.
- Risk: 1 (Annahme Rundung auf Zehntel), 4 (Schnittstelle des neuen Befehls – Form der Antwort mit Tageswerten, Markierung und Rest –, auf der S2, S3, S4 aufbauen)
- Demo: `npm run tauri dev`, Wochenansicht einer Woche ohne Monatswechsel. Mo 08:00–13:33 ohne Pause eintragen → „Buchen“ zeigt bei Mo „5,6“. Di als Urlaub markieren → Di bleibt in „Buchen“ leer. Samstag mit Arbeitszeit → zeigt den eigenen Zehntelwert. Ende von Mo auf 13:26 ändern → „Buchen“ springt ohne Neuladen auf „5,4“. Fenster auf die kleinste Breite (900 px) ziehen → die Spalte „Buchen“ ist vollständig sichtbar.
- Tests: Rust-Unit-Tests im neuen Modul bzw. in `target.rs` (`#[cfg(test)] mod tests`, englische Namen): Rundung auf Zehntel (5:33 → 56, 5:32 → 55, 5:27 → 55, 5:26 → 54, Grenzfälle bei 3 Minuten), nur Arbeitstage bekommen einen Wert, Krank/Urlaub/ohne Eintrag leer, Wochenende/Feiertag mit Arbeit zeigt eigenen Wert. Vitest in `WeekView.test.ts` / `WeekRow.test.ts` (deutsche Testnamen, handgeschriebener Fake für `invoke`, kein `vi.fn`): Spalte zeigt die gelieferten Zehntel als „5,5“, leere Tage leer, nach `saved` wird der Befehl erneut aufgerufen. Formatierer für Zehntel in `src/week.ts` mit Test in `src/week.test.ts`.
- Touches: neuer Tauri-Befehl in `src-tauri/src/lib.rs` (Registrierung in `generate_handler!`, `src-tauri/src/lib.rs:214`); Berechnung in `src-tauri/src/target.rs` oder einem neuen Modul daneben (nutzt `day_entries`, `src-tauri/src/target.rs:50`, und `week_of` aus `src-tauri/src/week.rs:17`); `src/WeekView.vue` (Laden wie `fetchSummary`/`reloadSummary`, `src/WeekView.vue:91`, neu laden bei `@saved`, `src/WeekView.vue:227`); `src/components/WeekRow.vue` (neue Spalte im Grid, `src/components/WeekRow.vue:151`); `src/week.ts` (Formatierer neben `formatDecimalHours`, `src/week.ts:33`)
- Depends on: none
- Open: none
- Status: done
- Notes: Umgesetzt: neues Modul `src-tauri/src/booking.rs` (`week_booking`, Antwort `{ days: [{ date, tenths }] }` – S2 ergänzt die Markierung, S3/S4 den Rest als weitere Felder), Befehl `week_booking` in `src-tauri/src/lib.rs`, Spalte in `src/components/WeekRow.vue` (Prop `booking`), Laden in `src/WeekView.vue` zusammen mit `week_summary`, `formatTenths` in `src/week.ts`. Die Rundungsbeispiele in Annahmen, Demo und Tests waren falsch (5:33 h ergibt kaufmännisch 5,6, nicht 5,5) und sind korrigiert. Tests grün: `cargo test` 219 bestanden, `npm test` 153 bestanden, `npm run build` und `cargo build` ohne Fehler. Demo vom Nutzer in der echten App ausgeführt (`npm run tauri dev`, 2026-12-13), da die Session das Fenster nicht bedienen kann und die echte Datenbank genutzt wird. Breite: Laut Code-Review passte die Zeile mit der neuen Spalte bei `minWidth` 760 px rechnerisch nicht mehr (728 px feste Spalten und Abstände bei rund 691 px verfügbar, `.days` hat `overflow: hidden`). Auf Wunsch des Nutzers ist `minWidth` in `src-tauri/tauri.conf.json` auf 900 px erhöht, statt die Spalten enger zu machen. So hat auch die Markierung aus S2 (z. B. „10,0 (−2,0)“) Platz. Bei 900 px bleiben rund 831 px für die Zeile. In der Demo geprüft. In S2 die Breite der Spalte „Buchen“ (4,5 rem) für die Markierung anpassen.

## S2: Zeit über 10 h nach dem Wasserstand-Prinzip verteilen, abweichende Tage markiert
- Goal: Netto-Zeit über 10 h an einem Mo–Fr-Tag wird auf die Tage derselben Woche mit Arbeitszeit verteilt, die am weitesten unter dem Tagessoll liegen (höchstens bis 10 h). „Buchen“ zeigt die neuen Werte mit Markierung.
- Risk: 1 (Annahmen Gleichstand, Markierung, Wochenende/Feiertag weder Quelle noch Ziel)
- Demo: `npm run tauri dev`, Woche ohne Monatswechsel und ohne Feiertag, Tagessoll 8 h. Mo 12:00 h, Di 6:00 h, Mi 7:00 h eintragen (netto) → „Buchen“: Mo „10,0 (−2,0)“, Di „7,5 (+1,5)“, Mi „7,5 (+0,5)“. Do ohne Eintrag bleibt leer und bekommt nichts. Die Werte vergangener Tage der Woche ändern sich mit, sobald ein späterer Tag über 10 h geht.
- Tests: Rust-Unit-Tests: ein Tag über 10 h, Ziel ist der niedrigste Tag; Wasserstand über mehrere Tage; Gleichstand verteilt gemeinsam, Restminute an den frühesten Tag; Zieltag wird nie über 10 h gefüllt; Tage ohne Eintrag, Krank, Urlaub, Feiertag und Wochenende nehmen nichts auf; Wochenend-/Feiertagsarbeit über 10 h gibt nichts ab; Markierung = gebuchte minus gerundete echte Zehntel. Vitest: Markierung „(+1,5)“ / „(−2,0)“ wird angezeigt, ohne Abweichung keine Markierung.
- Touches: Berechnung aus S1 (`src-tauri/src/target.rs` oder das in S1 angelegte Modul); `src/components/WeekRow.vue` (Markierung); Tests in `src/WeekView.test.ts` / `src/components/WeekRow.test.ts`
- Depends on: S1
- Open: none
- Status: done
- Notes: Umgesetzt in `src-tauri/src/booking.rs`: `distribute` (Wasserstand in Minuten, Grenze `LIMIT` = 600) und `is_workday` (Mo–Fr ohne gespeicherten Feiertag), die Antwort hat je Tag zusätzlich `shiftTenths` (gebuchte minus gerundete echte Zehntel). Das Tagessoll wird nicht gebraucht, weil es für alle Tage der Woche gleich ist (siehe Annahmen). Nach dem Code-Review hat der Nutzer entschieden: Ein Arbeitseintrag mit 0 Minuten (Pause so lang wie die Arbeitszeit) zählt wie ein Tag ohne Eintrag. Er erscheint nicht in „Buchen“ und nimmt keine Zeit auf. Dazu ein Test, dass die Verteilung ohne mögliche Zieltage endet. Die übrige Zeit, die keinen Platz findet, geht in S2 noch verloren, `distribute` gibt sie nicht zurück, das kommt in S3. Wochen über den Monatswechsel verteilen in S2 noch über die Monatsgrenze, das korrigiert S4. Oberfläche: Markierung `(+1,5)` / `(−2,0)` in Warnfarbe unter dem Wert (`src/components/WeekRow.vue`, Prop `booking` ist jetzt `{ tenths, shiftTenths }`), `formatTenthsShift` in `src/week.ts`. Tests grün: `cargo test` 231 bestanden, `npm test` 160 bestanden, `npm run build` und `cargo build` ohne Fehler. Demo vom Nutzer in der echten App ausgeführt (2026-12-13). Dabei auch das Layout der Stunden-Spalte geprüft. Auf Wunsch des Nutzers nach einer ersten Sichtprüfung: Die Dezimalstunden der Stunden-Spalte stehen jetzt immer unter den Stunden statt daneben, weil sie in der schmalen Spalte ungünstig umbrachen. Stunden und Buchen-Wert stehen in einer Flucht mit den Eingabefeldern. Ebenso steht die Markierung unter dem Buchen-Wert statt daneben. Umsetzung in `src/components/WeekRow.vue`: zweite Rasterzeile für Dezimalstunden und Markierung, `.hours` mit `display: contents`.

## S3: Nicht verteilbaren Rest als Hinweis bei der Wochensumme anzeigen
- Goal: Was sich innerhalb der Woche nicht verteilen lässt, erscheint als Hinweis „nicht verteilbar“ bei der Wochensumme, damit der Nutzer es manuell in die nächste Woche überträgt.
- Risk: 1 (Annahme: Rest in Zehntelstunden, in Rust gerundet)
- Demo: `npm run tauri dev`, Woche ohne Monatswechsel. Nur Mo 12:00 h eintragen → „Buchen“ Mo „10,0 (−2,0)“, bei der Wochensumme der Hinweis „2,0 h nicht verteilbar“. Di 9:00 h ergänzen → Di nimmt 1:00 h auf, Hinweis zeigt „1,0 h“. Di auf 8:00 h → Hinweis verschwindet, Di „10,0 (+2,0)“.
- Tests: Rust-Unit-Tests: Rest, wenn alle Zieltage bei 10 h sind; Rest, wenn es keine Zieltage gibt; kein Rest, wenn alles verteilt wurde; Rundung des Rests. Vitest in `WeekView.test.ts`: Hinweis erscheint mit dem gelieferten Rest, ohne Rest kein Hinweis, Aktualisierung nach `saved`.
- Touches: Berechnung aus S1/S2; `src/WeekView.vue` (Hinweis in der Zusammenfassung bei der Kachel `week-total`, `src/WeekView.vue:233`); `src/WeekView.test.ts`
- Depends on: S2
- Open: none
- Status: done
- Notes: Umgesetzt: `distribute` in `src-tauri/src/booking.rs` gibt zusätzlich die Minuten ohne Platz zurück. Dabei korrigiert: Nach der Verteilung der letzten Einzelminuten bei Gleichstand wird der Rest auf 0 gesetzt, sonst wären sie als Rest gemeldet worden. Die Antwort von `week_booking` hat das Feld `undistributedTenths` (in Rust gerundet, bis 2 Minuten ergibt 0 und keinen Hinweis). In `src/WeekView.vue` steht in der Kachel `week-total` die Zeile „2,0 h nicht verteilbar“ (`tile-detail`, Warnfarbe), nur bei Rest > 0, live nach jedem Speichern. S4 macht aus dem einen Wert einen Rest je Monatsteil. Tests grün: `cargo test` 235 bestanden, `npm test` 164 bestanden, `npm run build` und `cargo build` ohne Fehler. Demo vom Nutzer in der echten App ausgeführt (2026-12-13). Code-Review ohne Befunde.

## S4: Wochen über den Monatswechsel – nur innerhalb des Monatsteils verteilen, Rest je Monatsteil
- Goal: In einer Woche über den Monatswechsel wird Überzeit nur auf Tage desselben Monats verteilt, und der Rest erscheint getrennt je Monatsteil. Danach ist die Funktion vollständig (sie wird erst nach diesem Slice als Ganzes in einem Release ausgeliefert).
- Risk: none
- Demo: `npm run tauri dev`, Woche 28.09.–04.10.2026 (Mo–Mi September, Do–Fr Oktober, keine Feiertage). Mo 28.09. 6:00 h, Mi 30.09. 12:00 h, Do 01.10. 5:00 h eintragen (netto) → die 2:00 h vom 30.09. landen auf Mo 28.09. („8,0 (+2,0)“), Do 01.10. bleibt „5,0“ ohne Markierung. Dann Mo 28.09. löschen → kein September-Tag kann aufnehmen, Do bleibt unverändert, Hinweis „September: 2,0 h nicht verteilbar“. Do 01.10. auf 12:00 h → zusätzlich „Oktober: 2,0 h nicht verteilbar“.
- Tests: Rust-Unit-Tests: Verteilung bleibt im Monatsteil; Rest getrennt je Monatsteil; Woche ohne Monatswechsel unverändert (ein Rest); Woche über den Jahreswechsel. Vitest in `WeekView.test.ts`: zwei Rest-Hinweise mit Monatsnamen, nur Monatsteile mit Rest werden angezeigt.
- Touches: Berechnung aus S1–S3; `src/WeekView.vue` (Hinweis je Monatsteil); `src/WeekView.test.ts`
- Depends on: S3
- Open: none
- Status: done
- Notes: Umgesetzt: `week_booking` in `src-tauri/src/booking.rs` teilt die nach Datum sortierten Einträge mit `chunk_by` in Monatsteile und verteilt je Teil. Die Antwort hat statt `undistributedTenths` jetzt `undistributed: [{ month: "YYYY-MM", tenths }]`, nur Monatsteile mit Rest > 0. `src/WeekView.vue` zeigt je Eintrag eine Zeile in der Kachel `week-total`. Liegt die angezeigte Woche in zwei Monaten, steht der Monatsname davor („September: 2,0 h nicht verteilbar“), sonst wie in S3 ohne. Die Vue-Tests zum Rest legen das heutige Datum mit `vi.useFakeTimers({ toFake: ["Date"] })` fest, weil die Ansicht in der Woche von heute startet. So hängen sie nicht mehr davon ab, ob die echte Woche einen Monatswechsel hat. Tests grün: `cargo test` 242 bestanden, `npm test` 167 bestanden, `npm run build` und `cargo build` ohne Fehler. Demo vom Nutzer in der echten App ausgeführt (2026-12-13). Nach dem Code-Review: Test für einen Monatsteil nur mit Wochenendtag ergänzt, Hilfsfunktion `month_of` in `year_month` umbenannt (Namensgleichheit mit `month::month_of`), Funktion im README unter „Funktionen“ beschrieben. Bekannte Grenzen laut Review: Ohne geladene Feiertage zählt ein Feiertag wie ein Werktag (die Wochenansicht warnt dann). Ein Fehler beim Laden von `week_booking` verhindert wie bei `week_summary` das Laden der Woche.

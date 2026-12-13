//! Die Werte zum Buchen im anderen Programm: je Tag in Zehntelstunden. Zeit über 10 h an einem Tag wird auf die Tage
//! der Woche mit den wenigsten Stunden verschoben, nie über einen Monatswechsel: Der Vormonat ist im anderen Programm
//! womöglich schon gespeichert.

use chrono::{Datelike, NaiveDate};
use serde::Serialize;

use crate::store::{Holiday, Kind, Store, StoreError};
use crate::week::week_of;

/// Höchstens so viele Minuten werden an einem Tag gebucht: 10 h netto.
const LIMIT: u32 = 600;

/// Der zu buchende Wert eines Tages in Zehntelstunden (55 = 5,5 h). `shift_tenths`: gebuchter minus gerundeter
/// echter Wert, 0 bei einem Tag, der wie gearbeitet gebucht wird.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookingDay {
    pub date: String,
    pub tenths: u32,
    pub shift_tenths: i32,
}

/// Zeit über 10 h, für die im Monatsteil `month` (`YYYY-MM`) der Woche kein Tag Platz hat, in Zehntelstunden. Der
/// Nutzer überträgt sie selbst in die nächste Woche.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Undistributed {
    pub month: String,
    pub tenths: u32,
}

/// Die zu buchenden Werte einer Woche. Krank, Urlaub, Tage ohne Eintrag und Einträge mit 0 Minuten (Pause so lang wie
/// die Arbeitszeit) fehlen, sie werden nicht gebucht und nehmen keine Zeit auf. `undistributed`: je Monatsteil mit
/// nicht verteilbarer Zeit ein Eintrag, nach Monat sortiert; leer, wenn alles verteilt ist.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekBooking {
    pub days: Vec<BookingDay>,
    pub undistributed: Vec<Undistributed>,
}

/// Minuten als Zehntelstunden, kaufmännisch gerundet: 330 → 55, 332 → 55, 333 → 56.
fn tenths(minutes: u32) -> u32 {
    (minutes + 3) / 6
}

/// Montag bis Freitag und kein Feiertag: Nur solche Tage geben Zeit über 10 h ab oder nehmen Zeit auf.
fn is_workday(date: &str, holidays: &[Holiday]) -> bool {
    let weekday = NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok_and(|day| day.weekday().number_from_monday() <= 5);
    weekday && !holidays.iter().any(|holiday| holiday.date == date)
}

/// Die gebuchten Minuten je Tag, in der Reihenfolge von `minutes` (nach Datum), und die Minuten, die keinen Platz
/// finden. Tage mit `movable` geben ihre Zeit über 10 h ab; sie geht an die Tage mit `movable` und den wenigsten
/// Minuten, die gemeinsam steigen, höchstens bis 10 h (Wasserstand). Bleiben bei Gleichstand einzelne Minuten übrig,
/// bekommen sie die frühesten dieser Tage.
fn distribute(minutes: &[u32], movable: &[bool]) -> (Vec<u32>, u32) {
    let mut booked = minutes.to_vec();
    let mut excess = 0;
    for (day, booked) in booked.iter_mut().enumerate() {
        if movable[day] && *booked > LIMIT {
            excess += *booked - LIMIT;
            *booked = LIMIT;
        }
    }
    let targets: Vec<usize> = (0..booked.len()).filter(|&day| movable[day] && booked[day] < LIMIT).collect();
    while excess > 0 {
        let Some(level) = targets.iter().map(|&day| booked[day]).filter(|&b| b < LIMIT).min() else { break };
        let lowest: Vec<usize> = targets.iter().copied().filter(|&day| booked[day] == level).collect();
        let next = targets.iter().map(|&day| booked[day]).filter(|&b| b > level).min().unwrap_or(LIMIT).min(LIMIT);
        let count = lowest.len() as u32;
        let step = (next - level).min(excess / count);
        if step == 0 {
            // Weniger übrige Minuten als Tage auf dieser Höhe: Jede geht an einen Tag, alles ist verteilt.
            for &day in lowest.iter().take(excess as usize) {
                booked[day] += 1;
            }
            excess = 0;
            break;
        }
        for &day in &lowest {
            booked[day] += step;
        }
        excess -= step * count;
    }
    (booked, excess)
}

/// Jahr und Monat eines geprüften Datums `YYYY-MM-DD` als `YYYY-MM`.
fn year_month(date: &str) -> &str {
    &date[..7]
}

/// Die zu buchenden Werte der Woche, in der `date` liegt: jeder Tag mit Arbeitszeit, Zeit über 10 h innerhalb seines
/// Monatsteils verteilt.
pub fn week_booking(store: &Store, date: &str) -> Result<WeekBooking, StoreError> {
    let (from, to) = week_of(date)?;
    let holidays = store.holidays_between(&from, &to)?;
    let entries: Vec<_> = store
        .between(&from, &to)?
        .into_iter()
        .filter(|entry| entry.kind == Kind::Work && entry.minutes > 0)
        .collect();
    let (mut days, mut undistributed) = (Vec::new(), Vec::new());
    // Die Einträge sind nach Datum sortiert, jeder Monatsteil ist also ein zusammenhängender Abschnitt.
    for part in entries.chunk_by(|a, b| year_month(&a.date) == year_month(&b.date)) {
        let minutes: Vec<u32> = part.iter().map(|entry| entry.minutes).collect();
        let movable: Vec<bool> = part.iter().map(|entry| is_workday(&entry.date, &holidays)).collect();
        let (booked, rest) = distribute(&minutes, &movable);
        days.extend(part.iter().zip(booked).map(|(entry, booked)| BookingDay {
            date: entry.date.clone(),
            tenths: tenths(booked),
            shift_tenths: tenths(booked) as i32 - tenths(entry.minutes) as i32,
        }));
        if tenths(rest) > 0 {
            undistributed.push(Undistributed { month: year_month(&part[0].date).to_string(), tenths: tenths(rest) });
        }
    }
    Ok(WeekBooking { days, undistributed })
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::store::Absence;

    fn open_temp() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("overtime.db")).unwrap();
        (dir, store)
    }

    fn holiday(date: &str) -> Holiday {
        Holiday { date: date.into(), name: "Feiertag".into() }
    }

    /// Gebuchte Zehntel und Markierung je gebuchtem Tag der Woche von `date`.
    fn booked(store: &Store, date: &str) -> Vec<(String, u32, i32)> {
        week_booking(store, date).unwrap().days.into_iter().map(|day| (day.date, day.tenths, day.shift_tenths)).collect()
    }

    /// `(Datum, Zehntel, Markierung)` zum Vergleich mit `booked`.
    fn day(date: &str, tenths: u32, shift_tenths: i32) -> (String, u32, i32) {
        (date.to_string(), tenths, shift_tenths)
    }

    /// Trägt am Tag `date` ab 06:00 `minutes` Arbeitszeit ohne Pause ein.
    fn work(store: &Store, date: &str, minutes: u32) {
        let end = 360 + minutes;
        store.save(date, "06:00", &format!("{:02}:{:02}", end / 60, end % 60), 0.0).unwrap();
    }

    // --- Rundung ---

    #[test]
    fn tenths_round_half_up() {
        assert_eq!(tenths(0), 0);
        assert_eq!(tenths(330), 55, "5:30 h");
        assert_eq!(tenths(332), 55, "5:32 h = 5,533 h");
        assert_eq!(tenths(333), 56, "5:33 h = 5,55 h rundet auf");
        assert_eq!(tenths(326), 54, "5:26 h = 5,433 h");
        assert_eq!(tenths(327), 55, "5:27 h = 5,45 h rundet auf");
        assert_eq!(tenths(600), 100);
    }

    // --- Verteilung ---

    #[test]
    fn days_up_to_ten_hours_are_booked_as_worked() {
        assert_eq!(distribute(&[600, 300, 480], &[true; 3]), (vec![600, 300, 480], 0));
    }

    #[test]
    fn time_over_ten_hours_goes_to_the_lowest_day() {
        assert_eq!(distribute(&[660, 480, 300, 420], &[true; 4]), (vec![600, 480, 360, 420], 0));
    }

    #[test]
    fn the_lowest_days_rise_together_like_a_water_level() {
        assert_eq!(distribute(&[720, 360, 420], &[true; 3]), (vec![600, 450, 450], 0));
    }

    #[test]
    fn several_days_over_ten_hours_add_up() {
        assert_eq!(distribute(&[660, 660, 300], &[true; 3]), (vec![600, 600, 420], 0));
    }

    #[test]
    fn leftover_minutes_of_a_tie_go_to_the_earliest_days() {
        assert_eq!(distribute(&[300, 605, 300, 300], &[true; 4]), (vec![302, 600, 302, 301], 0));
    }

    #[test]
    fn a_target_day_is_never_filled_over_ten_hours_and_the_rest_is_undistributed() {
        assert_eq!(distribute(&[900, 540], &[true; 2]), (vec![600, 600], 240));
    }

    #[test]
    fn time_without_any_target_is_undistributed_and_the_distribution_ends() {
        assert_eq!(distribute(&[720], &[true]), (vec![600], 120), "kein anderer Tag");
        assert_eq!(distribute(&[720, 600, 300], &[true, true, false]), (vec![600, 600, 300], 120), "alle Ziele voll oder fest");
        assert_eq!(distribute(&[], &[]), (Vec::<u32>::new(), 0), "leere Woche");
    }

    #[test]
    fn days_that_are_not_movable_neither_give_nor_take() {
        assert_eq!(distribute(&[720, 300], &[false, true]), (vec![720, 300], 0));
        assert_eq!(distribute(&[720, 300], &[true, false]), (vec![600, 300], 120));
    }

    // --- Woche ---

    #[test]
    fn a_worked_day_is_booked_with_its_rounded_minutes() {
        let (_dir, store) = open_temp();
        store.save("2026-11-16", "08:00", "13:33", 0.0).unwrap();
        store.save("2026-11-18", "08:00", "16:30", 30.0).unwrap();
        assert_eq!(booked(&store, "2026-11-18"), vec![day("2026-11-16", 56, 0), day("2026-11-18", 80, 0)]);
    }

    #[test]
    fn the_week_is_booked_with_moved_time_and_shifts() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 720);
        work(&store, "2026-11-17", 360);
        work(&store, "2026-11-18", 420);
        assert_eq!(
            booked(&store, "2026-11-16"),
            vec![day("2026-11-16", 100, -20), day("2026-11-17", 75, 15), day("2026-11-18", 75, 5)]
        );
    }

    /// Nicht verteilbare Zehntel der Woche von `date`, zusammengezählt über die Monatsteile.
    fn undistributed(store: &Store, date: &str) -> u32 {
        week_booking(store, date).unwrap().undistributed.iter().map(|part| part.tenths).sum()
    }

    /// Nicht verteilbare Zehntel der Woche von `date` je Monatsteil.
    fn undistributed_by_month(store: &Store, date: &str) -> Vec<(String, u32)> {
        week_booking(store, date).unwrap().undistributed.into_iter().map(|part| (part.month, part.tenths)).collect()
    }

    #[test]
    fn a_week_without_room_reports_the_undistributed_time() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 720);
        assert_eq!(undistributed(&store, "2026-11-16"), 20);
        work(&store, "2026-11-17", 540);
        assert_eq!(undistributed(&store, "2026-11-16"), 10, "Di nimmt 1:00 h auf");
        work(&store, "2026-11-17", 480);
        assert_eq!(undistributed(&store, "2026-11-16"), 0, "Di nimmt alles auf");
    }

    #[test]
    fn a_week_with_all_targets_at_ten_hours_reports_the_undistributed_time() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 690);
        work(&store, "2026-11-17", 600);
        work(&store, "2026-11-18", 600);
        assert_eq!(undistributed(&store, "2026-11-16"), 15);
    }

    #[test]
    fn the_undistributed_time_is_rounded_to_tenths() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 602);
        assert_eq!(undistributed(&store, "2026-11-16"), 0, "2 Minuten runden auf 0,0 h ab");
        work(&store, "2026-11-16", 603);
        assert_eq!(undistributed(&store, "2026-11-16"), 1, "3 Minuten runden auf 0,1 h auf");
        work(&store, "2026-11-16", 633);
        assert_eq!(undistributed(&store, "2026-11-16"), 6, "33 Minuten = 0,55 h");
    }

    #[test]
    fn a_week_whose_time_fits_has_nothing_undistributed() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 720);
        work(&store, "2026-11-17", 360);
        assert_eq!(undistributed(&store, "2026-11-16"), 0);
    }

    #[test]
    fn a_week_within_one_month_reports_its_month() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 720);
        assert_eq!(undistributed_by_month(&store, "2026-11-16"), vec![("2026-11".to_string(), 20)]);
    }

    // --- Monatswechsel ---

    #[test]
    fn time_is_only_moved_within_its_month() {
        let (_dir, store) = open_temp();
        work(&store, "2026-09-28", 360);
        work(&store, "2026-09-30", 720);
        work(&store, "2026-10-01", 300);
        assert_eq!(
            booked(&store, "2026-09-28"),
            vec![day("2026-09-28", 80, 20), day("2026-09-30", 100, -20), day("2026-10-01", 50, 0)]
        );
        assert!(undistributed_by_month(&store, "2026-09-28").is_empty());
    }

    #[test]
    fn time_without_room_in_its_month_is_not_moved_into_the_other_month() {
        let (_dir, store) = open_temp();
        work(&store, "2026-09-30", 720);
        work(&store, "2026-10-01", 300);
        assert_eq!(booked(&store, "2026-09-28"), vec![day("2026-09-30", 100, -20), day("2026-10-01", 50, 0)]);
        assert_eq!(undistributed_by_month(&store, "2026-09-28"), vec![("2026-09".to_string(), 20)]);
    }

    #[test]
    fn each_month_part_reports_its_own_undistributed_time() {
        let (_dir, store) = open_temp();
        work(&store, "2026-09-30", 720);
        work(&store, "2026-10-01", 690);
        work(&store, "2026-10-02", 600);
        assert_eq!(
            undistributed_by_month(&store, "2026-09-28"),
            vec![("2026-09".to_string(), 20), ("2026-10".to_string(), 15)]
        );
    }

    #[test]
    fn a_month_part_without_undistributed_time_is_not_reported() {
        let (_dir, store) = open_temp();
        work(&store, "2026-09-29", 300);
        work(&store, "2026-09-30", 720);
        work(&store, "2026-10-01", 720);
        assert_eq!(undistributed_by_month(&store, "2026-09-28"), vec![("2026-10".to_string(), 20)]);
    }

    #[test]
    fn the_month_parts_also_split_at_the_year_boundary() {
        let (_dir, store) = open_temp();
        work(&store, "2026-12-29", 300);
        work(&store, "2026-12-31", 660);
        work(&store, "2027-01-01", 720);
        assert_eq!(
            booked(&store, "2027-01-01"),
            vec![day("2026-12-29", 60, 10), day("2026-12-31", 100, -10), day("2027-01-01", 100, -20)]
        );
        assert_eq!(undistributed_by_month(&store, "2027-01-01"), vec![("2027-01".to_string(), 20)]);
    }

    #[test]
    fn a_month_part_with_only_a_weekend_day_neither_gives_nor_takes() {
        let (_dir, store) = open_temp();
        // Mo 23.02.2026 bis So 01.03.2026: Der März-Teil besteht nur aus dem Sonntag.
        work(&store, "2026-02-23", 300);
        work(&store, "2026-02-24", 720);
        work(&store, "2026-03-01", 720);
        assert_eq!(
            booked(&store, "2026-02-23"),
            vec![day("2026-02-23", 70, 20), day("2026-02-24", 100, -20), day("2026-03-01", 120, 0)]
        );
        assert!(undistributed_by_month(&store, "2026-02-23").is_empty());
    }

    #[test]
    fn a_shift_hidden_by_rounding_is_not_marked() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 601);
        work(&store, "2026-11-17", 300);
        assert_eq!(booked(&store, "2026-11-16"), vec![day("2026-11-16", 100, 0), day("2026-11-17", 50, 0)]);
    }

    #[test]
    fn sick_vacation_and_days_without_entry_are_not_booked_and_take_nothing() {
        let (_dir, store) = open_temp();
        store.save_absence("2026-11-16", Absence::Sick).unwrap();
        store.save_absence("2026-11-17", Absence::Vacation).unwrap();
        work(&store, "2026-11-19", 660);
        assert_eq!(booked(&store, "2026-11-16"), vec![day("2026-11-19", 100, -10)]);
    }

    #[test]
    fn a_work_entry_with_zero_minutes_is_not_booked_and_takes_nothing() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-16", 660);
        store.save("2026-11-17", "08:00", "09:00", 60.0).unwrap();
        work(&store, "2026-11-18", 480);
        assert_eq!(booked(&store, "2026-11-16"), vec![day("2026-11-16", 100, -10), day("2026-11-18", 90, 10)]);
    }

    #[test]
    fn work_on_a_weekend_or_holiday_is_booked_with_its_own_value() {
        let (_dir, mut store) = open_temp();
        store.save_holidays("2026-12-21", "2026-12-27", &[holiday("2026-12-25")]).unwrap();
        store.save("2026-12-25", "08:00", "12:00", 0.0).unwrap();
        store.save("2026-12-26", "08:00", "10:30", 0.0).unwrap();
        assert_eq!(booked(&store, "2026-12-21"), vec![day("2026-12-25", 40, 0), day("2026-12-26", 25, 0)]);
    }

    #[test]
    fn a_weekend_or_holiday_neither_gives_nor_takes_time() {
        let (_dir, mut store) = open_temp();
        store.save_holidays("2026-12-21", "2026-12-27", &[holiday("2026-12-25")]).unwrap();
        work(&store, "2026-12-21", 660);
        work(&store, "2026-12-22", 300);
        work(&store, "2026-12-25", 720);
        work(&store, "2026-12-26", 120);
        assert_eq!(
            booked(&store, "2026-12-21"),
            vec![day("2026-12-21", 100, -10), day("2026-12-22", 60, 10), day("2026-12-25", 120, 0), day("2026-12-26", 20, 0)]
        );
    }

    #[test]
    fn only_days_of_the_requested_week_are_booked() {
        let (_dir, store) = open_temp();
        work(&store, "2026-11-15", 480);
        work(&store, "2026-11-16", 480);
        work(&store, "2026-11-23", 720);
        assert_eq!(booked(&store, "2026-11-22"), vec![day("2026-11-16", 80, 0)]);
    }

    #[test]
    fn a_malformed_date_is_rejected() {
        let (_dir, store) = open_temp();
        assert!(matches!(week_booking(&store, "morgen"), Err(StoreError::InvalidDate)));
    }
}

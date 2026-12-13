//! Die Werte zum Buchen im anderen Programm: je Tag in Zehntelstunden.

use serde::Serialize;

use crate::store::{Kind, Store, StoreError};
use crate::week::week_of;

/// Der zu buchende Wert eines Tages in Zehntelstunden (55 = 5,5 h).
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookingDay {
    pub date: String,
    pub tenths: u32,
}

/// Die zu buchenden Werte einer Woche. Krank, Urlaub und Tage ohne Eintrag fehlen, sie werden nicht gebucht.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekBooking {
    pub days: Vec<BookingDay>,
}

/// Minuten als Zehntelstunden, kaufmännisch gerundet: 330 → 55, 332 → 55, 333 → 56.
fn tenths(minutes: u32) -> u32 {
    (minutes + 3) / 6
}

/// Die zu buchenden Werte der Woche, in der `date` liegt: jeder Tag mit Arbeitszeit mit seinen gerundeten Minuten.
pub fn week_booking(store: &Store, date: &str) -> Result<WeekBooking, StoreError> {
    let (from, to) = week_of(date)?;
    let days = store
        .between(&from, &to)?
        .into_iter()
        .filter(|entry| entry.kind == Kind::Work)
        .map(|entry| BookingDay { tenths: tenths(entry.minutes), date: entry.date })
        .collect();
    Ok(WeekBooking { days })
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::store::{Absence, Holiday};

    fn open_temp() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("overtime.db")).unwrap();
        (dir, store)
    }

    fn booked(store: &Store, date: &str) -> Vec<(String, u32)> {
        week_booking(store, date).unwrap().days.into_iter().map(|day| (day.date, day.tenths)).collect()
    }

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

    #[test]
    fn a_worked_day_is_booked_with_its_rounded_minutes() {
        let (_dir, store) = open_temp();
        store.save("2026-11-16", "08:00", "13:33", 0.0).unwrap();
        store.save("2026-11-18", "08:00", "16:30", 30.0).unwrap();
        assert_eq!(booked(&store, "2026-11-18"), vec![("2026-11-16".to_string(), 56), ("2026-11-18".to_string(), 80)]);
    }

    #[test]
    fn sick_vacation_and_days_without_entry_are_not_booked() {
        let (_dir, store) = open_temp();
        store.save_absence("2026-11-16", Absence::Sick).unwrap();
        store.save_absence("2026-11-17", Absence::Vacation).unwrap();
        store.save("2026-11-19", "08:00", "16:00", 0.0).unwrap();
        assert_eq!(booked(&store, "2026-11-16"), vec![("2026-11-19".to_string(), 80)]);
    }

    #[test]
    fn work_on_a_weekend_or_holiday_is_booked_with_its_own_value() {
        let (_dir, mut store) = open_temp();
        store.save_holidays("2026-12-21", "2026-12-27", &[Holiday { date: "2026-12-25".into(), name: "Feiertag".into() }]).unwrap();
        store.save("2026-12-25", "08:00", "12:00", 0.0).unwrap();
        store.save("2026-12-26", "08:00", "10:30", 0.0).unwrap();
        assert_eq!(booked(&store, "2026-12-21"), vec![("2026-12-25".to_string(), 40), ("2026-12-26".to_string(), 25)]);
    }

    #[test]
    fn only_days_of_the_requested_week_are_booked() {
        let (_dir, store) = open_temp();
        store.save("2026-11-15", "08:00", "16:00", 0.0).unwrap();
        store.save("2026-11-16", "08:00", "16:00", 0.0).unwrap();
        store.save("2026-11-23", "08:00", "16:00", 0.0).unwrap();
        assert_eq!(booked(&store, "2026-11-22"), vec![("2026-11-16".to_string(), 80)]);
    }

    #[test]
    fn a_malformed_date_is_rejected() {
        let (_dir, store) = open_temp();
        assert!(matches!(week_booking(&store, "morgen"), Err(StoreError::InvalidDate)));
    }
}

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import WeekView from "./WeekView.vue";
import { currentWeek, shiftWeek } from "./week";

const calls: unknown[][] = [];
const lastCall = (command: string) => {
  const matching = calls.filter((call) => call[0] === command);
  return matching[matching.length - 1];
};
/** Antwort von `load_holidays`: gespeicherte Feiertage der Woche und ob für sie nie geladen wurde. */
const holidayAnswer = (holidays: Array<{ date: string; name: string }> = [], missing = false) => ({ holidays, missing });
/** Antwort von `week_summary`: Ist, Soll und der daraus berechnete Saldo in Minuten. */
const summaryAnswer = (actual = 0, target = 2400, incomplete = false) => ({
  actualMinutes: actual,
  targetMinutes: target,
  balanceMinutes: actual - target,
  targetIncomplete: incomplete,
});
/** Antwort von `week_booking`: zu buchende Zehntelstunden und Abweichung je Tag, nicht verteilbare Zehntel je Monatsteil. */
const bookingAnswer = (
  days: Array<{ date: string; tenths: number; shiftTenths: number }> = [],
  undistributed: Array<{ month: string; tenths: number }> = [],
) => ({ days, undistributed });
/** Standardantwort des Backends: keine Feiertage, nichts fehlt, leere Woche mit 40 h Soll, nichts zu buchen, sonst eine
 *  leere Liste. */
const answer = (command: unknown) =>
  Promise.resolve(
    command === "load_holidays"
      ? holidayAnswer()
      : command === "week_summary"
        ? summaryAnswer()
        : command === "week_booking"
          ? bookingAnswer()
          : [],
  );
let backend: (...args: unknown[]) => Promise<unknown> = async (command) => answer(command);
/** Antwortet nur auf `load_entries` mit `handler`; alle anderen Befehle (Feiertage) bekommen die Standardantwort. */
const onlyEntries = (handler: (from: string) => Promise<unknown>) => (command: unknown, args: unknown) =>
  command === "load_entries" ? handler((args as { from: string }).from) : answer(command);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => {
    calls.push(args);
    return backend(...args);
  },
}));

describe("WeekView", () => {
  beforeEach(() => {
    calls.length = 0;
    backend = async (command) => answer(command);
  });

  it("lädt die Einträge der aktuellen Woche und trägt sie in die Zeilen ein", async () => {
    const week = currentWeek();
    backend = onlyEntries(async () => [{ date: week[2], kind: "work", start: "08:00", end: "16:30", breakMinutes: 30, minutes: 480 }]);
    const wrapper = mount(WeekView);
    await flushPromises();
    expect(calls[0]).toEqual(["load_entries", { from: week[0], to: week[6] }]);
    const rows = wrapper.findAll(".week-row");
    expect(rows).toHaveLength(7);
    expect(rows[2].get('[data-test="hours"]').text()).toBe("8:00 h");
    expect(rows[0].find('[data-test="hours"]').exists()).toBe(false);
  });

  it("zeigt eine Meldung, wenn das Laden fehlschlägt", async () => {
    backend = async () => {
      throw "Datenbank nicht lesbar.";
    };
    const wrapper = mount(WeekView);
    await flushPromises();
    expect(wrapper.get('[data-test="load-error"]').text()).toBe("Datenbank nicht lesbar.");
    expect(wrapper.findAll(".week-row")).toHaveLength(0);
  });

  it("zeigt den Zeitraum der Woche", async () => {
    const week = currentWeek();
    const wrapper = mount(WeekView);
    await flushPromises();
    const label = wrapper.get('[data-test="week-label"]').text();
    expect(label).toContain(new Date(`${week[0]}T00:00:00`).toLocaleDateString("de-DE"));
    expect(label).toContain(new Date(`${week[6]}T00:00:00`).toLocaleDateString("de-DE"));
  });

  it("blättert zur vorherigen Woche und wieder zurück, jeweils mit den gespeicherten Tagen", async () => {
    const week = currentWeek();
    const previous = shiftWeek(week, -1);
    backend = onlyEntries(async (from) =>
      from === week[0] ? [{ date: week[1], kind: "work", start: "08:00", end: "16:30", breakMinutes: 30, minutes: 480 }] : [],
    );
    const wrapper = mount(WeekView);
    await flushPromises();
    expect(wrapper.findAll(".week-row")[1].find('[data-test="hours"]').exists()).toBe(true);

    await wrapper.get('[data-test="prev"]').trigger("click");
    await flushPromises();
    expect(lastCall("load_entries")).toEqual(["load_entries", { from: previous[0], to: previous[6] }]);
    expect(wrapper.findAll(".week-row")).toHaveLength(7);
    expect(wrapper.find('[data-test="hours"]').exists()).toBe(false);

    await wrapper.get('[data-test="next"]').trigger("click");
    await flushPromises();
    expect(lastCall("load_entries")).toEqual(["load_entries", { from: week[0], to: week[6] }]);
    expect(wrapper.findAll(".week-row")[1].get('[data-test="hours"]').text()).toBe("8:00 h");
  });

  it("übernimmt beim schnellen Blättern nur die Antwort der zuletzt gewählten Woche", async () => {
    const week = currentWeek();
    const pending: Array<(rows: unknown[]) => void> = [];
    backend = onlyEntries((from) => {
      if (from === week[0] && pending.length === 0) return Promise.resolve([]);
      return new Promise((resolve) => pending.push(resolve as (rows: unknown[]) => void));
    });
    const wrapper = mount(WeekView);
    await flushPromises();
    await wrapper.get('[data-test="prev"]').trigger("click");
    await wrapper.get('[data-test="prev"]').trigger("click");
    const twoBack = shiftWeek(week, -2);
    pending[1]([{ date: twoBack[3], kind: "work", start: "09:00", end: "17:00", breakMinutes: 0, minutes: 480 }]);
    await flushPromises();
    pending[0]([]);
    await flushPromises();
    expect(wrapper.findAll(".week-row")[3].get('[data-test="hours"]').text()).toBe("8:00 h");
  });

  it("zeigt nach einem Ladefehler beim Blättern keine Zeilen", async () => {
    const week = currentWeek();
    backend = onlyEntries(async (from) => {
      if (from !== week[0]) throw "Datenbank nicht lesbar.";
      return [];
    });
    const wrapper = mount(WeekView);
    await flushPromises();
    await wrapper.get('[data-test="prev"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-test="load-error"]').text()).toBe("Datenbank nicht lesbar.");
    expect(wrapper.findAll(".week-row")).toHaveLength(0);
  });

  it("springt mit „Heute“ aus einer anderen Woche zurück in die aktuelle Woche", async () => {
    const week = currentWeek();
    backend = onlyEntries(async (from) =>
      from === week[0] ? [{ date: week[1], kind: "work", start: "08:00", end: "16:30", breakMinutes: 30, minutes: 480 }] : [],
    );
    const wrapper = mount(WeekView);
    await flushPromises();
    await wrapper.get('[data-test="prev"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-test="prev"]').trigger("click");
    await flushPromises();

    await wrapper.get('[data-test="today"]').trigger("click");
    await flushPromises();
    expect(lastCall("load_entries")).toEqual(["load_entries", { from: week[0], to: week[6] }]);
    expect(wrapper.get('[data-test="week-label"]').text()).toContain(
      new Date(`${week[0]}T00:00:00`).toLocaleDateString("de-DE"),
    );
    expect(wrapper.findAll(".week-row")[1].get('[data-test="hours"]').text()).toBe("8:00 h");
  });

  it("lädt die Woche nicht erneut, wenn „Heute“ in der aktuellen Woche geklickt wird", async () => {
    const wrapper = mount(WeekView);
    await flushPromises();
    const before = calls.length;
    await wrapper.get('[data-test="today"]').trigger("click");
    await flushPromises();
    expect(calls).toHaveLength(before);
  });

  it("schreibt eine laufende Speicherung beim Blättern in die ursprüngliche Woche", async () => {
    const week = currentWeek();
    let finishSave: (minutes: number) => void = () => {};
    backend = (command) =>
      command === "save_entry"
        ? new Promise((resolve) => {
            finishSave = resolve as (minutes: number) => void;
          })
        : answer(command);
    const wrapper = mount(WeekView);
    await flushPromises();
    const row = wrapper.findAll(".week-row")[1];
    await row.get('[data-test="start"]').setValue("08:00");
    await row.get('[data-test="end"]').setValue("16:00");
    await wrapper.get('[data-test="prev"]').trigger("click");
    finishSave(480);
    await flushPromises();
    const saves = calls.filter((call) => call[0] === "save_entry");
    expect(saves.length).toBeGreaterThan(0);
    expect(saves.every((call) => (call[1] as { date: string }).date === week[1])).toBe(true);
    expect(wrapper.find('[data-test="hours"]').exists()).toBe(false);
  });

  it("meldet ein fehlgeschlagenes Speichern, auch wenn die Zeile schon weggeblättert wurde", async () => {
    const week = currentWeek();
    let failSave: (reason: string) => void = () => {};
    backend = (command) =>
      command === "save_entry"
        ? new Promise((_resolve, reject) => {
            failSave = reject;
          })
        : answer(command);
    const wrapper = mount(WeekView);
    await flushPromises();
    const row = wrapper.findAll(".week-row")[1];
    await row.get('[data-test="start"]').setValue("08:00");
    await row.get('[data-test="end"]').setValue("07:00");
    await wrapper.get('[data-test="prev"]').trigger("click");
    failSave("Das Ende muss nach dem Start liegen.");
    await flushPromises();
    const message = wrapper.get('[data-test="save-error"]').text();
    expect(message).toContain(new Date(`${week[1]}T00:00:00`).toLocaleDateString("de-DE"));
    expect(message).toContain("Das Ende muss nach dem Start liegen.");
  });

  it("blendet die Speichermeldung aus, sobald die nächste Woche geladen wird", async () => {
    let failSave: (reason: string) => void = () => {};
    backend = (command) =>
      command === "save_entry"
        ? new Promise((_resolve, reject) => {
            failSave = reject;
          })
        : answer(command);
    const wrapper = mount(WeekView);
    await flushPromises();
    const row = wrapper.findAll(".week-row")[1];
    await row.get('[data-test="start"]').setValue("08:00");
    await row.get('[data-test="end"]').setValue("07:00");
    await wrapper.get('[data-test="prev"]').trigger("click");
    failSave("Fehler");
    await flushPromises();
    expect(wrapper.find('[data-test="save-error"]').exists()).toBe(true);
    await wrapper.get('[data-test="next"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-test="save-error"]').exists()).toBe(false);
  });

  describe("Buchen", () => {
    /** Buchen-Wert einer Zeile mit Markierung, z. B. „10,0 (−2,0)“, ohne Markierung nur der Wert. */
    const booked = (row: ReturnType<ReturnType<typeof mount>["get"]>) => {
      const shift = row.find('[data-test="booking-shift"]');
      return [row.get('[data-test="booking"]').text(), ...(shift.exists() ? [shift.text()] : [])].join(" ");
    };

    it("zeigt für jeden gebuchten Tag den Zehntelwert aus dem Backend und lässt die übrigen Tage leer", async () => {
      const week = currentWeek();
      backend = (command) =>
        command === "week_booking"
          ? Promise.resolve(
              bookingAnswer([
                { date: week[0], tenths: 56, shiftTenths: 0 },
                { date: week[2], tenths: 100, shiftTenths: 0 },
              ]),
            )
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(calls).toContainEqual(["week_booking", { date: week[0] }]);
      const rows = wrapper.findAll(".week-row");
      expect(rows[0].get('[data-test="booking"]').text()).toBe("5,6");
      expect(rows[2].get('[data-test="booking"]').text()).toBe("10,0");
      expect(rows[1].find('[data-test="booking"]').exists()).toBe(false);
    });

    it("zeigt die Markierung der Tage, deren gebuchter Wert vom gearbeiteten abweicht", async () => {
      const week = currentWeek();
      backend = (command) =>
        command === "week_booking"
          ? Promise.resolve(
              bookingAnswer([
                { date: week[0], tenths: 100, shiftTenths: -20 },
                { date: week[1], tenths: 75, shiftTenths: 15 },
                { date: week[3], tenths: 80, shiftTenths: 0 },
              ]),
            )
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      const rows = wrapper.findAll(".week-row");
      expect(booked(rows[0])).toBe("10,0 (−2,0)");
      expect(booked(rows[1])).toBe("7,5 (+1,5)");
      expect(booked(rows[3])).toBe("8,0");
    });

    it("frischt die Markierung eines anderen Tages auf, wenn ein Tag über 10 h gespeichert wird", async () => {
      let over = false;
      const week = currentWeek();
      backend = (command) => {
        if (command === "save_entry") {
          over = true;
          return Promise.resolve(720);
        }
        if (command === "week_booking") {
          return Promise.resolve(
            bookingAnswer(
              over
                ? [
                    { date: week[0], tenths: 80, shiftTenths: 20 },
                    { date: week[2], tenths: 100, shiftTenths: -20 },
                  ]
                : [{ date: week[0], tenths: 60, shiftTenths: 0 }],
            ),
          );
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      const rows = wrapper.findAll(".week-row");
      expect(booked(rows[0])).toBe("6,0");
      await rows[2].get('[data-test="start"]').setValue("06:00");
      await rows[2].get('[data-test="end"]').setValue("18:00");
      await flushPromises();
      expect(booked(rows[0])).toBe("8,0 (+2,0)");
      expect(booked(rows[2])).toBe("10,0 (−2,0)");
    });

    it("liest die zu buchenden Werte nach dem Speichern einer Zeile neu", async () => {
      let tenths: number | undefined;
      const week = currentWeek();
      backend = (command) => {
        if (command === "save_entry") {
          tenths = 55;
          return Promise.resolve(330);
        }
        if (command === "week_booking") {
          return Promise.resolve(bookingAnswer(tenths === undefined ? [] : [{ date: week[1], tenths, shiftTenths: 0 }]));
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      const row = wrapper.findAll(".week-row")[1];
      expect(row.find('[data-test="booking"]').exists()).toBe(false);
      await row.get('[data-test="start"]').setValue("08:00");
      await row.get('[data-test="end"]').setValue("13:30");
      await flushPromises();
      expect(row.get('[data-test="booking"]').text()).toBe("5,5");
    });

    it("lädt beim Blättern die zu buchenden Werte der neuen Woche", async () => {
      const previous = shiftWeek(currentWeek(), -1);
      backend = (command, args) =>
        command === "week_booking" && (args as { date: string }).date === previous[0]
          ? Promise.resolve(bookingAnswer([{ date: previous[4], tenths: 80, shiftTenths: 0 }]))
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.find('[data-test="booking"]').exists()).toBe(false);
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      expect(wrapper.findAll(".week-row")[4].get('[data-test="booking"]').text()).toBe("8,0");
    });

    describe("nicht verteilbar", () => {
      /** Die Ansicht startet in der Woche von heute; „heute“ wird festgelegt, damit der Monatswechsel nicht vom Testtag abhängt. */
      const today = (year: number, month: number, day: number) => vi.setSystemTime(new Date(year, month - 1, day));

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        today(2026, 11, 18);
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      it("weist bei der Wochensumme auf die nicht verteilbare Zeit hin", async () => {
        backend = (command) =>
          command === "week_booking"
            ? Promise.resolve(
                bookingAnswer([{ date: "2026-11-16", tenths: 100, shiftTenths: -20 }], [{ month: "2026-11", tenths: 20 }]),
              )
            : command === "week_summary"
              ? Promise.resolve(summaryAnswer(720))
              : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.get('[data-test="undistributed"]').text()).toBe("2,0 h nicht verteilbar");
        expect(wrapper.get('[data-test="week-total"]').text()).toBe("Wochensumme 12:00 h (12,00 h) 2,0 h nicht verteilbar");
      });

      it("zeigt keinen Hinweis, wenn alle Zeit verteilt ist", async () => {
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.find('[data-test="undistributed"]').exists()).toBe(false);
      });

      it("zieht den Hinweis nach, wenn eine Zeile gespeichert wird", async () => {
        let undistributed = [{ month: "2026-11", tenths: 20 }];
        backend = (command) => {
          if (command === "save_entry") {
            undistributed = [];
            return Promise.resolve(480);
          }
          if (command === "week_booking") return Promise.resolve(bookingAnswer([], undistributed));
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.get('[data-test="undistributed"]').text()).toBe("2,0 h nicht verteilbar");
        const row = wrapper.findAll(".week-row")[1];
        await row.get('[data-test="start"]').setValue("08:00");
        await row.get('[data-test="end"]').setValue("16:00");
        await flushPromises();
        expect(wrapper.find('[data-test="undistributed"]').exists()).toBe(false);
      });

      it("zeigt beim Blättern den Hinweis der neuen Woche", async () => {
        backend = (command, args) =>
          command === "week_booking"
            ? Promise.resolve(
                bookingAnswer([], (args as { date: string }).date === "2026-11-09" ? [{ month: "2026-11", tenths: 15 }] : []),
              )
            : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.find('[data-test="undistributed"]').exists()).toBe(false);
        await wrapper.get('[data-test="prev"]').trigger("click");
        await flushPromises();
        expect(wrapper.get('[data-test="undistributed"]').text()).toBe("1,5 h nicht verteilbar");
      });

      it("nennt in einer Woche über den Monatswechsel den Rest je Monat", async () => {
        today(2026, 9, 30);
        backend = (command) =>
          command === "week_booking"
            ? Promise.resolve(
                bookingAnswer(
                  [],
                  [
                    { month: "2026-09", tenths: 20 },
                    { month: "2026-10", tenths: 15 },
                  ],
                ),
              )
            : command === "week_summary"
              ? Promise.resolve(summaryAnswer(1410))
              : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.findAll('[data-test="undistributed"]').map((hint) => hint.text())).toEqual([
          "September: 2,0 h nicht verteilbar",
          "Oktober: 1,5 h nicht verteilbar",
        ]);
        expect(wrapper.get('[data-test="week-total"]').text()).toBe(
          "Wochensumme 23:30 h (23,50 h) September: 2,0 h nicht verteilbar Oktober: 1,5 h nicht verteilbar",
        );
      });

      it("zeigt in einer Woche über den Monatswechsel nur die Monate mit Rest", async () => {
        today(2026, 9, 30);
        backend = (command) =>
          command === "week_booking"
            ? Promise.resolve(bookingAnswer([], [{ month: "2026-10", tenths: 20 }]))
            : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.findAll('[data-test="undistributed"]').map((hint) => hint.text())).toEqual([
          "Oktober: 2,0 h nicht verteilbar",
        ]);
      });

      it("nennt über den Jahreswechsel den Monat des neuen Jahres", async () => {
        today(2026, 12, 30);
        backend = (command) =>
          command === "week_booking"
            ? Promise.resolve(bookingAnswer([], [{ month: "2027-01", tenths: 20 }]))
            : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.get('[data-test="undistributed"]').text()).toBe("Januar: 2,0 h nicht verteilbar");
      });
    });

    it("zeigt eine Meldung, wenn die zu buchenden Werte nicht gelesen werden können", async () => {
      backend = (command) => (command === "week_booking" ? Promise.reject("Datenbank nicht lesbar.") : answer(command));
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="load-error"]').text()).toBe("Datenbank nicht lesbar.");
    });
  });

  describe("Wochensumme, Soll und Saldo", () => {
    it("lädt die Zusammenfassung der angezeigten Woche und zeigt Ist, Soll und Saldo an", async () => {
      const week = currentWeek();
      backend = (command) =>
        command === "week_summary" ? Promise.resolve(summaryAnswer(1440, 1920)) : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(calls).toContainEqual(["week_summary", { date: week[0] }]);
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("24:00 h");
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("32:00 h");
      expect(wrapper.get('[data-test="week-balance"]').text()).toContain("−8:00 h");
    });

    it("zeigt Ist, Soll und Saldo zusätzlich als Dezimalstunden", async () => {
      backend = (command) =>
        command === "week_summary" ? Promise.resolve(summaryAnswer(2385, 2400)) : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toBe("Wochensumme 39:45 h (39,75 h)");
      expect(wrapper.get('[data-test="week-target"]').text()).toBe("Soll 40:00 h (40,00 h)");
      expect(wrapper.get('[data-test="week-balance"]').text()).toBe("Saldo −0:15 h (−0,25 h)");
    });

    it("zeigt Überstunden mit Plus, Minusstunden mit Minus und einen ausgeglichenen Saldo ohne Vorzeichen", async () => {
      for (const [actual, expected] of [[2700, "+5:00 h"], [2100, "−5:00 h"], [2400, "0:00 h"]] as const) {
        backend = (command) => (command === "week_summary" ? Promise.resolve(summaryAnswer(actual)) : answer(command));
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.get('[data-test="week-balance"]').text()).toContain(expected);
        wrapper.unmount();
      }
    });

    it("zeigt eine Woche ohne Einträge mit 0:00 h Ist", async () => {
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("0:00 h");
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("40:00 h");
    });

    it("lädt beim Blättern die Zusammenfassung der neuen Woche", async () => {
      const week = currentWeek();
      const previous = shiftWeek(week, -1);
      backend = (command, args) =>
        command === "week_summary"
          ? Promise.resolve(summaryAnswer((args as { date: string }).date === previous[0] ? 600 : 480))
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("8:00 h");
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      expect(lastCall("week_summary")).toEqual(["week_summary", { date: previous[0] }]);
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("10:00 h");
    });

    it("zieht Ist und Saldo nach, wenn eine Zeile gespeichert und wieder geleert wird", async () => {
      let actual = 0;
      backend = (command) => {
        if (command === "save_entry") {
          actual = 480;
          return Promise.resolve(480);
        }
        if (command === "delete_entry") {
          actual = 0;
          return Promise.resolve(undefined);
        }
        return command === "week_summary" ? Promise.resolve(summaryAnswer(actual)) : answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      const row = wrapper.findAll(".week-row")[1];
      await row.get('[data-test="start"]').setValue("08:00");
      await row.get('[data-test="end"]').setValue("16:00");
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("8:00 h");
      expect(wrapper.get('[data-test="week-balance"]').text()).toContain("−32:00 h");
      await row.get('[data-test="end"]').setValue("");
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("0:00 h");
    });

    it("übernimmt bei zwei schnell aufeinanderfolgenden Änderungen die zuletzt angeforderte Zusammenfassung", async () => {
      const pending: Array<(summary: unknown) => void> = [];
      let initialDone = false;
      backend = (command) => {
        if (command === "save_entry") return Promise.resolve(480);
        if (command === "week_summary") {
          if (!initialDone) {
            initialDone = true;
            return Promise.resolve(summaryAnswer());
          }
          return new Promise((resolve) => pending.push(resolve));
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      const row = wrapper.findAll(".week-row")[1];
      await row.get('[data-test="start"]').setValue("08:00");
      await row.get('[data-test="end"]').setValue("16:00");
      await flushPromises();
      await row.get('[data-test="end"]').setValue("17:00");
      await flushPromises();
      expect(pending.length).toBeGreaterThanOrEqual(2);
      pending[pending.length - 1](summaryAnswer(540));
      await flushPromises();
      pending[0](summaryAnswer(480));
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("9:00 h");
    });

    it("zeigt eine Meldung, wenn die Zusammenfassung nicht gelesen werden kann", async () => {
      backend = (command) => (command === "week_summary" ? Promise.reject("Datenbank nicht lesbar.") : answer(command));
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="load-error"]').text()).toBe("Datenbank nicht lesbar.");
      expect(wrapper.find('[data-test="week-total"]').exists()).toBe(false);
    });

    it("weist darauf hin, dass das Soll ohne Feiertagsabzug berechnet ist, solange Feiertage fehlen", async () => {
      backend = (command) =>
        command === "week_summary" ? Promise.resolve(summaryAnswer(0, 2400, true)) : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="target-incomplete"]').text()).toContain("Feiertage");
    });

    it("zeigt den Hinweis zum Soll nicht, wenn die Feiertage der Woche geladen sind", async () => {
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.find('[data-test="target-incomplete"]').exists()).toBe(false);
    });

    it("liest das Soll nach dem Nachladen der Feiertage per Knopf neu", async () => {
      let fetched = false;
      backend = (command) => {
        if (command === "fetch_week_holidays") {
          fetched = true;
          return Promise.resolve(undefined);
        }
        if (command === "load_holidays") return Promise.resolve(holidayAnswer([], !fetched));
        if (command === "week_summary") {
          return Promise.resolve(fetched ? summaryAnswer(0, 1920, false) : summaryAnswer(0, 2400, true));
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("40:00 h");
      await wrapper.get('[data-test="load-holidays"]').trigger("click");
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("32:00 h");
      expect(wrapper.find('[data-test="target-incomplete"]').exists()).toBe(false);
    });

    it("frischt nach dem Nachladen der Feiertage die angerechneten Stunden eines Urlaubstags auf", async () => {
      const week = currentWeek();
      let fetched = false;
      backend = (command) => {
        if (command === "fetch_week_holidays") {
          fetched = true;
          return Promise.resolve(undefined);
        }
        if (command === "load_holidays") {
          return Promise.resolve(fetched ? holidayAnswer([{ date: week[0], name: "Ostermontag" }]) : holidayAnswer([], true));
        }
        if (command === "load_entries") {
          return Promise.resolve([
            { date: week[0], kind: "vacation", start: null, end: null, breakMinutes: null, minutes: fetched ? 0 : 480 },
          ]);
        }
        if (command === "week_summary") {
          return Promise.resolve(fetched ? summaryAnswer(0, 1920, false) : summaryAnswer(480, 2400, true));
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      const monday = () => wrapper.findAll(".week-row")[0];
      expect(monday().get('[data-test="hours"]').text()).toBe("8:00 h");

      await wrapper.get('[data-test="load-holidays"]').trigger("click");
      await flushPromises();
      expect(monday().get('[data-test="holiday"]').text()).toBe("Ostermontag");
      expect(monday().get('[data-test="hours"]').text()).toBe("0:00 h");
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("0:00 h");
    });

    it("zieht Ist und Saldo nach, wenn ein Tag als Urlaub markiert wird", async () => {
      let marked = false;
      backend = (command) => {
        if (command === "mark_absence") {
          marked = true;
          return Promise.resolve(480);
        }
        if (command === "week_summary") return Promise.resolve(summaryAnswer(marked ? 480 : 0));
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      await wrapper.findAll('[data-test="kind"]')[0].setValue("vacation");
      await flushPromises();
      expect(wrapper.get('[data-test="week-total"]').text()).toContain("8:00 h");
      expect(wrapper.get('[data-test="week-balance"]').text()).toContain("−32:00 h");
    });

    it("liest Soll und Einträge der angezeigten Woche neu, wenn Einstellungen gespeichert wurden", async () => {
      const week = currentWeek();
      let changed = false;
      backend = (command) => {
        if (command === "week_summary") return Promise.resolve(changed ? summaryAnswer(360, 1800) : summaryAnswer(480, 2400));
        if (command === "load_entries") {
          return Promise.resolve([
            { date: week[0], kind: "sick", start: null, end: null, breakMinutes: null, minutes: changed ? 360 : 480 },
          ]);
        }
        return answer(command);
      };
      const wrapper = mount(WeekView, { props: { settingsVersion: 0 } });
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("40:00 h");
      changed = true;
      await wrapper.setProps({ settingsVersion: 1 });
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("30:00 h");
      expect(wrapper.findAll(".week-row")[0].get('[data-test="hours"]').text()).toBe("6:00 h");
    });

    it("ruft nach dem Speichern von Einstellungen die Feiertage neu ab und meldet sie", async () => {
      const wrapper = mount(WeekView, { props: { settingsVersion: 0 } });
      await flushPromises();
      await wrapper.setProps({ settingsVersion: 1 });
      await flushPromises();
      expect(calls.filter(([command]) => command === "refresh_holidays")).toHaveLength(2);
      expect(wrapper.emitted("holidaysChanged")).toHaveLength(2);
    });

    it("liest nach dem Speichern von Einstellungen auch ohne Netz neu und warnt", async () => {
      let offline = false;
      let changed = false;
      backend = (command) => {
        if (command === "refresh_holidays" && offline) return Promise.reject("Feiertage konnten nicht aktualisiert werden.");
        if (command === "week_summary") return Promise.resolve(changed ? summaryAnswer(0, 1800) : summaryAnswer(0, 2400));
        return answer(command);
      };
      const wrapper = mount(WeekView, { props: { settingsVersion: 0 } });
      await flushPromises();
      offline = true;
      changed = true;
      await wrapper.setProps({ settingsVersion: 1 });
      await flushPromises();
      expect(wrapper.get('[data-test="holiday-warning"]').text()).toBe("Feiertage konnten nicht aktualisiert werden.");
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("30:00 h");
      expect(wrapper.emitted("holidaysChanged")).toHaveLength(1);
    });

    it("blendet die Warnung zum Abruf aus, sobald ein späterer Abruf gelingt", async () => {
      let offline = true;
      backend = (command) =>
        command === "refresh_holidays" && offline ? Promise.reject("Feiertage konnten nicht aktualisiert werden.") : answer(command);
      const wrapper = mount(WeekView, { props: { settingsVersion: 0 } });
      await flushPromises();
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(true);
      offline = false;
      await wrapper.setProps({ settingsVersion: 1 });
      await flushPromises();
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(false);
    });

    it("meldet geänderte Feiertage nach dem Abruf beim Start und nach „Feiertage laden“", async () => {
      backend = (command) => (command === "load_holidays" ? Promise.resolve(holidayAnswer([], true)) : answer(command));
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.emitted("holidaysChanged")).toHaveLength(1);
      await wrapper.get('[data-test="load-holidays"]').trigger("click");
      await flushPromises();
      expect(wrapper.emitted("holidaysChanged")).toHaveLength(2);
    });

    it("liest das Soll nach dem Abruf beim Start neu", async () => {
      let refreshed = false;
      let finishRefresh: () => void = () => {};
      backend = (command) => {
        if (command === "refresh_holidays") {
          return new Promise((resolve) => {
            finishRefresh = () => {
              refreshed = true;
              resolve(undefined);
            };
          });
        }
        if (command === "week_summary") {
          return Promise.resolve(refreshed ? summaryAnswer(0, 1920, false) : summaryAnswer(0, 2400, true));
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("40:00 h");
      finishRefresh();
      await flushPromises();
      expect(wrapper.get('[data-test="week-target"]').text()).toContain("32:00 h");
    });
  });

  describe("Feiertage", () => {
    it("aktualisiert die Feiertage beim Start und lädt die der angezeigten Woche", async () => {
      const week = currentWeek();
      mount(WeekView);
      await flushPromises();
      expect(calls).toContainEqual(["refresh_holidays"]);
      expect(calls).toContainEqual(["load_holidays", { from: week[0], to: week[6] }]);
    });

    it("markiert den Feiertag in der passenden Zeile", async () => {
      const week = currentWeek();
      backend = (command) =>
        command === "load_holidays"
          ? Promise.resolve(holidayAnswer([{ date: week[3], name: "Testfeiertag" }]))
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      const rows = wrapper.findAll(".week-row");
      expect(rows[3].get('[data-test="holiday"]').text()).toBe("Testfeiertag");
      expect(rows.filter((row) => row.find('[data-test="holiday"]').exists())).toHaveLength(1);
    });

    it("markiert nach dem Abruf neue Feiertage, ohne die Eingaben der Woche zu verlieren", async () => {
      const week = currentWeek();
      let finishRefresh: () => void = () => {};
      let stored: Array<{ date: string; name: string }> = [];
      backend = (command) => {
        if (command === "refresh_holidays") {
          return new Promise((resolve) => {
            finishRefresh = () => {
              stored = [{ date: week[3], name: "Testfeiertag" }];
              resolve(undefined);
            };
          });
        }
        return command === "load_holidays" ? Promise.resolve(holidayAnswer(stored)) : answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.find('[data-test="holiday"]').exists()).toBe(false);
      await wrapper.findAll(".week-row")[1].get('[data-test="start"]').setValue("08:00");

      finishRefresh();
      await flushPromises();
      expect(wrapper.findAll(".week-row")[3].get('[data-test="holiday"]').text()).toBe("Testfeiertag");
      expect((wrapper.findAll(".week-row")[1].get('[data-test="start"]').element as HTMLInputElement).value).toBe("08:00");
    });

    it("lädt nach dem Abruf die Feiertage der Woche, die gerade angezeigt wird", async () => {
      const week = currentWeek();
      const previous = shiftWeek(week, -1);
      let finishRefresh: () => void = () => {};
      backend = (command) =>
        command === "refresh_holidays"
          ? new Promise((resolve) => {
              finishRefresh = () => resolve(undefined);
            })
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      finishRefresh();
      await flushPromises();
      expect(lastCall("load_holidays")).toEqual(["load_holidays", { from: previous[0], to: previous[6] }]);
    });

    it("übernimmt nach dem Abruf keine Feiertage einer Woche, die inzwischen weggeblättert wurde", async () => {
      const week = currentWeek();
      const previous = shiftWeek(week, -1);
      let finishRefresh: () => void = () => {};
      let answerStale: (answer: unknown) => void = () => {};
      let refreshDone = false;
      backend = (command, args) => {
        if (command === "refresh_holidays") {
          return new Promise((resolve) => {
            finishRefresh = () => {
              refreshDone = true;
              resolve(undefined);
            };
          });
        }
        if (command === "load_holidays" && refreshDone && (args as { from: string }).from === week[0]) {
          return new Promise((resolve) => {
            answerStale = resolve;
          });
        }
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      finishRefresh();
      await flushPromises();
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      // Das Datum liegt absichtlich in der neuen Woche: Würde die späte Antwort übernommen, wäre sie sichtbar.
      answerStale(holidayAnswer([{ date: previous[3], name: "Späte Antwort der alten Woche" }]));
      await flushPromises();
      expect(wrapper.findAll(".week-row")).toHaveLength(7);
      expect(wrapper.find('[data-test="holiday"]').exists()).toBe(false);
    });

    it("zeigt eine Meldung, wenn die Feiertage nach dem Abruf nicht gelesen werden können", async () => {
      let holidayReads = 0;
      backend = (command) => {
        if (command === "load_holidays" && ++holidayReads > 1) return Promise.reject("Datenbank nicht lesbar.");
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="load-error"]').text()).toBe("Datenbank nicht lesbar.");
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(false);
      expect(wrapper.findAll(".week-row")).toHaveLength(7);
    });

    it("lädt beim Blättern die Feiertage der neuen Woche, ohne erneut abzurufen", async () => {
      const week = currentWeek();
      const previous = shiftWeek(week, -1);
      backend = (command, args) =>
        command === "load_holidays" && (args as { from: string }).from === previous[0]
          ? Promise.resolve(holidayAnswer([{ date: previous[0], name: "Vorwochenfeiertag" }]))
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      expect(wrapper.findAll(".week-row")[0].get('[data-test="holiday"]').text()).toBe("Vorwochenfeiertag");
      expect(calls.filter((call) => call[0] === "refresh_holidays")).toHaveLength(1);
    });

    it("zeigt keine Warnung, wenn der Abruf gelingt", async () => {
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(false);
    });

    it("warnt bei einem Ausfall des Abrufs, zeigt gespeicherte Feiertage weiter und rechnet weiter", async () => {
      const week = currentWeek();
      backend = (command) => {
        if (command === "refresh_holidays") return Promise.reject("Feiertage konnten nicht aktualisiert werden.");
        if (command === "load_holidays") return Promise.resolve(holidayAnswer([{ date: week[3], name: "Gespeicherter Feiertag" }]));
        if (command === "save_entry") return Promise.resolve(480);
        return answer(command);
      };
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="holiday-warning"]').text()).toBe("Feiertage konnten nicht aktualisiert werden.");
      expect(wrapper.findAll(".week-row")).toHaveLength(7);
      expect(wrapper.findAll(".week-row")[3].get('[data-test="holiday"]').text()).toBe("Gespeicherter Feiertag");
      expect(wrapper.find('[data-test="load-error"]').exists()).toBe(false);

      const row = wrapper.findAll(".week-row")[1];
      await row.get('[data-test="start"]').setValue("08:00");
      await row.get('[data-test="end"]').setValue("16:30");
      await flushPromises();
      expect(row.get('[data-test="hours"]').text()).toBe("8:00 h");
    });

    it("zeigt dieselbe Meldung nicht zusätzlich als Warnung, wenn die Datenbank nicht geöffnet werden konnte", async () => {
      const message = "Die Datenbank stammt aus einer neueren Version der App und kann nicht geöffnet werden.";
      backend = () => Promise.reject(message);
      const wrapper = mount(WeekView);
      await flushPromises();
      expect(wrapper.get('[data-test="load-error"]').text()).toBe(message);
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(false);
      expect(wrapper.findAll(".week-row")).toHaveLength(0);
    });

    it("lässt die Warnung beim Blättern stehen", async () => {
      backend = (command) =>
        command === "refresh_holidays"
          ? Promise.reject("Feiertage konnten nicht aktualisiert werden.")
          : answer(command);
      const wrapper = mount(WeekView);
      await flushPromises();
      await wrapper.get('[data-test="prev"]').trigger("click");
      await flushPromises();
      expect(wrapper.find('[data-test="holiday-warning"]').exists()).toBe(true);
    });

    describe("fehlende Feiertage", () => {
      it("zeigt keine Warnung für eine Woche, für die Feiertage geladen wurden", async () => {
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(false);
        expect(wrapper.find('[data-test="load-holidays"]').exists()).toBe(false);
      });

      it("warnt mit dem Knopf „Feiertage laden“, wenn für die Woche keine geladen wurden", async () => {
        backend = (command) =>
          command === "load_holidays" ? Promise.resolve(holidayAnswer([], true)) : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.get('[data-test="holidays-missing"]').text()).toContain("Feiertage für diese Woche fehlen");
        expect(wrapper.get('[data-test="load-holidays"]').text()).toBe("Feiertage laden");
        expect(wrapper.findAll(".week-row")).toHaveLength(7);
      });

      it("zeigt die Warnung nur in den Wochen, für die tatsächlich nichts geladen wurde", async () => {
        const week = currentWeek();
        const previous = shiftWeek(week, -1);
        backend = (command, args) =>
          command === "load_holidays"
            ? Promise.resolve(holidayAnswer([], (args as { from: string }).from === previous[0]))
            : answer(command);
        const wrapper = mount(WeekView);
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(false);
        await wrapper.get('[data-test="prev"]').trigger("click");
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(true);
        await wrapper.get('[data-test="next"]').trigger("click");
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(false);
      });

      it("lädt per Knopf genau die angezeigte Woche, markiert den Feiertag und blendet die Warnung aus", async () => {
        const week = currentWeek();
        let fetched = false;
        backend = (command) => {
          if (command === "fetch_week_holidays") {
            fetched = true;
            return Promise.resolve(undefined);
          }
          if (command === "load_holidays") {
            return Promise.resolve(
              fetched ? holidayAnswer([{ date: week[3], name: "Nachgeladener Feiertag" }]) : holidayAnswer([], true),
            );
          }
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        await wrapper.findAll(".week-row")[1].get('[data-test="start"]').setValue("08:00");

        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        await flushPromises();
        expect(calls).toContainEqual(["fetch_week_holidays", { date: week[0] }]);
        expect(wrapper.findAll(".week-row")[3].get('[data-test="holiday"]').text()).toBe("Nachgeladener Feiertag");
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(false);
        expect(wrapper.find('[data-test="holidays-load-error"]').exists()).toBe(false);
        expect((wrapper.findAll(".week-row")[1].get('[data-test="start"]').element as HTMLInputElement).value).toBe("08:00");
      });

      it("zeigt bei einem Ausfall eine Meldung, lässt die Warnung stehen und rechnet weiter", async () => {
        backend = (command) => {
          if (command === "fetch_week_holidays") return Promise.reject("Feiertage für diese Woche konnten nicht geladen werden.");
          if (command === "load_holidays") return Promise.resolve(holidayAnswer([], true));
          if (command === "save_entry") return Promise.resolve(480);
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        await flushPromises();
        expect(wrapper.get('[data-test="holidays-load-error"]').text()).toBe(
          "Feiertage für diese Woche konnten nicht geladen werden.",
        );
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(true);
        expect(wrapper.find('[data-test="load-holidays"]').attributes("disabled")).toBeUndefined();
        expect(wrapper.findAll(".week-row")).toHaveLength(7);

        const row = wrapper.findAll(".week-row")[1];
        await row.get('[data-test="start"]').setValue("08:00");
        await row.get('[data-test="end"]').setValue("16:30");
        await flushPromises();
        expect(row.get('[data-test="hours"]').text()).toBe("8:00 h");
      });

      it("sperrt den Knopf, solange das Nachladen läuft, und ruft nur einmal ab", async () => {
        let finishFetch: () => void = () => {};
        backend = (command) => {
          if (command === "fetch_week_holidays") {
            return new Promise((resolve) => {
              finishFetch = () => resolve(undefined);
            });
          }
          if (command === "load_holidays") return Promise.resolve(holidayAnswer([], true));
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        expect(wrapper.get('[data-test="load-holidays"]').attributes("disabled")).toBeDefined();
        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        expect(calls.filter((call) => call[0] === "fetch_week_holidays")).toHaveLength(1);
        finishFetch();
        await flushPromises();
        expect(wrapper.get('[data-test="load-holidays"]').attributes("disabled")).toBeUndefined();
      });

      it("zeigt die Meldung eines Ausfalls nicht in einer anderen Woche an", async () => {
        let failFetch: (reason: string) => void = () => {};
        backend = (command) => {
          if (command === "fetch_week_holidays") {
            return new Promise((_resolve, reject) => {
              failFetch = reject;
            });
          }
          if (command === "load_holidays") return Promise.resolve(holidayAnswer([], true));
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        await wrapper.get('[data-test="prev"]').trigger("click");
        await flushPromises();
        failFetch("Feiertage für diese Woche konnten nicht geladen werden.");
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-load-error"]').exists()).toBe(false);
        expect(wrapper.find('[data-test="holidays-missing"]').exists()).toBe(true);
        expect(wrapper.get('[data-test="load-holidays"]').attributes("disabled")).toBeUndefined();
      });

      it("blendet die Meldung eines Ausfalls beim Blättern aus", async () => {
        backend = (command) => {
          if (command === "fetch_week_holidays") return Promise.reject("Feiertage für diese Woche konnten nicht geladen werden.");
          if (command === "load_holidays") return Promise.resolve(holidayAnswer([], true));
          return answer(command);
        };
        const wrapper = mount(WeekView);
        await flushPromises();
        await wrapper.get('[data-test="load-holidays"]').trigger("click");
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-load-error"]').exists()).toBe(true);
        await wrapper.get('[data-test="next"]').trigger("click");
        await flushPromises();
        expect(wrapper.find('[data-test="holidays-load-error"]').exists()).toBe(false);
      });
    });
  });
});

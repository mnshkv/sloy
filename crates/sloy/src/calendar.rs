//! Calendar days are civil dates. Never pass a UTC offset through a date-only binding.
use crate::View;
use serde::Serialize;

/// Presentation of a month grid. Both styles share one local selection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CalendarStyle {
    Inline,
    Compact,
}

/// First column of a calendar. Without an override the host uses the locale.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Weekday {
    Sunday,
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
}

/// An editable month with optional, independent local time. Changing the
/// visible month alone never changes the selected date. Use `View::date_input`
/// to request the operating system's picker.
///
/// ```
/// use sloy::prelude::*;
/// let date: View<_> = Calendar::new("Departure", "2026-04-20", "day")
///     .style(CalendarStyle::Inline)
///     .first_weekday(Weekday::Monday)
///     .date_range("2026-04-01", "2026-05-31")
///     .time("Departure time", "09:41", "time")
///     .into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Calendar<M> {
    pub(crate) label: String,
    pub(crate) value: String,
    pub(crate) on: M,
    pub(crate) style: CalendarStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) first_weekday: Option<Weekday>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) today: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) min: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) max: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) time: Option<(String, String, M)>,
}

impl<M> Calendar<M> {
    /// Select a local YYYY-MM-DD day, or pass an empty value for no selection.
    pub fn new(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
            on,
            style: CalendarStyle::Inline,
            first_weekday: None,
            today: None,
            min: None,
            max: None,
            time: None,
        }
    }
    pub fn style(mut self, style: CalendarStyle) -> Self {
        self.style = style;
        self
    }
    pub fn first_weekday(mut self, day: Weekday) -> Self {
        self.first_weekday = Some(day);
        self
    }
    /// Use a date from the application's own clock or time zone. By default
    /// the calendar highlights the current day in the device's local zone.
    pub fn today(mut self, day: impl Into<String>) -> Self {
        self.today = Some(day.into());
        self
    }
    /// Inclusive YYYY-MM-DD limits. An empty bound is open.
    pub fn date_range(mut self, start: impl Into<String>, end: impl Into<String>) -> Self {
        self.min = Some(start.into());
        self.max = Some(end.into());
        self
    }
    /// A separate HH:MM binding, independent of the selected day.
    pub fn time(mut self, label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        self.time = Some((label.into(), value.into(), on));
        self
    }
    pub(crate) fn map<N>(self, f: &mut impl FnMut(M) -> N) -> Calendar<N> {
        Calendar {
            label: self.label,
            value: self.value,
            on: f(self.on),
            style: self.style,
            first_weekday: self.first_weekday,
            today: self.today,
            min: self.min,
            max: self.max,
            time: self.time.map(|(label, value, on)| (label, value, f(on))),
        }
    }
}
impl<M> From<Calendar<M>> for View<M> {
    fn from(value: Calendar<M>) -> Self {
        Self::Calendar(Box::new(value))
    }
}

use crate::wire_out::{Wire, Writer, k, unit_enum_wire};

unit_enum_wire!(CalendarStyle {
    Inline => "inline",
    Compact => "compact",
});

unit_enum_wire!(Weekday {
    Sunday => "sunday",
    Monday => "monday",
    Tuesday => "tuesday",
    Wednesday => "wednesday",
    Thursday => "thursday",
    Friday => "friday",
    Saturday => "saturday",
});

impl<M: serde::Serialize> Wire for Calendar<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> Calendar<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        w.field_str(k!("value"), &self.value);
        w.field_serde(k!("on"), &self.on);
        w.field_val(k!("style"), &self.style);
        w.field_opt_val(k!("firstWeekday"), self.first_weekday.as_ref());
        w.field_opt_str(k!("today"), &self.today);
        w.field_opt_str(k!("min"), &self.min);
        w.field_opt_str(k!("max"), &self.max);
        w.field_opt_str2_action(k!("time"), &self.time);
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;
    use crate::testing::TestApp;

    #[test]
    fn a_decorated_calendar_preserves_its_range_and_both_bindings() {
        let day: View<_> = Calendar::new("Date", "2026-04-20", 1)
            .first_weekday(Weekday::Sunday)
            .style(CalendarStyle::Compact)
            .today("2026-04-01")
            .time("Time", "09:41", 2)
            .into();
        let value = serde_json::to_value(
            day.padding(12)
                .date_range("2026-04-01", "2026-05-31")
                .map(|n| n + 10),
        )
        .unwrap();
        let body = &value["body"];
        assert_eq!(body["kind"], "calendar");
        assert_eq!(body["style"], "compact");
        assert_eq!(body["firstWeekday"], "sunday");
        assert_eq!(body["today"], "2026-04-01");
        assert_eq!(body["max"], "2026-05-31");
        assert_eq!(body["on"], 11);
        assert_eq!(body["time"][2], 12);
    }

    #[test]
    fn interaction_checks_the_civil_calendar_without_converting_through_utc() -> AppResult {
        #[derive(Default)]
        struct Trip {
            events: Vec<(String, String)>,
        }
        impl Application for Trip {
            type Action = String;
            type Record = ();
            fn view(&self) -> Scene<String> {
                Page::new(
                    "Trip",
                    View::column([
                        Calendar::new("Day", "2028-02-01", "day")
                            .time("Clock", "09:30", "clock")
                            .date_range("2028-02-01", "2028-03-01")
                            .into(),
                        View::date_picker("Born", "", "birth"),
                        View::date_input(DateMode::DatetimeLocal, "Date and time", "", "both")
                            .date_range("2026-01-01T10:00", "2026-01-02T19:00"),
                        View::time_picker("Night", "", "night").date_range("23:00", "03:00"),
                        View::date_picker("Fixed", "2026-01-01", "fixed").disabled(true),
                    ]),
                )
                .map(String::from)
                .into()
            }
            fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
                let UiEvent::Input(on, value) = event else {
                    unreachable!()
                };
                self.events.push((on, value));
                Ok(())
            }
        }
        let mut app = TestApp::<Trip>::start()?;
        assert_eq!(app.control("Day")?.selection, Some("2028-02-01"));
        app.set_date("Day", "2028-02-01")?;
        for (label, value) in [
            ("Day", "2028-02-30"),
            ("Day", "2028-01-31"),
            ("Day", "2028-03-02"),
            ("Born", "1900-02-29"),
            ("Born", "0000-01-01"),
            ("Born", "1994-05-⓪"),
            ("Clock", "12:60"),
            ("Clock", "24:00"),
            ("Night", "12:00"),
            ("Date and time", "2026-01-01T09:59"),
            ("Date and time", "2026-01-01T12:00Z"),
            ("Fixed", "2028-01-01"),
        ] {
            assert!(app.set_date(label, value).is_err(), "{value}");
        }
        assert!(app.model().events.is_empty());
        for (label, value) in [
            ("Day", "2028-02-29"),
            ("Born", "2000-02-29"),
            ("Clock", "00:00"),
            ("Night", "01:45"),
            ("Date and time", "2026-01-02T19:00"),
        ] {
            app.set_date(label, value)?;
            assert_eq!(app.model().events.last().unwrap().1, value);
        }
        assert_eq!(app.model().events.len(), 5);
        Ok(())
    }
}

//! A virtual list whose offscreen rows stay in Rust. The host supplies
//! viewport requests, so no platform geometry enters the application model.
use crate::View;
#[cfg(feature = "extended-ui")]
mod anchor;
mod selection;
#[cfg(feature = "extended-ui")]
pub use anchor::ListAnchor;
pub use selection::Selection;
use serde::{Deserialize, Serialize};

/// Numeric heights remain fixed. Use `RowHeight::estimated(72)` for
/// multiline items that the host should measure as they enter the window.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowHeight {
    row_height: u16,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    measure_rows: bool,
}

impl RowHeight {
    /// The estimate seeds scroll geometry until a row is rendered.
    pub fn estimated(pixels: u16) -> Self {
        Self {
            row_height: pixels.max(44),
            measure_rows: true,
        }
    }
}

impl From<u16> for RowHeight {
    fn from(row_height: u16) -> Self {
        Self {
            row_height,
            measure_rows: false,
        }
    }
}

const FIRST: usize = 32;
const MAX: usize = 512;

/// Store this alongside a list's filter and pass updates from UiEvent::Input
/// through `ListRange::parse`. The range is transient and safe to reset.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct ListRange {
    start: usize,
    end: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    focus: Option<usize>,
}

impl Default for ListRange {
    fn default() -> Self {
        Self {
            start: 0,
            end: FIRST,
            focus: None,
        }
    }
}

impl ListRange {
    pub fn parse(payload: &str) -> Result<Self, String> {
        let range: Self = crate::from_json(payload).map_err(|_| "Invalid list range")?;
        if range.start >= range.end || range.end - range.start > MAX {
            return Err("Invalid list range".into());
        }
        Ok(range)
    }

    /// Row indices requested by lazy_list, in build order. Includes a focused
    /// row outside the visible range exactly once, after the visible rows.
    pub fn indices(self, count: usize) -> impl Iterator<Item = usize> {
        self.clamped(count).ordered()
    }

    fn ordered(self) -> impl Iterator<Item = usize> {
        (self.start..self.end).chain(self.focus)
    }

    fn rows<T>(self, make: impl FnMut(usize) -> T) -> Vec<T> {
        self.ordered().map(make).collect()
    }

    fn clamped(self, count: usize) -> Self {
        let length = self.end.saturating_sub(self.start).clamp(1, MAX);
        let start = self.start.min(count.saturating_sub(length));
        let end = start.saturating_add(length).min(count);
        let focus = self
            .focus
            .filter(|index| *index < count && !(start..end).contains(index));
        Self { start, end, focus }
    }
}

impl<M> View<M> {
    /// Build only the requested rows. Pass a fixed size in pixels or a
    /// [RowHeight::estimated] size for content that wraps or expands.
    /// Use a stable key on each row that can move or be deleted.
    pub fn lazy_list(
        title: impl Into<String>,
        row_height: impl Into<RowHeight>,
        count: usize,
        range: ListRange,
        on: M,
        row: impl FnMut(usize) -> Self,
    ) -> Self {
        let range = range.clamped(count);
        let children = range.rows(row);
        Self::window(title, row_height, count, range, on, children)
    }

    fn window(
        title: impl Into<String>,
        row_height: impl Into<RowHeight>,
        count: usize,
        range: ListRange,
        on: M,
        children: Vec<Self>,
    ) -> Self {
        let mut row_height = row_height.into();
        row_height.row_height = row_height.row_height.max(44);
        Self::LazyList {
            title: title.into(),
            #[cfg(feature = "extended-ui")]
            scroll_anchor: None,
            row_height,
            count,
            start: range.start,
            focus: range.focus,
            on,
            children,
        }
    }
}

impl crate::wire_out::Wire for RowHeight {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl RowHeight {
    pub(crate) fn write_fields(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.field_u64(k!("rowHeight"), u64::from(self.row_height));
        w.field_true(k!("measureRows"), self.measure_rows);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};
    #[cfg(feature = "extended-ui")]
    #[test]
    fn section_index_uses_absolute_addresses_across_message_mapping() {
        let list = View::lazy_list("", 52, 10_000, ListRange::default(), 1, |i| {
            View::button(i.to_string(), 2)
        })
        .section_index("Names", [("A", 0), ("Z", 9750)]);
        let wire = to_value(list.map(|n| n + 3)).unwrap();
        assert_eq!(wire["kind"], "indexedList");
        assert_eq!(wire["entries"], json!([["A", 0], ["Z", 9750]]));
        assert_eq!(wire["body"]["on"], 4);
        assert_eq!(wire["body"]["children"][0]["on"], 5);
    }
    #[test]
    fn declared_indices_match_the_actual_rows_including_focus() {
        for (count, start, end, focus) in [
            (0, 0, 8, Some(3)),
            (3, 20, 30, None),
            (90, 42, 48, Some(45)),
            (90, 42, 48, Some(2)),
            (90, 42, 48, Some(90)),
            (1000, 0, 512, Some(999)),
        ] {
            let range = ListRange { start, end, focus };
            let mut built = Vec::new();
            View::lazy_list("Inbox", 56, count, range, (), |i| {
                built.push(i);
                View::text(i.to_string())
            });
            assert_eq!(range.indices(count).collect::<Vec<_>>(), built);
            assert!(built.iter().all(|&i| i < count));
        }
    }

    #[test]
    fn height_policy_survives_mapping_and_fixed_heights_keep_their_wire_format() {
        let fixed = View::<()>::windowed_list("", 58, []);
        assert_eq!(
            to_value(fixed).unwrap(),
            json!({"kind":"section","title":"","rowHeight":58,"children":[]})
        );
        let measured = View::<()>::windowed_list("Feed", RowHeight::estimated(72), []);
        assert_eq!(
            to_value(measured.map(|_| 0)).unwrap(),
            json!({"kind":"section","title":"Feed","rowHeight":72,"measureRows":true,"children":[]})
        );
        let lazy = View::lazy_list(
            "Chat",
            RowHeight::estimated(1),
            10_000,
            ListRange::default(),
            7,
            |i| View::button(i.to_string(), 9),
        );
        let frame = to_value(lazy.map(|n| n + 1)).unwrap();
        assert_eq!(frame["measureRows"], true);
        assert_eq!(frame["rowHeight"], 44);
        assert_eq!(frame["on"], 8);
        assert_eq!(frame["children"].as_array().unwrap().len(), FIRST);
        assert_eq!(frame["children"][0]["on"], 10);
    }

    #[test]
    fn never_builds_the_gap_and_routes_row_and_range_events() {
        let mut built = vec![];
        let range = ListRange::parse(r#"{"start":35001,"end":35005,"focus":12}"#).unwrap();
        let view = View::lazy_list("Inbox", 64, 1_000_000, range, 0, |idx| {
            built.push(idx);
            View::button(idx.to_string(), idx).key(idx.to_string())
        })
        .map(|n| n + 1);
        let v = to_value(view).unwrap();
        assert_eq!(built, [35001, 35002, 35003, 35004, 12]);
        assert_eq!(v["on"], 1);
        assert_eq!(v["start"], 35001);
        assert_eq!(v["count"], 1_000_000);
        assert_eq!(v["focus"], 12);
        assert_eq!(v["children"][4]["body"]["on"], 13);
        let empty = to_value(View::lazy_list("Inbox", 1, 0, range, 0, |_| panic!())).unwrap();
        assert_eq!(empty["children"], json!([]));
        assert_eq!(empty["rowHeight"], 44);
        assert!(empty.get("focus").is_none());
    }
    #[test]
    fn truncation_and_malformed_ranges_have_bounded_work() {
        for s in [
            r#"{"start":4,"end":2}"#,
            r#"{"start":0,"end":513}"#,
            "{}",
            "",
            r#"{"start":3,"end":3}"#,
        ] {
            assert!(ListRange::parse(s).is_err());
        }
        let range = ListRange::parse(r#"{"start":400,"end":440,"focus":7}"#).unwrap();
        let slice = range.clamped(12);
        assert_eq!(
            slice,
            ListRange {
                start: 0,
                end: 12,
                focus: None
            }
        );
        assert_eq!(range.clamped(402).start, 362);
    }
}

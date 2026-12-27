//! A fixed-height list whose offscreen rows stay in Rust. The host supplies
//! viewport requests, so no platform geometry enters the application model.
use crate::View;
use serde::{Deserialize, Serialize};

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
        let range: Self = serde_json::from_str(payload).map_err(|_| "Invalid list range")?;
        if range.start >= range.end || range.end - range.start > MAX {
            return Err("Invalid list range".into());
        }
        Ok(range)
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
    /// Build only the requested rows. The list has its full scroll height.
    /// Use a stable key on each row that can move or be deleted.
    pub fn lazy_list(
        title: impl Into<String>,
        row_height: u16,
        count: usize,
        range: ListRange,
        on: M,
        row: impl FnMut(usize) -> Self,
    ) -> Self {
        let ListRange { start, end, focus } = range.clamped(count);
        let children = (start..end).chain(focus).map(row).collect();
        Self::LazyList {
            title: title.into(),
            row_height: row_height.max(44),
            count,
            start,
            focus,
            on,
            children,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};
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

use super::{ListRange, MAX, RowHeight};
use crate::View;
use serde::{Deserialize, Serialize};

/// A reading position scoped to one list in a page. Use a distinct, stable id
/// per destination, e.g. a conversation id. No row data is persisted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAnchor {
    id: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    follow_end: bool,
}

impl ListAnchor {
    /// Open at the beginning and preserve the first visible keyed row.
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            follow_end: false,
        }
    }

    /// Open at the end. Follow appends and viewport changes only while the
    /// reader is at the bottom. Scrolling back to the end resumes following.
    pub fn follow_end(mut self) -> Self {
        self.follow_end = true;
        self
    }
}

impl ListRange {
    /// Handle the input of [View::anchored_list]. Ordinary scrolling requires
    /// no lookup. When a row leaves the current slice after an edit, resolve a
    /// short list of stable keys against the current model, in reading order.
    /// The browser keeps the pixel offsets. Never construct offscreen views.
    pub fn anchored(
        payload: &str,
        count: usize,
        mut locate: impl FnMut(&str) -> Option<usize>,
    ) -> Result<Self, String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Request {
            start: usize,
            end: usize,
            focus: Option<usize>,
            #[serde(default)]
            anchors: Vec<String>,
            focus_key: Option<String>,
        }
        let Request {
            start,
            end,
            focus,
            anchors,
            focus_key,
        } = crate::from_json(payload).map_err(|_| "Invalid anchored range")?;
        if start >= end || end - start > MAX || anchors.len() > MAX {
            return Err("Invalid anchored range".into());
        }
        let mut range = Self { start, end, focus };
        let mut find = |key: &str| locate(key).filter(|&index| index < count);
        if let Some(index) = anchors.iter().find_map(|key| find(key)) {
            let size = end - start;
            range.start = index
                .saturating_sub((size / 3).min(12))
                .min(count.saturating_sub(size));
            range.end = range.start + size;
        }
        if let Some(key) = focus_key {
            range.focus = find(&key);
        }
        // Keep a useful request even if data is temporarily empty, just as
        // ListRange::parse does. Rendering clamps the indices to the model.
        Ok(range)
    }
}

impl<M> View<M> {
    /// A virtual list with a stable place across insertions, deletion, reflow
    /// and navigation. Give every row a unique, non-positional `.key(...)`.
    /// Use one anchored list per scrollport and [ListRange::anchored] for `on`.
    pub fn anchored_list(
        title: impl Into<String>,
        anchor: ListAnchor,
        row_height: impl Into<RowHeight>,
        count: usize,
        range: ListRange,
        on: M,
        row: impl FnMut(usize) -> Self,
    ) -> Self {
        let mut list = Self::lazy_list(title, row_height, count, range, on, row);
        if let Self::LazyList { scroll_anchor, .. } = &mut list {
            *scroll_anchor = Some(Box::new(anchor));
        }
        list
    }
}

impl crate::wire_out::Wire for ListAnchor {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_true(k!("followEnd"), self.follow_end);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_resolved_window_and_distant_focus_are_built() {
        let mut tried = vec![];
        let range = ListRange::anchored(
            r#"{"start":400,"end":432,"anchors":["gone","post","older"],"focusKey":"edit"}"#,
            10_000,
            |key| {
                tried.push(key.to_owned());
                match key {
                    "post" => Some(5012),
                    "edit" => Some(17),
                    _ => None,
                }
            },
        )
        .unwrap();
        assert_eq!(tried, ["gone", "post", "edit"]);
        let mut built = vec![];
        let list = View::anchored_list(
            "Feed",
            ListAnchor::new("history").follow_end(),
            RowHeight::estimated(51),
            10_000,
            range,
            0,
            |index| {
                built.push(index);
                View::button("Reply", index).key(index)
            },
        );
        assert_eq!(built.len(), 33);
        assert!(built.contains(&5012));
        assert_eq!(built.last(), Some(&17));
        let wire = serde_json::to_value(list.map(|n| n + 1)).unwrap();
        assert_eq!(
            wire["scrollAnchor"],
            serde_json::json!({"id":"history","followEnd":true})
        );
        assert_eq!(wire["on"], 1);
        assert_eq!(wire["children"][32]["body"]["on"], 18);
    }

    #[test]
    fn normal_scroll_is_a_range_and_malformed_recovery_is_bounded() {
        let json = r#"{"start":11,"end":55,"focus":2}"#;
        assert_eq!(
            ListRange::anchored(json, 110, |_| panic!()),
            ListRange::parse(json)
        );
        let gone = r#"{"start":11,"end":55,"anchors":["gone"],"focusKey":"gone"}"#;
        let range = ListRange::anchored(gone, 8, |_| Some(usize::MAX)).unwrap();
        assert_eq!(
            range.indices(8).collect::<Vec<_>>(),
            (0..8).collect::<Vec<_>>()
        );
        for payload in ["{}", r#"{"start":1,"end":514}"#, r#"{"start":1,"end":1}"#] {
            assert!(ListRange::anchored(payload, 90, |_| panic!()).is_err());
        }
        let large = serde_json::json!({"start":0,"end":32,"anchors":vec!["x";513]}).to_string();
        assert!(ListRange::anchored(&large, 2, |_| panic!()).is_err());
    }
}

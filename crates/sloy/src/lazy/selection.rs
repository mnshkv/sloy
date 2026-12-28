//! A selection is a separate input to each row. The host acknowledges a
//! revision and selected index together, so even skipped or rejected frames
//! only depend on the last successfully applied version.
use super::{ListRange, RowHeight};
use crate::{Retained, View};
use std::fmt::Write;

/// A single selection in a retained collection. Construct with [Retained::selection].
pub struct Selection<'a> {
    retained: &'a Retained,
    name: &'a str,
    revision: String,
    selected: Option<usize>,
}

impl Retained {
    /// Track selection separately from data. `selected` is a zero-based position
    /// in the current collection, not a row key. Rows must depend only on their
    /// index, their selection flag and the data identified by `revision`.
    /// Change `revision` when reordering, filtering, changing titles or actions.
    /// The row count, visible range and offscreen focus are tracked automatically.
    ///
    /// ```
    /// use sloy::{Retained, View};
    /// let names = ["Inbox", "Archive"];
    /// let retained = Retained::default();
    /// let list = retained.selection("folders", 1, Some(1)).column(names.len(), |i, selected| {
    ///     View::button(names[i], i).key(i).style(if selected { "selected" } else { "folder" })
    /// });
    /// ```
    pub fn selection<'a>(
        &'a self,
        name: &'a str,
        revision: impl ToString,
        selected: Option<usize>,
    ) -> Selection<'a> {
        Selection {
            retained: self,
            name,
            revision: revision.to_string(),
            selected,
        }
    }
}

impl Selection<'_> {
    /// Render every row. Changing selection only rebuilds the affected rows.
    pub fn column<M>(self, count: usize, row: impl FnMut(usize, bool) -> View<M>) -> View<M> {
        let range = ListRange {
            start: 0,
            end: count,
            focus: None,
        };
        self.render("column", count, range, row, |children| View::Column {
            children,
        })
    }

    /// Render a window using the same range and focus rules as [View::lazy_list].
    pub fn lazy_list<M>(
        self,
        title: impl Into<String>,
        row_height: impl Into<RowHeight>,
        count: usize,
        range: ListRange,
        on: M,
        row: impl FnMut(usize, bool) -> View<M>,
    ) -> View<M> {
        let range = range.clamped(count);
        let row_height = row_height.into();
        let measured = u8::from(row_height.measure_rows);
        let kind = format_args!("lazy/{}/{}", row_height.row_height, measured);
        self.render(kind, count, range, row, |children| {
            View::window(title, row_height, count, range, on, children)
        })
    }

    fn render<M>(
        self,
        kind: impl std::fmt::Display,
        count: usize,
        range: ListRange,
        mut row: impl FnMut(usize, bool) -> View<M>,
        wrap: impl FnOnce(Vec<View<M>>) -> View<M>,
    ) -> View<M> {
        let ListRange { start, end, focus } = range;
        // Count is one past the last valid position, so it also represents
        // no selection. Keep the unescaped user revision before the final '/'.
        let selected = self.selected.filter(|&i| i < count).unwrap_or(count);
        let make = |i| row(i, i == selected);
        let Some(views) = self.retained.views.as_ref() else {
            return wrap(range.rows(make));
        };
        let mut version = format!(
            "{kind}/{count}/{start}/{end}/{}/{}/",
            focus.unwrap_or(count),
            self.revision
        );
        let previous = views.get(self.name);
        // Compare through the last delimiter. Only the decimal index may
        // remain, even if the revision itself contains '/' or ends in digits.
        let old = previous.and_then(|s| s.strip_prefix(version.as_str()));
        // Writing a usize into a String is infallible. Reuse the prefix buffer.
        let _ = write!(version, "{selected}");
        let build = || {
            let mut make = make;
            if self.retained.row_changes
                && let Some(old) = old
                && let Ok(old) = old.parse::<usize>()
                && old <= count
                && old != selected
            {
                // A changed selection can invalidate only its old and new row.
                let mut changes = Vec::with_capacity(2);
                for i in [old, selected] {
                    let slot = if (start..end).contains(&i) {
                        i - start
                    } else if Some(i) == focus {
                        end - start
                    } else {
                        continue;
                    };
                    changes.push((slot, make(i)));
                }
                return View::RowChanges { changes };
            }
            // Deltas still carry ordinary views. Compact only complete row
            // sets and discard the outer key boxes as each row is built.
            wrap(range.rows(|i| {
                let view = make(i);
                if self.retained.compact_rows {
                    view.compact_row()
                } else {
                    view
                }
            }))
        };
        let body = (previous != Some(version.as_str())).then(|| Box::new(build()));
        View::Retained {
            name: self.name.into(),
            version,
            body,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json, to_value};

    fn retained(previous: &Value, enabled: bool) -> Retained {
        let versions = if previous.is_null() {
            json!({})
        } else {
            json!({"rows":previous["version"]})
        };
        crate::from_json(&json!({"views":versions,"rowChanges":enabled}).to_string()).unwrap()
    }

    fn column(
        ack: &Retained,
        selection: Option<usize>,
        revision: &str,
        count: usize,
    ) -> (Value, Vec<usize>) {
        let mut built = vec![];
        let view = ack
            .selection("rows", revision, selection)
            .column(count, |index, selected| {
                built.push(index);
                View::button(if selected { "on" } else { "off" }, index).key(index)
            });
        (to_value(view.map(|i| i + 1)).unwrap(), built)
    }

    #[test]
    fn compact_rows_require_a_capable_host_and_preserve_action_shape() {
        let compact: Retained = crate::from_json(r#"{"views":{},"compactRows":true}"#).unwrap();
        let raw: Retained = crate::from_json(r#"{"compactRows":true}"#).unwrap();
        let render = |ack: &Retained| {
            let view = ack
                .selection("rows", 1, Some(1))
                .column(6, |i, selected| match i {
                    0 => View::text("📖\n\"abc\"").key("ключ"),
                    1 | 2 => View::toggle_button("Pin", selected, json!([i, false])).key(i),
                    3 => View::button("Clear", Value::Null).key(""),
                    4 => View::button("Next", json!(4)).key(4).style("next"),
                    _ => View::text("No key"),
                });
            to_value(view).unwrap()
        };
        let legacy = render(&retained(&Value::Null, true));
        assert_eq!(render(&Retained::default()), legacy["body"]);
        assert_eq!(render(&raw), legacy["body"]);
        let packed = render(&compact);
        assert_eq!(packed["version"], legacy["version"]);
        let rows = &packed["body"]["children"];
        assert_eq!(rows[0], json!(["ключ", "📖\n\"abc\""]));
        assert_eq!(rows[1], json!(["1", "Pin", [1, false], true]));
        assert_eq!(rows[2], json!(["2", "Pin", [2, false], false]));
        assert_eq!(rows[3], json!(["", "Clear", null]));
        for i in [4, 5] {
            assert_eq!(rows[i], legacy["body"]["children"][i]);
        }
    }

    #[test]
    fn compact_windows_map_pinned_rows_and_keep_deltas_compatible() {
        let show = |previous: &Value, selected, revision, compact| {
            let mut host = retained(previous, true);
            host.compact_rows = compact;
            let range = ListRange {
                start: 20,
                end: 22,
                focus: Some(2),
            };
            let view = host.selection("rows", revision, Some(selected)).lazy_list(
                "Tasks",
                44,
                50,
                range,
                0,
                |i, pressed| View::toggle_button("Done", pressed, i).key(i),
            );
            to_value(view.map(|i| (i, "mapped"))).unwrap()
        };
        let first = show(&Value::Null, 2, 1, true);
        assert_eq!(
            first["body"]["children"],
            json!([
                ["20", "Done", [20, "mapped"], false],
                ["21", "Done", [21, "mapped"], false],
                ["2", "Done", [2, "mapped"], true]
            ])
        );
        let changed = show(&first, 20, 1, true);
        assert_eq!(changed, show(&first, 20, 1, false));
        assert_eq!(changed["body"]["changes"][0][0], 2);
        assert_eq!(changed["body"]["changes"][1][1]["body"]["pressed"], true);
        assert!(show(&first, 2, 1, true).get("body").is_none());
        assert_eq!(show(&changed, 20, 2, true)["body"]["children"][0][3], true);
        let mut host = retained(&Value::Null, true);
        host.compact_rows = true;
        assert_eq!(
            column(&host, Some(0), "A", 2).0["body"]["children"],
            json!([["0", "on", 1], ["1", "off", 2]])
        );
    }

    #[test]
    fn only_changed_rows_are_built_for_a_capable_host() {
        let revision = "folders/🐿/v2";
        let (unwrapped, _) = column(&Retained::default(), Some(99), revision, 1000);
        let (first, built) = column(&retained(&Value::Null, true), Some(99), revision, 1000);
        assert_eq!(built.len(), 1000);
        assert_eq!(first["body"], unwrapped);
        let ack = retained(&first, true);
        let (same, built) = column(&ack, Some(99), revision, 1000);
        assert!(built.is_empty());
        assert!(same.get("body").is_none());

        let (next, built) = column(&ack, Some(17), revision, 1000);
        assert_eq!(built, [99, 17]);
        let changes = &next["body"]["changes"];
        assert_eq!(changes[0][0], 99);
        assert_eq!(changes[0][1]["body"]["text"], "off");
        assert_eq!(changes[1][0], 17);
        assert_eq!(changes[1][1]["body"]["text"], "on");
        assert_eq!(changes[1][1]["body"]["on"], 18);
        let (cleared, built) = column(&retained(&next, true), None, revision, 1000);
        assert_eq!(built, [17]);
        assert!(
            column(&retained(&cleared, true), Some(1000), revision, 1000)
                .1
                .is_empty()
        );
        assert_eq!(column(&ack, None, "changed", 1000).1.len(), 1000);
        assert_eq!(column(&ack, None, revision, 999).1.len(), 999);
        assert_eq!(
            column(&ack, None, revision, 0).0["body"]["children"],
            json!([])
        );

        // Older hosts and ordinary send() never see a patch.
        let (legacy, built) = column(&retained(&first, false), Some(17), revision, 1000);
        assert_eq!(built.len(), 1000);
        assert_eq!(
            legacy["body"],
            column(&Retained::default(), Some(17), revision, 1000).0
        );
    }

    #[test]
    fn a_revision_prefix_cannot_acknowledge_another_collection() {
        let first = column(&retained(&Value::Null, true), Some(1), "a/7", 4).0;
        assert_eq!(first["version"], "column/4/0/4/4/a/7/1");
        let ack = retained(&first, true);
        for revision in ["a", "a/7/", "a/7/1", "a/70"] {
            let (view, rows) = column(&ack, Some(2), revision, 4);
            assert_eq!(rows, [0, 1, 2, 3]);
            assert_eq!(view["body"]["kind"], "column");
        }
        assert_eq!(column(&ack, Some(2), "a/7", 4).1, [1, 2]);
        assert!(column(&ack, Some(1), "a/7", 4).1.is_empty());
    }

    #[test]
    fn patches_address_window_slots_including_the_focused_row() {
        let range = ListRange {
            start: 20,
            end: 30,
            focus: Some(4),
        };
        let show = |previous: &Value, index: usize, range| {
            let view = retained(previous, true)
                .selection("rows", 5, Some(index))
                .lazy_list("Catalog", 44, 50, range, 0, |i, selected| {
                    View::button(if selected { "on" } else { "off" }, i)
                });
            to_value(view).unwrap()
        };
        let first = show(&Value::Null, 4, range);
        assert_eq!(first["body"]["children"].as_array().unwrap().len(), 11);
        let measured = retained(&first, true)
            .selection("rows", 5, Some(4))
            .lazy_list("Catalog", RowHeight::estimated(44), 50, range, 0, |i, _| {
                View::button("row", i)
            });
        assert_eq!(to_value(measured).unwrap()["body"]["measureRows"], true);
        let active = show(&first, 28, range);
        let changes = &active["body"]["changes"];
        assert_eq!(changes[0][0], 10);
        assert_eq!(changes[0][1]["on"], 4);
        assert_eq!(changes[1][0], 8);
        assert_eq!(changes[1][1]["on"], 28);
        let offscreen = show(&active, 33, range);
        assert_eq!(offscreen["body"]["changes"].as_array().unwrap().len(), 1);
        let second = show(&offscreen, 34, range);
        assert_eq!(second["body"]["changes"], json!([]));
        for other in [
            ListRange {
                focus: None,
                ..range
            },
            ListRange {
                start: 30,
                end: 40,
                ..range
            },
            ListRange {
                start: 40,
                end: 90,
                focus: Some(1),
            },
        ] {
            let next = show(&second, 34, other);
            assert_eq!(next["body"]["kind"], "lazyList");
            assert_eq!(next["body"], show(&Value::Null, 34, other)["body"]);
        }
    }

    #[test]
    fn clamped_focus_rows_match_after_a_complete_rebuild() {
        for count in [0, 1, 9, 17, 5000] {
            for focus in [None, Some(0), Some(8), Some(13), Some(4000)] {
                let range = ListRange {
                    start: 5,
                    end: 11,
                    focus,
                };
                let ordinary = View::lazy_list("", 44, count, range, 0, |i| View::button("row", i));
                let rebuild = Retained::default().selection("rows", 1, None).lazy_list(
                    "",
                    44,
                    count,
                    range,
                    0,
                    |i, _| View::button("row", i),
                );
                let first = retained(&Value::Null, true)
                    .selection("rows", 1, None)
                    .lazy_list("", 44, count, range, 0, |i, _| View::button("row", i));
                let complete = to_value(ordinary).unwrap();
                assert_eq!(to_value(rebuild).unwrap(), complete);
                assert_eq!(to_value(first).unwrap()["body"], complete);
                let clamped = range.clamped(count);
                let mut expected = (clamped.start..clamped.end).collect::<Vec<_>>();
                if let Some(i) = clamped.focus {
                    expected.push(i)
                }
                assert_eq!(
                    complete["children"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|v| v["on"].as_u64().unwrap() as usize)
                        .collect::<Vec<_>>(),
                    expected
                );
            }
        }
    }
}

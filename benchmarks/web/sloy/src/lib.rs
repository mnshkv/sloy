use serde::{Deserialize, Serialize};
use sloy::{ListRange, LiteralFilter, Page, Retained, Scene, UiApp, UiEvent, View};

#[derive(Deserialize, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    Eager,
    #[default]
    Lazy,
    Editor,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Start { mode: Mode, count: usize },
    Select(usize),
    Move,
    Open,
    Edit,
    Range,
}

type V = View<Action>;

#[derive(Default)]
pub struct Atlas {
    mode: Mode,
    // In editor mode block zero is the editable field; all other blocks are plain text.
    records: Vec<String>,
    filter: LiteralFilter,
    selected: usize,
    left: bool,
    open: bool,
    range: ListRange,
    list_version: u64,
}

impl Atlas {
    fn start(mode: Mode, count: usize) -> Self {
        let editing = mode == Mode::Editor;
        let records = (1..=count)
            .map(|n| match (editing, n) {
                (true, 1) => String::new(),
                (true, _) => format!("Block {n:05}"),
                (false, _) => format!("Entry {n:05}"),
            })
            .collect();
        Self {
            mode,
            records,
            filter: LiteralFilter::new(count),
            ..Self::default()
        }
    }

    fn row_count(&self) -> usize {
        self.filter.len() - usize::from(self.mode == Mode::Editor)
    }

    fn status(&self) -> String {
        let prefix = if self.open { "Open / " } else { "" };
        let side = if self.left { "L" } else { "R" };
        if self.mode == Mode::Editor {
            format!(
                "{prefix}{} blocks / {} / {side}",
                self.records.len(),
                self.records[0]
            )
        } else {
            format!(
                "{prefix}{} entries / {} / {side}",
                self.row_count(),
                self.selected
            )
        }
    }

    fn selected_index(&self) -> Option<usize> {
        self.filter.position(self.selected.checked_sub(1)?)
    }

    fn row(&self, i: usize, selected: bool) -> V {
        let position = i + usize::from(self.mode == Mode::Editor);
        let index = self.filter.source_index(position).unwrap();
        let id = index + 1;
        let label = &self.records[index];
        if self.mode == Mode::Editor {
            V::text(label).key(id)
        } else {
            // The stylesheet and assistive technology use the same pressed
            // state. A second style wrapper for every entry is redundant.
            V::toggle_button(label, selected, Action::Select(id)).key(id)
        }
    }
}

impl UiApp for Atlas {
    type Action = Action;
    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        match event {
            UiEvent::Action(Start { mode, count }) if (1..=10000).contains(&count) => {
                let revision = self.list_version + 1;
                *self = Self::start(mode, count);
                self.list_version = revision;
            }
            UiEvent::Action(Select(id)) if id <= self.records.len() => {
                self.selected = if self.selected == id { 0 } else { id };
            }
            UiEvent::Action(Move) => self.left = !self.left,
            UiEvent::Action(Open) => self.open = !self.open,
            UiEvent::Input(Edit, value) if self.mode == Mode::Editor => self.records[0] = value,
            UiEvent::Input(Edit, value) => {
                // Each Start installs a new filter. The searchable rows are immutable.
                if self.filter.update(&self.records, 0, value, String::as_str) {
                    self.list_version += 1;
                }
            }
            UiEvent::Input(Range, value) => {
                self.range = ListRange::parse(&value)?;
            }
            _ => return Err("Invalid event".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        self.body_with(&Retained::default())
    }

    fn body_with(&self, retained: &Retained) -> Scene<Action> {
        let editor = self.mode == Mode::Editor;
        let title = if self.open {
            "Preview"
        } else if editor {
            "Notebook"
        } else {
            "Field notes"
        };
        let head = V::column([
            V::heading(title),
            V::text(self.status()).style("status"),
            if editor {
                V::field("Edit first block", &self.records[0], Action::Edit)
            } else {
                V::field("Search entries", self.filter.query(), Action::Edit)
            },
        ])
        .style("head");
        let rail = V::column([
            V::button(if self.open { "Back" } else { "Open" }, Action::Open),
            V::button("Move", Action::Move),
        ])
        .style("rail");
        let count = self.row_count();
        let list = retained.selection("list", self.list_version, self.selected_index());
        let row = |i, selected| self.row(i, selected);
        let rows = if self.mode == Mode::Eager {
            // Keep the large, already mounted column in its own stacking
            // context when a sibling moves or the preview opens.
            list.column(count, row).isolation(true)
        } else {
            list.lazy_list("", 56, count, self.range, Action::Range, row)
        };
        // The preview covers the list without taking part in its scrolling layout.
        let side = if self.left { "atlas-left" } else { "atlas" };
        let page = Page::new("", V::column([head, rail, rows]).style(side));
        if self.open {
            let label = self
                .records
                .get(self.selected.saturating_sub(1))
                .filter(|s| !s.is_empty())
                .map_or("Empty", String::as_str);
            let preview = V::column([V::text(label)]).style("preview");
            page.overlay(V::column([preview]).style(side)).into()
        } else {
            page.into()
        }
    }
}

sloy::export!(Atlas, retained);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_is_over_the_whole_dataset_and_selection_uses_record_ids() {
        let mut atlas = Atlas::start(Mode::Lazy, 10_000);
        for (text, count) in [("2", 3439), ("25", 299), ("257", 20), ("", 10000)] {
            atlas
                .handle(UiEvent::Input(Action::Edit, text.into()))
                .unwrap();
            assert_eq!(atlas.row_count(), count);
        }
        atlas.handle(UiEvent::Action(Action::Select(25))).unwrap();
        atlas.handle(UiEvent::Action(Action::Move)).unwrap();
        atlas.handle(UiEvent::Action(Action::Open)).unwrap();
        assert_eq!(atlas.status(), "Open / 10000 entries / 25 / L");
    }

    #[test]
    fn selection_tracks_the_filtered_position_and_start_resets_it() {
        let mut atlas = Atlas::start(Mode::Lazy, 10_000);
        atlas.handle(UiEvent::Action(Action::Select(25))).unwrap();
        for (text, position) in [
            ("25", Some(0)),
            ("257", None),
            ("25", Some(0)),
            ("", Some(24)),
        ] {
            atlas
                .handle(UiEvent::Input(Action::Edit, text.into()))
                .unwrap();
            assert_eq!(atlas.selected_index(), position);
        }
        let version = atlas.list_version;
        atlas
            .handle(UiEvent::Action(Action::Start {
                mode: Mode::Lazy,
                count: 10_000,
            }))
            .unwrap();
        assert_ne!(atlas.list_version, version);
        assert_eq!(atlas.selected_index(), None);
        assert_eq!(atlas.row_count(), 10_000);
    }

    #[test]
    fn editing_does_not_invalidate_the_other_blocks() {
        let mut atlas = Atlas::start(Mode::Editor, 1000);
        let version = atlas.list_version;
        atlas
            .handle(UiEvent::Input(Action::Edit, "abc".into()))
            .unwrap();
        assert_eq!(atlas.status(), "1000 blocks / abc / R");
        assert_eq!(atlas.records[999], "Block 01000");
        assert_eq!(atlas.row_count(), 999);
        assert_eq!(atlas.list_version, version);
    }
}

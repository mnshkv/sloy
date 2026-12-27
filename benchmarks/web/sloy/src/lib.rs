use serde::{Deserialize, Serialize};
use sloy::{ListRange, Page, Retained, Scene, UiApp, UiEvent, View};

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
    matches: Vec<usize>,
    query: String,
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
            ..Self::default()
        }
    }

    fn row_count(&self) -> usize {
        if self.query.is_empty() {
            self.records.len() - usize::from(self.mode == Mode::Editor)
        } else {
            self.matches.len()
        }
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

    fn row(&self, i: usize) -> V {
        let index = if self.query.is_empty() {
            i + usize::from(self.mode == Mode::Editor)
        } else {
            self.matches[i]
        };
        let id = index + 1;
        let label = &self.records[index];
        if self.mode == Mode::Editor {
            V::text(label).style("entry").key(id)
        } else {
            V::button(label, Action::Select(id))
                .style(if self.selected == id {
                    "selected"
                } else {
                    "entry"
                })
                .key(id)
        }
    }
}

impl UiApp for Atlas {
    type Action = Action;
    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        match event {
            UiEvent::Action(Start { mode, count }) if (1..=10000).contains(&count) => {
                *self = Self::start(mode, count);
            }
            UiEvent::Action(Select(id)) if id <= self.records.len() => {
                self.selected = if self.selected == id { 0 } else { id };
                self.list_version += 1;
            }
            UiEvent::Action(Move) => self.left = !self.left,
            UiEvent::Action(Open) => self.open = !self.open,
            UiEvent::Input(Edit, value) if self.mode == Mode::Editor => self.records[0] = value,
            UiEvent::Input(Edit, value) => {
                if !value.is_empty() {
                    self.matches.clear();
                    self.matches.extend(
                        self.records
                            .iter()
                            .enumerate()
                            .filter(|(_, label)| label.contains(&value))
                            .map(|(index, _)| index),
                    );
                }
                self.query = value;
                self.list_version += 1;
            }
            UiEvent::Input(Range, value) => {
                self.range = ListRange::parse(&value)?;
                self.list_version += 1;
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
                V::field("Search entries", &self.query, Action::Edit)
            },
        ])
        .style("head");
        let rail = V::column([
            V::button(if self.open { "Back" } else { "Open" }, Action::Open),
            V::button("Move", Action::Move),
        ])
        .style("rail");
        let count = self.row_count();
        let rows = retained.view("list", self.list_version, || {
            if self.mode == Mode::Eager {
                V::column((0..count).map(|i| self.row(i)))
            } else {
                V::lazy_list("", 56, count, self.range, Action::Range, |i| self.row(i))
            }
        });
        let mut children = vec![head, rail, rows];
        if self.open {
            let label = self
                .records
                .get(self.selected.saturating_sub(1))
                .filter(|s| !s.is_empty())
                .map_or("Empty", String::as_str);
            children.push(V::column([V::text(label)]).style("preview"));
        }
        Page::new(
            "",
            V::column(children).style(if self.left { "atlas-left" } else { "atlas" }),
        )
        .into()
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

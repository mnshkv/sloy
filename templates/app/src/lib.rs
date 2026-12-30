use serde::{Deserialize, Serialize};
use sloy::{LocalState, Page, Placement, Scene, Stack, State, ToolbarItem, UiApp, UiEvent, View};

#[derive(Default)]
pub struct List {
    items: State<Vec<(String, bool)>>,
    draft: State<String>,
    editing: State<Option<Vec<String>>>,
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Start,
    Draft,
    Add,
    Check(usize),
    Edit,
    Rename(usize),
    Back,
    Save,
}

impl UiApp for List {
    type Action = Action;
    const TRACK_VIEW: bool = true;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        match event {
            UiEvent::Action(Action::Start) => {}
            UiEvent::Input(Action::Draft, text) => {
                self.draft.set(text);
            }
            UiEvent::Action(Action::Add) => {
                let title = self.draft.get().trim();
                if !title.is_empty() {
                    self.items
                        .update(|items| items.push((title.to_owned(), false)));
                    self.draft.set(String::new());
                }
            }
            UiEvent::Toggle(Action::Check(id), checked) => {
                if self.items.get().get(id).ok_or("Нет такого пункта")?.1 != checked
                {
                    self.items.update(|items| items[id].1 = checked);
                }
            }
            UiEvent::Action(Action::Edit) => {
                self.editing.set(Some(
                    self.items
                        .get()
                        .iter()
                        .map(|(name, _)| name.clone())
                        .collect(),
                ));
            }
            UiEvent::Input(Action::Rename(id), value) => {
                self.editing.update(|editing| {
                    let names = editing.as_mut().ok_or("Редактирование завершено")?;
                    *names.get_mut(id).ok_or("Нет такого пункта")? = value;
                    Ok::<_, String>(())
                })?;
            }
            UiEvent::Action(Action::Back) => {
                self.editing.set(None);
            }
            UiEvent::Action(Action::Save) => {
                if let Some(names) = self.editing.update(Option::take) {
                    self.items.update(|items| {
                        for ((title, _), name) in items.iter_mut().zip(names) {
                            *title = name.trim().to_owned();
                        }
                        items.retain(|(title, _)| !title.is_empty());
                    });
                }
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        let list = self.region("items", |app| {
            let mut rows = app
                .items
                .get()
                .iter()
                .enumerate()
                .map(|(id, (text, done))| View::toggle(text, *done, Action::Check(id)).key(id))
                .collect::<Vec<_>>();
            if rows.is_empty() {
                rows.push(View::text("Добавьте первый пункт"));
            }
            View::list(rows)
        });
        let body = View::column([
            self.region("draft", |app| {
                View::submit_field("Новый пункт", app.draft.get(), Action::Draft, Action::Add)
            }),
            list,
        ]);
        let root = Page::new("Мой проект", body).toolbar([
            ToolbarItem::new(Placement::Secondary, "Изменить список", "✎", Action::Edit)
                .disabled(self.select_value(|app| app.items.get().is_empty())),
            ToolbarItem::new(Placement::Compose, "Добавить", "+", Action::Add)
                .disabled(self.select_value(|app| app.draft.get().trim().is_empty())),
        ]);
        let mut stack = Stack::new("list", root, Action::Back);
        if self.select_value(|app| app.editing.get().is_some()) {
            let page = Page::new(
                "Изменить список",
                View::column([
                    View::text("Очистите название, чтобы убрать пункт из списка."),
                    self.region("names", |app| {
                        let names = app.editing.get().as_deref().unwrap_or_default();
                        View::list(names.iter().enumerate().map(|(id, name)| {
                            View::field(format!("Пункт {}", id + 1), name, Action::Rename(id))
                                .key(id)
                        }))
                    }),
                ]),
            )
            .toolbar([ToolbarItem::new(
                Placement::Confirmation,
                "Готово",
                "✓",
                Action::Save,
            )]);
            stack = stack.push("edit", page);
        }
        stack.into()
    }
}

impl LocalState for List {
    type Snapshot = Vec<(String, bool)>;
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.items.revision())
    }
    fn snapshot(&self) -> Self::Snapshot {
        self.items.get().clone()
    }
    fn restore(&mut self, items: Self::Snapshot) -> Result<(), String> {
        self.items.set(items);
        Ok(())
    }
}

sloy::export!(sloy::Local<List>, reactive);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn back_discards_changes_but_done_commits_them() {
        let mut list = List::default();
        list.restore(vec![("Карта".into(), true)]).unwrap();
        for (action, expected) in [(Action::Back, "Карта"), (Action::Save, "Паспорт")] {
            list.handle(UiEvent::Action(Action::Edit)).unwrap();
            list.handle(UiEvent::Input(Action::Rename(0), "Паспорт".into()))
                .unwrap();
            list.handle(UiEvent::Action(action)).unwrap();
            assert_eq!(list.snapshot(), vec![(expected.into(), true)]);
        }
    }
}

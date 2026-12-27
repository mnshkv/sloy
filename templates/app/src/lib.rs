use serde::{Deserialize, Serialize};
use sloy::{LocalState, Page, Placement, Scene, Stack, ToolbarItem, UiApp, UiEvent, View};

#[derive(Default)]
pub struct List {
    items: Vec<(String, bool)>,
    draft: String,
    editing: Option<Vec<String>>,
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

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        match event {
            UiEvent::Action(Action::Start) => {}
            UiEvent::Input(Action::Draft, text) => self.draft = text,
            UiEvent::Action(Action::Add) => {
                if !self.draft.trim().is_empty() {
                    self.items.push((self.draft.trim().to_owned(), false));
                    self.draft.clear();
                }
            }
            UiEvent::Toggle(Action::Check(id), checked) => {
                self.items.get_mut(id).ok_or("Нет такого пункта")?.1 = checked;
            }
            UiEvent::Action(Action::Edit) => {
                self.editing = Some(self.items.iter().map(|(name, _)| name.clone()).collect());
            }
            UiEvent::Input(Action::Rename(id), value) => {
                let names = self.editing.as_mut().ok_or("Редактирование завершено")?;
                *names.get_mut(id).ok_or("Нет такого пункта")? = value;
            }
            UiEvent::Action(Action::Back) => self.editing = None,
            UiEvent::Action(Action::Save) => {
                if let Some(names) = self.editing.take() {
                    for ((title, _), name) in self.items.iter_mut().zip(names) {
                        *title = name.trim().to_owned();
                    }
                    self.items.retain(|(title, _)| !title.is_empty());
                }
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        let mut rows = self
            .items
            .iter()
            .enumerate()
            .map(|(id, (text, done))| View::toggle(text, *done, Action::Check(id)).key(id))
            .collect::<Vec<_>>();
        if rows.is_empty() {
            rows.push(View::text("Добавьте первую вещь в список"));
        }
        let body = View::column([
            View::submit_field("Что взять?", &self.draft, Action::Draft, Action::Add),
            View::list(rows),
        ]);
        let root = Page::new("В дорогу", body).toolbar([
            ToolbarItem::new(Placement::Secondary, "Изменить список", "✎", Action::Edit)
                .disabled(self.items.is_empty()),
            ToolbarItem::new(Placement::Compose, "Добавить", "+", Action::Add)
                .disabled(self.draft.trim().is_empty()),
        ]);
        let mut stack = Stack::new("list", root, Action::Back);
        if let Some(names) = &self.editing {
            let fields = names.iter().enumerate().map(|(id, name)| {
                View::field(format!("Вещь {}", id + 1), name, Action::Rename(id)).key(id)
            });
            let page = Page::new(
                "Изменить список",
                View::column([
                    View::text("Очистите название, чтобы убрать вещь из списка."),
                    View::list(fields),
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
    fn snapshot(&self) -> Self::Snapshot {
        self.items.clone()
    }
    fn restore(&mut self, items: Self::Snapshot) -> Result<(), String> {
        self.items = items;
        Ok(())
    }
}

sloy::export!(sloy::Local<List>);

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

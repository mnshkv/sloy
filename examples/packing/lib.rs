//! All screen and toolbar decisions here use semantic roles. The same scene can
//! be a stack on a phone, two panes on an open Duo, or three on a desktop.
use serde::{Deserialize, Serialize};
use sloy::{
    Column, LocalState, Page, Placement, Scene, Search, Sheet, Split, ToolbarItem as Tool, UiApp,
    UiEvent, View as V,
};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Item {
    id: u32,
    title: String,
    packed: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Bag {
    name: String,
    items: Vec<Item>,
}

#[derive(Default)]
struct NewBag {
    name: String,
    items: String,
    copy: bool,
    keep_checks: bool,
}

pub struct Packing {
    bags: Vec<Bag>,
    revision: u64,
    selected: usize,
    current: Column,
    draft: String,
    search: String,
    pending_only: bool,
    show_sidebar: bool,
    form: Option<NewBag>,
}

impl Default for Packing {
    fn default() -> Self {
        let bags = [
            ("Документы", ["Паспорт", "Билеты", "Страховка"]),
            ("Рюкзак", ["Термос", "Карта троп", "Дождевик"]),
            ("Техника", ["Кабель", "Фотоаппарат", "Внешний аккумулятор"]),
        ]
        .into_iter()
        .map(|(name, items)| Bag {
            name: name.into(),
            items: items
                .into_iter()
                .enumerate()
                .map(|(i, title)| Item {
                    id: i as u32,
                    title: title.into(),
                    packed: i == 1,
                })
                .collect(),
        })
        .collect();
        Self {
            bags,
            revision: 0,
            selected: 0,
            current: Column::Content,
            draft: String::new(),
            search: String::new(),
            pending_only: false,
            show_sidebar: true,
            form: None,
        }
    }
}

#[derive(Serialize, Deserialize, Debug)]
pub enum Action {
    Start,
    Sidebar,
    Back,
    Dismiss,
    Filter(bool),
    Open(usize),
    Query,
    OpenFirst,
    Draft,
    Add,
    Pack(u32),
    ToggleFilter,
    New,
    Name,
    Template,
    KeepChecks,
    Items,
    Cancel,
    Create,
}

impl Packing {
    fn matches(&self) -> impl Iterator<Item = (usize, &Bag)> {
        let fold = |s: &str| s.to_lowercase().replace('ё', "е");
        let query = fold(self.search.trim());
        self.bags.iter().enumerate().filter(move |(_, bag)| {
            query.is_empty()
                || fold(&bag.name).contains(&query)
                || bag
                    .items
                    .iter()
                    .any(|item| fold(&item.title).contains(&query))
        })
    }

    fn open(&mut self, index: usize) {
        if self.selected != index {
            self.draft.clear()
        }
        self.selected = index;
        self.current = Column::Detail;
    }

    fn available(&self, name: &str) -> bool {
        let name = name.trim().to_lowercase();
        !name.is_empty() && !self.bags.iter().any(|bag| bag.name.to_lowercase() == name)
    }

    fn edit_form(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        let form = self.form.as_mut().ok_or("Форма уже закрыта")?;
        match event {
            UiEvent::Action(Cancel | Back | Dismiss) => self.form = None,
            UiEvent::Input(Name, value) => form.name = value,
            UiEvent::Input(Items, value) => form.items = value,
            UiEvent::Input(Template, value) if matches!(value.as_str(), "empty" | "copy") => {
                form.copy = value == "copy"
            }
            UiEvent::Toggle(KeepChecks, keep) => form.keep_checks = keep,
            UiEvent::Action(Create) => {
                let name = form.name.trim().to_owned();
                let mut items = if form.copy {
                    self.bags[self.selected].items.clone()
                } else {
                    Vec::new()
                };
                if !form.keep_checks {
                    for item in &mut items {
                        item.packed = false
                    }
                }
                for title in form.items.lines().map(str::trim).filter(|s| !s.is_empty()) {
                    let id = items
                        .last()
                        .map_or(Some(0), |i| i.id.checked_add(1))
                        .ok_or("Больше нет свободных номеров")?;
                    items.push(Item {
                        id,
                        title: title.to_owned(),
                        packed: false,
                    });
                }
                if !self.available(&name) {
                    return Ok(());
                }
                self.selected = self.bags.len();
                self.bags.push(Bag { name, items });
                self.revision = self.revision.wrapping_add(1);
                self.draft.clear();
                self.search.clear();
                self.current = Column::Detail;
                self.pending_only = false;
                self.form = None;
            }
            _ => return Err("Неизвестное действие формы".into()),
        }
        Ok(())
    }
}

impl UiApp for Packing {
    type Action = Action;
    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        if self.form.is_some() {
            return self.edit_form(event);
        }
        match event {
            UiEvent::Action(Start) => {}
            UiEvent::Action(New) => self.form = Some(NewBag::default()),
            UiEvent::Action(Sidebar) => {
                self.current = Column::Sidebar;
                self.show_sidebar = !self.show_sidebar;
            }
            UiEvent::Action(Back) => {
                self.current = match self.current {
                    Column::Detail | Column::Sidebar => Column::Content,
                    Column::Content => Column::Sidebar,
                }
            }
            UiEvent::Action(Dismiss) => self.current = Column::Content,
            UiEvent::Action(Filter(only)) => {
                self.pending_only = only;
                self.current = Column::Content;
            }
            UiEvent::Action(Open(index)) if index < self.bags.len() => self.open(index),
            UiEvent::Input(Query, text) => self.search = text,
            UiEvent::Action(OpenFirst) => {
                let first = self.matches().next().map(|(index, _)| index);
                if let Some(index) = first {
                    self.open(index);
                }
            }
            UiEvent::Action(ToggleFilter) => self.pending_only = !self.pending_only,
            UiEvent::Input(Draft, value) => self.draft = value,
            UiEvent::Action(Add) => {
                let title = self.draft.trim();
                if !title.is_empty() {
                    let bag = &mut self.bags[self.selected];
                    let id = bag
                        .items
                        .last()
                        .map_or(Some(0), |i| i.id.checked_add(1))
                        .ok_or("Больше нет свободных номеров")?;
                    bag.items.push(Item {
                        id,
                        title: title.into(),
                        packed: false,
                    });
                    self.revision = self.revision.wrapping_add(1);
                    self.draft.clear();
                }
            }
            UiEvent::Toggle(Pack(id), packed) => {
                let item = self.bags[self.selected]
                    .items
                    .iter_mut()
                    .find(|i| i.id == id)
                    .ok_or("Предмет не найден")?;
                if item.packed != packed {
                    item.packed = packed;
                    self.revision = self.revision.wrapping_add(1);
                }
            }
            _ => return Err("Неизвестная команда".into()),
        }
        Ok(())
    }
    fn body(&self) -> Scene<Action> {
        self.body_with(&sloy::Retained::default())
    }
    fn body_with(&self, retained: &sloy::Retained) -> Scene<Action> {
        use Action::*;
        use Placement::*;
        let bag = &self.bags[self.selected];
        let sidebar = Page::new(
            "Списки",
            V::list([
                V::navigation_link("Все вещи", !self.pending_only, Filter(false)),
                V::navigation_link("Осталось собрать", self.pending_only, Filter(true)),
            ]),
        );
        let bags = retained.view(
            "bags",
            format!("{}:{}:{}", self.revision, self.selected, self.search),
            || {
                let mut bags: Vec<_> = self
                    .matches()
                    .map(|(idx, b)| {
                        let done = b.items.iter().filter(|i| i.packed).count();
                        V::navigation_link(
                            format!("{} · {}/{}", b.name, done, b.items.len()),
                            self.selected == idx,
                            Open(idx),
                        )
                        .key(idx)
                    })
                    .collect();
                if bags.is_empty() {
                    bags.push(V::text("Нет подходящих списков"));
                }
                V::list(bags)
            },
        );
        let content = Page::new(
            "В дорогу",
            V::column([
                bags,
                V::text(if self.pending_only {
                    "Показаны только несобранные вещи"
                } else {
                    "Показаны все вещи"
                }),
            ]),
        )
        .searchable(Search::new("Поиск по спискам и вещам", &self.search, Query).submit(OpenFirst))
        .toolbar([
            Tool::new(Navigation, "Списки", "☰", Sidebar),
            Tool::new(Compose, "Новый список", "+", New),
        ]);
        let list = retained.view(
            "items",
            format!("{}:{}:{}", self.revision, self.selected, self.pending_only),
            || {
                let pending = bag.items.iter().filter(|i| !i.packed).count();
                let mut items = bag
                    .items
                    .iter()
                    .filter(|i| !self.pending_only || !i.packed)
                    .map(|item| V::toggle(&item.title, item.packed, Pack(item.id)).key(item.id))
                    .collect::<Vec<_>>();
                if items.is_empty() {
                    items.push(V::text("Всё собрано"))
                }
                let heading = format!("Осталось собрать · {pending}");
                // A large bag of short checkboxes can share the page's scroll area.
                // Long custom labels keep natural wrapping and variable heights.
                let list = if items.len() >= 64
                    && bag
                        .items
                        .iter()
                        .all(|item| item.title.chars().count() <= 24)
                {
                    V::windowed_list(heading, 56, items)
                } else {
                    V::section(heading, items)
                };
                list.key(self.selected)
            },
        );
        let detail = Page::new(
            &bag.name,
            V::column([
                list,
                V::submit_field("Добавить вещь", &self.draft, Draft, Add),
            ]),
        )
        .toolbar([
            Tool::new(Navigation, "К разделам", "‹", Back).collapsed_only(),
            Tool::new(
                Primary,
                if self.pending_only {
                    "Показать все"
                } else {
                    "Скрыть собранное"
                },
                if self.pending_only { "◉" } else { "◎" },
                ToggleFilter,
            ),
            Tool::new(Compose, "Добавить", "+", Add).disabled(self.draft.trim().is_empty()),
        ]);
        let scene: Scene<_> = Split {
            sidebar,
            content,
            detail,
            current: self.current,
            show_sidebar: self.show_sidebar,
            back: Back,
            dismiss: Dismiss,
        }
        .into();
        let Some(form) = self.form.as_ref() else {
            return scene;
        };
        let valid = self.available(&form.name);
        let mut fields = vec![
            V::field("Название", &form.name, Name),
            V::picker(
                "Начать с",
                if form.copy { "copy" } else { "empty" },
                [
                    ("empty", "Пустого списка".to_owned()),
                    ("copy", format!("Копии «{}»", bag.name)),
                ],
                Template,
            ),
        ];
        if form.copy {
            fields.push(V::switch("Сохранить отметки", form.keep_checks, KeepChecks))
        }
        let mut body = vec![
            V::list(fields),
            V::text_editor("Вещи, по одной в строке", &form.items, Items),
        ];
        if !valid && !form.name.trim().is_empty() {
            body.push(V::text("Такой список уже есть. Выберите другое название."))
        }
        let mut sheet = Sheet::new("new-bag", "Новый список", V::column(body), Cancel, Create)
            .labels("Отмена", "Создать")
            .disabled(!valid)
            .autofocus();
        if !form.name.trim().is_empty() || !form.items.trim().is_empty() {
            sheet = sheet.confirm_discard("Название и вещи из нового списка будут потеряны.");
        }
        scene.sheet(sheet)
    }
}

// Only domain data is persisted. A new launch starts in the list and never
// restores the keyboard, unfinished input or a modal.
impl LocalState for Packing {
    type Snapshot = Vec<Bag>;
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.revision)
    }
    fn snapshot(&self) -> Vec<Bag> {
        self.bags.clone()
    }
    fn restore(&mut self, bags: Vec<Bag>) -> Result<(), String> {
        if bags.is_empty()
            || bags
                .iter()
                .any(|b| b.items.windows(2).any(|p| p[0].id >= p[1].id))
        {
            return Err("Проверьте сохранённые списки".into());
        }
        self.bags = bags;
        self.revision = self.revision.wrapping_add(1);
        self.selected = 0;
        self.form = None;
        self.search.clear();
        self.draft.clear();
        self.current = Column::Content;
        self.pending_only = false;
        self.show_sidebar = true;
        Ok(())
    }
}

sloy::export!(sloy::Local<Packing>, retained);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn searching_preserves_identity_and_ignores_empty_result_submission() {
        use Action::*;
        let mut app = Packing::default();
        app.handle(UiEvent::Input(Query, "  ДОЖДЕВИК ".into()))
            .unwrap();
        assert_eq!(app.matches().count(), 1);
        assert_eq!(app.current, Column::Content);
        app.handle(UiEvent::Action(OpenFirst)).unwrap();
        assert_eq!(app.selected, 1);
        assert_eq!(app.current, Column::Detail);
        app.handle(UiEvent::Action(Back)).unwrap();
        app.handle(UiEvent::Input(Query, "нет такой вещи".into()))
            .unwrap();
        app.handle(UiEvent::Action(OpenFirst)).unwrap();
        assert_eq!(app.current, Column::Content);
        app.restore(app.snapshot()).unwrap();
        assert_eq!(app.matches().count(), 3);
    }
    #[test]
    fn sheet_commits_once_and_excludes_transient_state() {
        use Action::*;
        let mut app = Packing::default();
        app.handle(UiEvent::Action(New)).unwrap();
        app.handle(UiEvent::Input(Name, " ДОКУМЕНТЫ ".into()))
            .unwrap();
        app.handle(UiEvent::Action(Create)).unwrap();
        assert_eq!(app.snapshot().len(), 3);
        app.handle(UiEvent::Action(Cancel)).unwrap();
        assert!(app.form.is_none());
        app.handle(UiEvent::Action(New)).unwrap();
        app.handle(UiEvent::Input(Name, " Поход ".into())).unwrap();
        app.handle(UiEvent::Input(Template, "copy".into())).unwrap();
        app.handle(UiEvent::Input(Items, "Палатка\n\n Вода".into()))
            .unwrap();
        assert_eq!(app.snapshot().len(), 3);
        app.handle(UiEvent::Action(Create)).unwrap();
        let bag = &app.bags[app.selected];
        assert_eq!(bag.name, "Поход");
        assert_eq!(bag.items.len(), 5);
        assert_eq!(bag.items[4].title, "Вода");
        assert!(bag.items.iter().all(|i| !i.packed));
        assert!(app.bags[0].items[1].packed);
        assert_eq!(app.current, Column::Detail);
        assert!(app.form.is_none());
    }
    #[test]
    fn checkpoint_does_not_include_draft_or_selection() {
        let mut app = Packing::default();
        app.handle(UiEvent::Action(Action::Open(1))).unwrap();
        app.handle(UiEvent::Input(Action::Draft, "  Ключи  ".into()))
            .unwrap();
        app.handle(UiEvent::Action(Action::Add)).unwrap();
        app.handle(UiEvent::Toggle(Action::Pack(3), true)).unwrap();
        app.handle(UiEvent::Input(Action::Draft, "Черновик".into()))
            .unwrap();
        let mut restored = Packing::default();
        restored.restore(app.snapshot()).unwrap();
        assert!(restored.draft.is_empty());
        assert_eq!(restored.current, Column::Content);
        assert_eq!(restored.bags[1].items[3].title, "Ключи");
        assert!(restored.bags[1].items[3].packed);
    }
}

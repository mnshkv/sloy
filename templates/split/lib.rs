use serde::{Deserialize, Serialize};
use sloy::{
    Column, LocalState, Page, Placement, Scene, Search, Split, State, ToolbarItem, UiApp, UiEvent,
    View,
};

const SECTIONS: [&str; 3] = ["Первый раздел", "Второй раздел", "Третий раздел"];

pub struct Model {
    current: State<Column>,
    sidebar: State<bool>,
    selected: State<usize>,
    favorites: State<[bool; SECTIONS.len()]>,
    filtered: State<bool>,
    query: State<String>,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            current: State::new(Column::Content),
            sidebar: State::new(true),
            selected: State::default(),
            favorites: State::default(),
            filtered: State::default(),
            query: State::default(),
        }
    }
}

#[derive(Deserialize, Serialize)]
pub enum Action {
    Start,
    Back,
    Sidebar,
    Dismiss,
    Filter(bool),
    Query,
    First,
    Open(usize),
    Favorite(usize),
}

impl Model {
    fn matches(&self) -> impl Iterator<Item = usize> + '_ {
        let query = self.query.get().trim().to_lowercase();
        (0..SECTIONS.len()).filter(move |&i| {
            (!*self.filtered.get() || self.favorites.get()[i])
                && SECTIONS[i].to_lowercase().contains(&query)
        })
    }

    fn sections(&self) -> View<Action> {
        let mut rows = self
            .matches()
            .map(|i| {
                View::destination(
                    SECTIONS[i],
                    "",
                    if self.favorites.get()[i] {
                        "★"
                    } else {
                        "☆"
                    },
                    *self.selected.get() == i,
                    Action::Open(i),
                )
                .key(i)
            })
            .peekable();
        if rows.peek().is_none() {
            return View::text("Нет подходящих разделов");
        }
        View::list(rows)
    }
}

impl UiApp for Model {
    type Action = Action;
    const TRACK_VIEW: bool = true;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        match event {
            UiEvent::Action(Start) => {}
            UiEvent::Action(Back) => {
                self.current.set(match self.current.get() {
                    Column::Content => Column::Sidebar,
                    _ => Column::Content,
                });
            }
            UiEvent::Action(Sidebar) => {
                self.sidebar.update(|shown| *shown = !*shown);
                self.current.set(Column::Sidebar);
            }
            UiEvent::Action(Dismiss) => {
                self.current.set(Column::Content);
            }
            UiEvent::Action(Filter(only_favorites)) => {
                self.filtered.set(only_favorites);
                self.query.set(String::new());
                self.current.set(Column::Content);
            }
            UiEvent::Input(Query, text) => {
                self.query.set(text);
            }
            UiEvent::Action(First) => {
                let first = self.matches().next();
                if let Some(i) = first {
                    self.selected.set(i);
                    self.current.set(Column::Detail);
                }
            }
            UiEvent::Action(Open(i)) if i < SECTIONS.len() => {
                self.selected.set(i);
                self.current.set(Column::Detail);
            }
            UiEvent::Toggle(Favorite(i), on) if i < SECTIONS.len() => {
                if self.favorites.get()[i] != on {
                    self.favorites.update(|flags| flags[i] = on);
                }
            }
            _ => return Err("Неизвестное действие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        use Action::*;
        let filtered = *self.filtered.get();
        let sidebar = Page::new(
            "Мой проект",
            View::list([
                View::navigation_link("Все разделы", !filtered, Filter(false)),
                View::navigation_link("Избранное", filtered, Filter(true)),
            ]),
        );
        let content = Page::new(
            if filtered {
                "Избранное"
            } else {
                "Разделы"
            },
            self.region("sections", Self::sections),
        )
        .toolbar([ToolbarItem::new(
            Placement::Navigation,
            "Группы",
            "☰",
            Sidebar,
        )]);
        let content = self.search_region("query", content, |app| {
            Search::new("Поиск", app.query.get(), Query).submit(First)
        });
        let i = *self.selected.get();
        let detail = Page::new(
            SECTIONS[i],
            self.select_region(
                "favorite",
                move |app| app.favorites.get()[i],
                move |_, &on| View::list([View::switch("В избранном", on, Favorite(i))]),
            ),
        )
        .toolbar([ToolbarItem::new(Placement::Navigation, "Назад", "‹", Back).collapsed_only()]);
        Split {
            sidebar,
            content,
            detail,
            current: *self.current.get(),
            show_sidebar: *self.sidebar.get(),
            back: Back,
            dismiss: Dismiss,
        }
        .into()
    }
}

// Only favorites survive a restart. Selection, navigation and search are transient.
impl LocalState for Model {
    type Snapshot = [bool; SECTIONS.len()];
    fn snapshot(&self) -> Self::Snapshot {
        *self.favorites.get()
    }
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.favorites.revision())
    }
    fn restore(&mut self, flags: Self::Snapshot) -> Result<(), String> {
        self.favorites.set(flags);
        Ok(())
    }
}

sloy::export!(sloy::Local<Model>, reactive);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn search_opens_first_match_without_persisting_the_query() {
        let mut model = Model::default();
        model
            .handle(UiEvent::Input(Action::Query, "втор".into()))
            .unwrap();
        model.handle(UiEvent::Action(Action::First)).unwrap();
        assert_eq!(*model.selected.get(), 1);
        model
            .handle(UiEvent::Toggle(Action::Favorite(1), true))
            .unwrap();
        let mut restored = Model::default();
        restored.restore(model.snapshot()).unwrap();
        assert_eq!(restored.matches().count(), 3);
        restored
            .handle(UiEvent::Action(Action::Filter(true)))
            .unwrap();
        assert_eq!(restored.matches().collect::<Vec<_>>(), [1]);
        assert!(restored.handle(UiEvent::Action(Action::Open(3))).is_err());
    }
}

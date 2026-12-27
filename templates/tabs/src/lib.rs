//! A self-contained data app. Replace sessions.json with an HTTP endpoint.
use sloy::prelude::*;
use std::collections::BTreeSet;

mod screens;
mod settings;

#[derive(Clone, Serialize, Deserialize)]
pub struct Session {
    id: u32,
    time: String,
    title: String,
    room: String,
    speaker: String,
    description: String,
}

#[derive(Default, Clone, Copy, Deserialize, Serialize, PartialEq)]
pub enum Section {
    #[default]
    Agenda,
    Saved,
    Settings,
}

#[derive(PartialEq)]
enum Route {
    List,
    Session(u32),
}

pub enum Status {
    Loading,
    Ready,
    Failed(String),
}

#[derive(Serialize, Deserialize)]
pub enum Record {
    Schedule(Vec<Session>),
    Saved(u32),
    Preferences(settings::Preferences),
}

#[derive(Serialize, Deserialize)]
pub enum Action {
    Select(Section),
    Open(u32),
    Back,
    Save(u32),
    Search,
    ApplySearch,
    Window(Section),
    Refresh,
    Settings(settings::Action),
    // Results are generated inside Rust. They cannot be dispatched by the UI.
    #[serde(skip)]
    Loaded(Result<Vec<Session>, HttpError>),
}

/// Keep indices, not copies of the sessions. Scrolling only moves a window.
#[derive(Default)]
struct Results {
    positions: State<Vec<usize>>,
    range: State<ListRange>,
}

pub struct Model {
    section: Section,
    agenda: Navigation<Route>,
    saved: Navigation<Route>,
    sessions: State<Vec<Session>>,
    favorites: State<BTreeSet<u32>>,
    query: String,
    filter: State<String>,
    matches: Results,
    bookmarks: Results,
    online: bool,
    status: Status,
    preferences: settings::Preferences,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            section: Section::Agenda,
            agenda: Navigation::new(Route::List),
            saved: Navigation::new(Route::List),
            sessions: State::default(),
            favorites: State::default(),
            query: String::new(),
            filter: State::default(),
            matches: Results::default(),
            bookmarks: Results::default(),
            online: true,
            status: Status::Ready,
            preferences: settings::Preferences::default(),
        }
    }
}

impl Model {
    fn load(&mut self, cx: &mut Context<Self>) {
        self.status = Status::Loading;
        cx.request_json(
            "schedule",
            Request::get("./sessions.json").timeout(Duration::from_secs(8)),
            Action::Loaded,
        );
    }
    fn path(&mut self) -> &mut Navigation<Route> {
        if self.section == Section::Saved {
            &mut self.saved
        } else {
            &mut self.agenda
        }
    }
    fn filter_sessions(&mut self) {
        let query = self.filter.get();
        let matches = self
            .sessions
            .get()
            .iter()
            .enumerate()
            .filter(|(_, s)| {
                query.is_empty()
                    || [&s.title, &s.speaker, &s.room]
                        .iter()
                        .any(|part| part.to_lowercase().contains(query))
            })
            .map(|(index, _)| index)
            .collect();
        self.matches.positions.set(matches);
    }
    fn filter_saved(&mut self) {
        let favorites = self.favorites.get();
        let bookmarks = self
            .sessions
            .get()
            .iter()
            .enumerate()
            .filter(|(_, s)| favorites.contains(&s.id))
            .map(|(index, _)| index)
            .collect();
        self.bookmarks.positions.set(bookmarks);
    }
    fn toggle(&mut self, id: u32, cx: &mut Context<Self>) {
        self.favorites.update(|saved| {
            if saved.remove(&id) {
                cx.records.remove(id);
                cx.toast("Удалено из плана");
            } else {
                saved.insert(id);
                cx.records.put(id, Record::Saved(id));
                cx.toast("Добавлено в план");
            }
        });
        self.filter_saved();
    }
}

impl Application for Model {
    type Action = Action;
    type Record = Record;

    fn start(&mut self, rows: Records<Record>, cx: &mut Context<Self>) -> AppResult {
        self.online = cx.environment().online;
        for (_, record) in rows {
            match record {
                Record::Schedule(sessions) => self.sessions.update(|list| *list = sessions),
                Record::Saved(id) => {
                    self.favorites.update(|set| set.insert(id));
                }
                Record::Preferences(value) => self.preferences = value,
            }
        }
        self.filter_sessions();
        self.filter_saved();
        // Local data is already usable during a background refresh.
        if self.sessions.get().is_empty() || (self.preferences.refresh && self.online) {
            self.load(cx);
        }
        Ok(())
    }

    fn environment_changed(&mut self, previous: Environment, cx: &mut Context<Self>) -> AppResult {
        let env = cx.environment();
        self.online = env.online;
        if env.visible && env.online && self.preferences.refresh && !cx.pending("schedule") {
            self.load(cx);
        } else if env.online == previous.online {
            cx.preserve_scene();
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        use Action::*;
        use UiEvent::{Action as Tap, Input};
        match event {
            Tap(Select(section)) => self.section = section,
            Tap(Open(id)) => self.path().push(Route::Session(id)),
            Tap(Back) => {
                self.path().back();
            }
            Tap(Save(id)) => self.toggle(id, cx),
            Input(Search, text) => {
                self.query = text;
                cx.after("filter", Duration::from_millis(140), ApplySearch);
                cx.preserve_scene();
            }
            Tap(ApplySearch) => {
                cx.cancel("filter");
                if self.filter.set(self.query.trim().to_lowercase()) {
                    self.matches.range.set(ListRange::default());
                    self.filter_sessions();
                }
            }
            Input(Window(section), payload) => {
                let range = ListRange::parse(&payload)?;
                match section {
                    Section::Agenda => self.matches.range.set(range),
                    Section::Saved => self.bookmarks.range.set(range),
                    Section::Settings => false,
                };
            }
            Tap(Refresh) => self.load(cx),
            Tap(Loaded(Ok(rows))) => {
                let mut ids = BTreeSet::new();
                if rows
                    .iter()
                    .all(|item| ids.insert(item.id) && !item.title.trim().is_empty())
                {
                    cx.records.put("schedule", Record::Schedule(rows.clone()));
                    self.sessions.update(|items| *items = rows);
                    self.filter_sessions();
                    self.filter_saved();
                    self.status = Status::Ready;
                } else {
                    self.status = Status::Failed("Проверьте названия и номера событий".into());
                }
            }
            Tap(Loaded(Err(error))) => {
                self.status = Status::Failed(match error {
                    HttpError::Status(code) => format!("Сервер вернул ошибку {code}"),
                    HttpError::Timeout => "Сервер долго не отвечает".into(),
                    HttpError::Network => "Нет связи с сервером".into(),
                    _ => "Не удалось прочитать расписание".into(),
                });
            }
            other => {
                if let Some(event) = other.filter_map(|a| match a {
                    Settings(m) => Some(m),
                    _ => None,
                }) {
                    self.preferences.update(event);
                    cx.records
                        .put("preferences", Record::Preferences(self.preferences));
                }
            }
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        screens::view(self)
    }
}

sloy::app!(Model);

#[cfg(test)]
mod tests;

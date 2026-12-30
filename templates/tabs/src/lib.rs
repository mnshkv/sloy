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

#[derive(PartialEq)]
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
    Share(u32),
    KeepAwake,
    Copy,
    CloseShare,
    Search,
    ApplySearch,
    ClearSearch,
    Window(Section),
    Refresh,
    Settings(settings::Action),
    // Results are generated inside Rust. They cannot be dispatched by the UI.
    #[serde(skip)]
    Loaded(Result<Vec<Session>, HttpError>),
    #[serde(skip)]
    Shared(String, PlatformResult),
    #[serde(skip)]
    Copied(PlatformResult),
    #[serde(skip)]
    BadgeChanged(PlatformResult),
    #[serde(skip)]
    ScreenReleased(PlatformResult),
}

/// Keep indices, not copies of the sessions. Scrolling only moves a window.
#[derive(Default)]
struct Results {
    positions: State<Vec<usize>>,
    range: State<ListRange>,
}

#[derive(PartialEq)]
struct ShareFallback {
    text: String,
    manual_copy: bool,
}

pub struct Model {
    section: State<Section>,
    agenda: State<Navigation<Route>>,
    saved: State<Navigation<Route>>,
    sessions: State<Vec<Session>>,
    favorites: State<BTreeSet<u32>>,
    query: State<String>,
    filter: State<String>,
    matches: Results,
    bookmarks: Results,
    online: State<bool>,
    status: State<Status>,
    preferences: State<settings::Preferences>,
    share_fallback: State<Option<ShareFallback>>,
    keep_awake: State<bool>,
}

impl Default for Model {
    fn default() -> Self {
        Self {
            section: State::default(),
            agenda: State::new(Navigation::new(Route::List)),
            saved: State::new(Navigation::new(Route::List)),
            sessions: State::default(),
            favorites: State::default(),
            query: State::default(),
            filter: State::default(),
            matches: Results::default(),
            bookmarks: Results::default(),
            online: State::new(true),
            status: State::new(Status::Ready),
            preferences: State::default(),
            share_fallback: State::default(),
            keep_awake: State::default(),
        }
    }
}

impl Model {
    fn badge(&self, cx: &mut Context<Self>) {
        let count = if self.preferences.get().badge {
            self.bookmarks.positions.get().len() as u32
        } else {
            0
        };
        cx.set_badge("app-badge", count, Action::BadgeChanged);
    }
    fn load(&mut self, cx: &mut Context<Self>) {
        self.status.set(Status::Loading);
        cx.request_json(
            "schedule",
            Request::get("./sessions.json").timeout(Duration::from_secs(8)),
            Action::Loaded,
        );
    }
    fn path(&mut self) -> &mut State<Navigation<Route>> {
        if *self.section.get() == Section::Saved {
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
    const TRACK_VIEW: bool = true;

    fn start(&mut self, rows: Records<Record>, cx: &mut Context<Self>) -> AppResult {
        self.online.set(cx.environment().online);
        for (_, record) in rows {
            match record {
                Record::Schedule(sessions) => self.sessions.update(|list| *list = sessions),
                Record::Saved(id) => {
                    self.favorites.update(|set| set.insert(id));
                }
                Record::Preferences(value) => {
                    self.preferences.set(value);
                }
            }
        }
        self.filter_sessions();
        self.filter_saved();
        if self.preferences.get().badge {
            self.badge(cx);
        }
        // Local data is already usable during a background refresh.
        if self.sessions.get().is_empty() || (self.preferences.get().refresh && *self.online.get())
        {
            self.load(cx);
        }
        Ok(())
    }

    fn environment_changed(&mut self, previous: Environment, cx: &mut Context<Self>) -> AppResult {
        let env = cx.environment();
        self.online.set(env.online);
        if env.visible && env.online && self.preferences.get().refresh && !cx.pending("schedule") {
            self.load(cx);
        } else if env.online == previous.online {
            cx.preserve_scene();
        }
        Ok(())
    }

    fn update(&mut self, event: UiEvent<Action>, cx: &mut Context<Self>) -> AppResult {
        use Action::*;
        use UiEvent::{Action as Tap, Input};
        let previous_badge = (
            self.preferences.get().badge,
            self.bookmarks.positions.get().len(),
        );
        if matches!(event, Tap(Back | Select(_) | Open(_))) {
            if cx.pending("share") {
                cx.cancel("share");
            }
            if *self.keep_awake.get() {
                self.keep_awake.set(false);
                cx.cancel("reading");
            }
        }
        match event {
            Tap(Select(section)) => {
                self.section.set(section);
            }
            Tap(Open(id)) => self.path().update(|path| path.push(Route::Session(id))),
            Tap(Back) => {
                self.path().update(Navigation::back);
            }
            Tap(Save(id)) => self.toggle(id, cx),
            UiEvent::Toggle(KeepAwake, enabled) => {
                if enabled
                    && (*self.section.get() == Section::Settings
                        || !matches!(self.path().get().current(), Route::Session(_)))
                {
                    return Ok(());
                }
                self.keep_awake.set(enabled);
                if enabled {
                    cx.keep_screen_awake("reading", ScreenReleased);
                } else {
                    cx.cancel("reading");
                }
            }
            Tap(ScreenReleased(result)) => {
                self.keep_awake.set(false);
                if result.is_err() {
                    cx.toast("Система не разрешила оставить экран включённым");
                }
            }
            Tap(Share(id)) => {
                if let Some(session) = self.sessions.get().iter().find(|s| s.id == id) {
                    let text = format!(
                        "{}\n{} · {} · {}",
                        session.title, session.time, session.room, session.speaker
                    );
                    let content = ShareContent::new(&text).title(&session.title);
                    cx.share("share", content, move |result| Shared(text, result));
                }
                cx.preserve_scene();
            }
            Tap(Shared(_, Ok(()) | Err(PlatformError::Cancelled))) => cx.preserve_scene(),
            Tap(Shared(text, Err(_))) => {
                self.share_fallback.set(Some(ShareFallback {
                    text,
                    manual_copy: false,
                }));
            }
            Tap(Copy) => {
                if let Some(fallback) = self.share_fallback.get() {
                    cx.copy_text("copy", &fallback.text, Copied);
                }
                cx.preserve_scene();
            }
            Tap(Copied(Ok(()))) => {
                self.share_fallback.set(None);
                cx.toast("Скопировано");
            }
            Tap(Copied(Err(_))) => {
                self.share_fallback.update(|current| {
                    if let Some(fallback) = current {
                        fallback.manual_copy = true;
                    }
                });
            }
            Tap(CloseShare) => {
                self.share_fallback.set(None);
                cx.cancel("copy");
            }
            Tap(BadgeChanged(result)) => {
                if result.is_err() {
                    if self.preferences.get().badge {
                        self.preferences.update(|prefs| prefs.badge = false);
                        cx.records
                            .put("preferences", Record::Preferences(*self.preferences.get()));
                    }
                    cx.toast("Системный счётчик недоступен");
                } else {
                    cx.preserve_scene();
                }
                return Ok(());
            }
            Input(Search, text) => {
                self.query.set(text);
                cx.after("filter", Duration::from_millis(140), ApplySearch);
                // The native field already displays this edit. The next
                // projection (including a refresh) will echo the latest query.
                cx.preserve_scene();
            }
            Tap(action @ (ClearSearch | ApplySearch)) => {
                if matches!(action, ClearSearch) {
                    self.query.set(String::new());
                }
                cx.cancel("filter");
                if self.filter.set(self.query.get().trim().to_lowercase()) {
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
                    if *self.keep_awake.get()
                        && let Route::Session(id) = self.path().get().current()
                        && !rows.iter().any(|row| row.id == *id)
                    {
                        self.keep_awake.set(false);
                        cx.cancel("reading");
                    }
                    cx.records.put("schedule", Record::Schedule(rows.clone()));
                    self.sessions.update(|items| *items = rows);
                    self.filter_sessions();
                    self.filter_saved();
                    self.status.set(Status::Ready);
                } else {
                    self.status
                        .set(Status::Failed("Проверьте названия и номера событий".into()));
                }
            }
            Tap(Loaded(Err(error))) => {
                self.status.set(Status::Failed(match error {
                    HttpError::Status(code) => format!("Сервер вернул ошибку {code}"),
                    HttpError::Timeout => "Сервер долго не отвечает".into(),
                    HttpError::Network => "Нет связи с сервером".into(),
                    _ => "Не удалось прочитать расписание".into(),
                }));
            }
            other => {
                if let Some(event) = other.filter_map(|a| match a {
                    Settings(m) => Some(m),
                    _ => None,
                }) {
                    self.preferences.update(|prefs| prefs.update(event));
                    cx.records
                        .put("preferences", Record::Preferences(*self.preferences.get()));
                }
            }
        }
        if self.preferences.get().badge != previous_badge.0
            || (self.preferences.get().badge
                && previous_badge.1 != self.bookmarks.positions.get().len())
        {
            self.badge(cx);
        }
        Ok(())
    }

    fn view(&self) -> Scene<Action> {
        let scene = screens::view(self);
        match self.share_fallback.get() {
            Some(fallback) => {
                let title = if fallback.manual_copy {
                    "Выделите текст и скопируйте вручную"
                } else {
                    "Поделиться текстом"
                };
                scene.alert(
                    Alert::new("share", title, &fallback.text, Action::CloseShare)
                        .confirm("Скопировать", Action::Copy),
                )
            }
            None => scene,
        }
    }
}

sloy::app!(Model);

#[cfg(test)]
mod tests;

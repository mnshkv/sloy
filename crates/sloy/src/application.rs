//! Application state and effects. Rust owns the callbacks and data. The host
//! receives only serializable commands, never source code or arbitrary callbacks.
use crate::wire_out::{Wire, Writer, k};
use crate::{
    App, Changes, Records, Retained, Scene, UiEvent, View, retained::RetainedApp, state::root,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{collections::BTreeMap, time::Duration};

mod platform;
pub use platform::{
    PhotoResult, PhotoSource, PickedPhoto, PlatformError, PlatformRequest, PlatformResult,
    ShareContent,
};
pub mod testing;

pub type AppResult = Result<(), String>;

/// One model per mounted app. Keep state in this model or its child components.
/// Returning an error discards the event's writes and commands. It does not
/// roll back changes you made to your own fields.
pub trait Application: Default + 'static {
    type Action: DeserializeOwned + Serialize;
    /// Values kept on this device. Use `()` for apps without persistent data.
    type Record: DeserializeOwned + Serialize;

    /// Opt into dependency tracking for the whole scene on supporting hosts.
    /// Read changing inputs through State in view (including navigation and
    /// action payloads), or call Context::invalidate_view after plain writes.
    /// The default keeps applications with ordinary Rust fields working.
    const TRACK_VIEW: bool = false;

    /// Select a small value for scene metadata such as a page title or tab
    /// indicator. With TRACK_VIEW, only a change to the selected result
    /// invalidates the root. Read State through the current model and keep
    /// the selector pure. In components and untracked views this reads normally.
    fn select_value<T: Clone + PartialEq + 'static>(
        &self,
        read: impl Fn(&Self) -> T + 'static,
    ) -> T {
        root::select_value::<Self, Self::Action, T>(self, read)
    }

    /// A keyed part of the scene that can redraw without calling view.
    /// Pass a method or a closure reading the current model through its
    /// argument. Capture only stable inputs, such as a row id. Nested regions
    /// belong to their enclosing component. Use a unique id across the scene.
    fn region(
        &self,
        id: impl ToString,
        draw: impl Fn(&Self) -> View<Self::Action> + 'static,
    ) -> View<Self::Action> {
        root::region(self, id.to_string(), draw)
    }

    /// Bind a page's search independently of view. Use once per page, at
    /// the root, with a unique region id. Other hosts use Page::searchable.
    fn search_region(
        &self,
        id: impl ToString,
        page: crate::Page<Self::Action>,
        build: impl Fn(&Self) -> crate::Search<Self::Action> + 'static,
    ) -> crate::Page<Self::Action> {
        root::search_region(self, id.to_string(), page, build)
    }

    /// A region that only rebuilds when its selected value or a State read
    /// by the builder changes. Read the current model through the arguments.
    /// On a new parent projection both closures run again so captured inputs
    /// (including action payloads) are always current.
    fn select_region<T: PartialEq + 'static>(
        &self,
        id: impl ToString,
        read: impl Fn(&Self) -> T + 'static,
        build: impl Fn(&Self, &T) -> View<Self::Action> + 'static,
    ) -> View<Self::Action> {
        root::select_region(self, id.to_string(), read, build)
    }

    /// Called once on both first run and restore, before the first view.
    fn start(&mut self, _rows: Records<Self::Record>, _cx: &mut Context<Self>) -> AppResult {
        Ok(())
    }
    fn update(&mut self, event: UiEvent<Self::Action>, cx: &mut Context<Self>) -> AppResult;
    fn view(&self) -> Scene<Self::Action>;
    fn view_with(&self, _retained: &Retained) -> Scene<Self::Action> {
        self.view()
    }
    /// Visibility or connectivity changed. Inspect the new state in `cx`.
    fn environment_changed(&mut self, _previous: Environment, cx: &mut Context<Self>) -> AppResult {
        cx.preserve_scene();
        Ok(())
    }
    fn loaded(
        &mut self,
        _collection: String,
        _rows: Records<Self::Record>,
        _cx: &mut Context<Self>,
    ) -> AppResult {
        Err("Unexpected collection".into())
    }
    fn matches(
        &mut self,
        _query: String,
        _names: Vec<String>,
        _cx: &mut Context<Self>,
    ) -> AppResult {
        Err("Unexpected search results".into())
    }
    fn idle(&mut self, cx: &mut Context<Self>) -> AppResult {
        cx.preserve_scene();
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
pub struct Environment {
    /// A browser connectivity hint. A request may still fail when true.
    pub online: bool,
    pub visible: bool,
}
impl Default for Environment {
    fn default() -> Self {
        Self {
            online: true,
            visible: true,
        }
    }
}

/// Browser preferences and the state of the optional mesh renderer.
/// Dark and contrast describe the system, independent of a local theme override.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DisplaySettings {
    pub dark: bool,
    pub more_contrast: bool,
    pub reduced_motion: bool,
    pub save_data: bool,
    /// The renderer is installed and has not reported a failure or context loss.
    /// The first WebGL context is still requested lazily.
    pub mesh_enabled: bool,
}
impl DisplaySettings {
    /// Whether to offer an animation control. Pausing a surface does not
    /// change this flag, so the same control can resume it.
    pub fn allows_mesh_animation(self) -> bool {
        self.mesh_enabled && !self.reduced_motion && !self.save_data
    }
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HttpError {
    Network,
    Timeout,
    Status(u16),
    InvalidRequest,
    InvalidJson,
    TooLarge,
}

/// A same-origin or CORS HTTP(S) request. The default timeout is 15 seconds.
/// URLs may be relative to the application, e.g. `"./data/events.json"`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    url: String,
    method: &'static str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    headers: Vec<(String, String)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    timeout: u32,
}

fn milliseconds(duration: Duration) -> u32 {
    duration.as_millis().clamp(1, i32::MAX as u128) as u32
}

impl Request {
    pub fn url(&self) -> &str {
        &self.url
    }
    pub fn method(&self) -> &str {
        self.method
    }
    pub fn body(&self) -> Option<&str> {
        self.body.as_deref()
    }
    pub fn headers(&self) -> &[(String, String)] {
        &self.headers
    }

    pub fn get(url: impl Into<String>) -> Self {
        Self {
            method: "GET",
            url: url.into(),
            headers: vec![],
            body: None,
            timeout: 15_000,
        }
    }
    pub fn post(url: impl Into<String>) -> Self {
        Self {
            method: "POST",
            ..Self::get(url)
        }
    }
    pub fn put(url: impl Into<String>) -> Self {
        Self {
            method: "PUT",
            ..Self::get(url)
        }
    }
    pub fn patch(url: impl Into<String>) -> Self {
        Self {
            method: "PATCH",
            ..Self::get(url)
        }
    }
    pub fn delete(url: impl Into<String>) -> Self {
        Self {
            method: "DELETE",
            ..Self::get(url)
        }
    }
    pub fn header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.headers.push((name.into(), value.into()));
        self
    }
    pub fn timeout(mut self, duration: Duration) -> Self {
        self.timeout = milliseconds(duration);
        self
    }
    pub fn json(mut self, value: &impl Serialize) -> Result<Self, String> {
        if self.method == "GET" {
            return Err("A GET request cannot have a body".into());
        }
        self.body = Some(serde_json::to_string(value).map_err(|e| e.to_string())?);
        if !self
            .headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case("content-type"))
        {
            self = self.header("Content-Type", "application/json");
        }
        Ok(self)
    }
}

/// Screen reader feedback for an event that does not need a visible toast.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Announcement {
    /// Wait for a pause in the current speech.
    Polite(String),
    /// Important, time-sensitive information that may interrupt speech.
    Assertive(String),
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
enum Command {
    Fetch(u32, Request),
    Platform(u32, PlatformRequest),
    PickPhoto(u32, String, PhotoSource),
    ReleasePhoto(String),
    WatchDisplay(u32),
    After(u32, u32),
    Cancel(u32),
    Toast(String),
    Announce(Announcement),
}

#[doc(hidden)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Completion {
    Elapsed,
    Platform(Option<PlatformError>),
    Photo(PhotoResult),
    Text(String),
    Failed(HttpError),
}

enum Handler<M> {
    Once(Box<dyn FnOnce(Completion) -> Option<M>>),
    Display(Box<dyn Fn(DisplaySettings) -> M>),
}

struct Task<M> {
    id: u32,
    handler: Handler<M>,
}

struct Scheduled<M> {
    command: Command,
    task: Task<M>,
}

/// A scoped outbox. A key identifies at most one task or subscription.
/// Reusing a key cancels the previous task, even across different task types.
pub struct Context<A: Application> {
    pub records: Changes<A::Record>,
    invalidate_view: bool,
    environment: Environment,
    next: u32,
    active: BTreeMap<String, Task<A::Action>>,
    scheduled: BTreeMap<String, Option<Scheduled<A::Action>>>,
    commands: Vec<Command>,
}

impl<A: Application> Default for Context<A> {
    fn default() -> Self {
        Self {
            records: Changes::default(),
            invalidate_view: false,
            environment: Environment::default(),
            next: 0,
            active: BTreeMap::new(),
            scheduled: BTreeMap::new(),
            commands: Vec::new(),
        }
    }
}

impl<A: Application> Context<A> {
    pub fn environment(&self) -> Environment {
        self.environment
    }
    pub fn preserve_scene(&mut self) {
        self.records.preserve_scene()
    }
    /// Rebuild the root and its regions after changing an untracked input.
    /// This takes precedence over preserve_scene for the current event.
    /// Ordinary child components still need their own props or State reads.
    pub fn invalidate_view(&mut self) {
        self.invalidate_view = true;
    }
    pub fn toast(&mut self, message: impl Into<String>) {
        self.commands.push(Command::Toast(message.into()));
    }
    /// Announce a completed action without moving focus or showing a toast.
    /// Toasts already have a live region, so avoid announcing them twice.
    pub fn announce(&mut self, message: impl Into<String>) {
        self.announce_with(message.into(), Announcement::Polite);
    }
    /// Request an interruption for urgent feedback, such as an expiring session.
    pub fn announce_urgent(&mut self, message: impl Into<String>) {
        self.announce_with(message.into(), Announcement::Assertive);
    }
    fn announce_with(&mut self, message: String, priority: fn(String) -> Announcement) {
        if !message.trim().is_empty() {
            self.commands.push(Command::Announce(priority(message)));
        }
    }
    fn schedule(
        &mut self,
        key: String,
        command: impl FnOnce(u32) -> Command,
        complete: impl FnOnce(Completion) -> Option<A::Action> + 'static,
    ) {
        self.stage(key, command, Handler::Once(Box::new(complete)))
    }
    /// Deliver an initial snapshot followed by distinct changes. Call once
    /// at startup or on entering a screen. Cancel with the same key on exit.
    pub fn watch_display(
        &mut self,
        key: impl Into<String>,
        action: impl Fn(DisplaySettings) -> A::Action + 'static,
    ) {
        self.stage(
            key.into(),
            Command::WatchDisplay,
            Handler::Display(Box::new(action)),
        )
    }
    fn stage(
        &mut self,
        key: String,
        command: impl FnOnce(u32) -> Command,
        handler: Handler<A::Action>,
    ) {
        self.next = self.next.wrapping_add(1);
        let id = self.next;
        self.scheduled.insert(
            key,
            Some(Scheduled {
                command: command(id),
                task: Task { id, handler },
            }),
        );
    }
    /// Schedule a single action. Repeatedly using the same key debounces it.
    pub fn after(&mut self, key: impl Into<String>, delay: Duration, action: A::Action) {
        self.schedule(
            key.into(),
            |id| Command::After(id, milliseconds(delay)),
            move |result| matches!(result, Completion::Elapsed).then_some(action),
        );
    }
    /// Decode successful responses into your Rust type before dispatching.
    pub fn request_json<T: DeserializeOwned>(
        &mut self,
        key: impl Into<String>,
        request: Request,
        action: impl FnOnce(Result<T, HttpError>) -> A::Action + 'static,
    ) {
        self.request_text(key, request, move |response| {
            action(
                response
                    .and_then(|text| crate::from_json(&text).map_err(|_| HttpError::InvalidJson)),
            )
        })
    }
    /// A successful response may be empty (e.g. 204 No Content).
    pub fn request_text(
        &mut self,
        key: impl Into<String>,
        request: Request,
        action: impl FnOnce(Result<String, HttpError>) -> A::Action + 'static,
    ) {
        self.schedule(
            key.into(),
            |id| Command::Fetch(id, request),
            move |result| match result {
                Completion::Text(text) => Some(action(Ok(text))),
                Completion::Failed(error) => Some(action(Err(error))),
                Completion::Elapsed | Completion::Platform(_) | Completion::Photo(_) => None,
            },
        );
    }
    pub fn cancel(&mut self, key: impl Into<String>) {
        self.scheduled.insert(key.into(), None);
    }
    pub fn pending(&self, key: &str) -> bool {
        self.scheduled
            .get(key)
            .map_or_else(|| self.active.contains_key(key), Option::is_some)
    }
    fn resolve(&mut self, id: u32, result: Completion) -> Option<A::Action> {
        let (key, task) = self.active.iter().find(|(_, task)| task.id == id)?;
        if !matches!(task.handler, Handler::Once(_)) {
            return None;
        }
        let task = self.active.remove(&key.clone())?;
        let Handler::Once(complete) = task.handler else {
            unreachable!()
        };
        complete(result)
    }
    fn display(&self, id: u32, settings: DisplaySettings) -> Option<A::Action> {
        let task = self.active.values().find(|task| task.id == id)?;
        match &task.handler {
            Handler::Display(action) => Some(action(settings)),
            Handler::Once(_) => None,
        }
    }
    fn commit(&mut self, result: AppResult) -> Result<(Changes<A::Record>, Vec<Command>), String> {
        // An event can stage a replacement, then fail. Keep any older live
        // task until we know the event has been accepted.
        let changes = std::mem::take(&mut self.records);
        let mut commands = std::mem::take(&mut self.commands);
        let scheduled = std::mem::take(&mut self.scheduled);
        result?;
        for (key, next) in scheduled {
            if let Some(task) = self.active.remove(&key) {
                commands.push(Command::Cancel(task.id));
            }
            if let Some(Scheduled { command, task }) = next {
                commands.push(command);
                self.active.insert(key, task);
            }
        }
        Ok((changes, commands))
    }
}

// Decode the outer key first so a large restore is deserialized only once.
#[doc(hidden)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Message<M, R> {
    Launch(Records<R>, Environment),
    Environment(Environment),
    Resolve(u32, Completion),
    Display(u32, DisplaySettings),
    Loaded(String, Records<R>),
    Matches(String, Vec<String>),
    Idle,
    Action(M),
    Input(M, String),
    Toggle(M, bool),
}

#[derive(Serialize)]
pub struct Frame<M, R> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scene: Option<Scene<M>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    regions: Option<Vec<View<M>>>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    unchanged: bool,
    #[serde(skip_serializing_if = "Changes::is_empty")]
    pub changes: Changes<R>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    commands: Vec<Command>,
}

impl Wire for Request {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("url"), &self.url);
        w.key(k!("method"));
        w.str_val(self.method);
        if !self.headers.is_empty() {
            w.field_val(k!("headers"), &self.headers);
        }
        w.field_opt_str(k!("body"), &self.body);
        w.field_u64(k!("timeout"), u64::from(self.timeout));
        w.byte(b'}');
    }
}

impl Wire for Announcement {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Polite(text) => {
                w.raw(b"{\"polite\":");
                w.str_val(text);
                w.byte(b'}');
            }
            Self::Assertive(text) => {
                w.raw(b"{\"assertive\":");
                w.str_val(text);
                w.byte(b'}');
            }
        }
    }
}

impl Wire for Command {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Fetch(id, req) => {
                w.raw(b"{\"fetch\":[");
                w.u64_val(u64::from(*id));
                w.sep();
                req.write_wire(w);
                w.raw(b"]}");
            }
            Self::Platform(id, req) => {
                w.raw(b"{\"platform\":[");
                w.u64_val(u64::from(*id));
                w.sep();
                req.write_wire(w);
                w.raw(b"]}");
            }
            Self::PickPhoto(id, title, source) => {
                w.raw(b"{\"pickPhoto\":[");
                w.u64_val(u64::from(*id));
                w.sep();
                w.str_val(title);
                w.sep();
                source.write_wire(w);
                w.raw(b"]}");
            }
            Self::ReleasePhoto(id) => {
                w.raw(b"{\"releasePhoto\":");
                w.str_val(id);
                w.byte(b'}');
            }
            Self::WatchDisplay(id) => {
                w.raw(b"{\"watchDisplay\":");
                w.u64_val(u64::from(*id));
                w.byte(b'}');
            }
            Self::After(id, ms) => {
                w.raw(b"{\"after\":[");
                w.u64_val(u64::from(*id));
                w.sep();
                w.u64_val(u64::from(*ms));
                w.raw(b"]}");
            }
            Self::Cancel(id) => {
                w.raw(b"{\"cancel\":");
                w.u64_val(u64::from(*id));
                w.byte(b'}');
            }
            Self::Toast(text) => {
                w.raw(b"{\"toast\":");
                w.str_val(text);
                w.byte(b'}');
            }
            Self::Announce(announcement) => {
                w.raw(b"{\"announce\":");
                announcement.write_wire(w);
                w.byte(b'}');
            }
        }
    }
}

impl<M: Serialize, R: Serialize> Wire for Frame<M, R> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_opt_val(k!("scene"), self.scene.as_ref());
        w.field_opt_str(k!("root"), &self.root);
        w.field_opt_val(k!("regions"), self.regions.as_ref());
        w.field_true(k!("unchanged"), self.unchanged);
        if !self.changes.is_empty() {
            w.field_val(k!("changes"), &self.changes);
        }
        if !self.commands.is_empty() {
            w.field_val(k!("commands"), &self.commands);
        }
        w.byte(b'}');
    }
}

/// Host-independent runtime. `app!(Model)` instantiates it on the web.
#[derive(Default)]
pub struct Runtime<A: Application> {
    pub model: A,
    context: Context<A>,
}

impl<A: Application> Runtime<A> {
    fn apply(
        &mut self,
        event: Message<A::Action, A::Record>,
        retained: &Retained,
    ) -> Result<Frame<A::Action, A::Record>, String> {
        let cx = &mut self.context;
        let model = &mut self.model;
        let native_edit = matches!(event, Message::Input(..) | Message::Toggle(..));
        let launch = matches!(event, Message::Launch(..));
        let handling = crate::state::outside_view();
        let result = match event {
            Message::Launch(rows, env) => {
                cx.environment = env;
                model.start(rows, cx)
            }
            Message::Environment(env) => {
                let old = std::mem::replace(&mut cx.environment, env);
                model.environment_changed(old, cx)
            }
            Message::Display(id, settings) => match cx.display(id, settings) {
                Some(action) => model.update(UiEvent::Action(action), cx),
                None => {
                    cx.preserve_scene();
                    Ok(())
                }
            },
            Message::Resolve(id, result) => match cx.resolve(id, result) {
                Some(action) => model.update(UiEvent::Action(action), cx),
                None => {
                    cx.preserve_scene();
                    Ok(())
                }
            },
            Message::Loaded(name, rows) => model.loaded(name, rows, cx),
            Message::Matches(query, names) => model.matches(query, names, cx),
            Message::Idle => model.idle(cx),
            Message::Action(action) => model.update(UiEvent::Action(action), cx),
            Message::Input(action, value) => model.update(UiEvent::Input(action, value), cx),
            Message::Toggle(action, value) => model.update(UiEvent::Toggle(action, value), cx),
        };
        let invalidate = std::mem::take(&mut cx.invalidate_view);
        let (changes, commands) = cx.commit(result)?;
        drop(handling);
        let root::Projection {
            scene,
            root,
            regions,
            unchanged,
        } = root::project(
            model,
            retained,
            changes.preserve_scene,
            invalidate || launch,
            native_edit,
        );
        Ok(Frame {
            unchanged,
            scene,
            root,
            regions,
            changes,
            commands,
        })
    }
}

impl<A: Application> App for Runtime<A> {
    type Message = Message<A::Action, A::Record>;
    type Frame = Frame<A::Action, A::Record>;
    fn update(&mut self, event: Self::Message) -> Result<Self::Frame, String> {
        self.apply(event, &Retained::default())
    }
}

impl<A: Application> RetainedApp for Runtime<A> {
    fn render(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<A>, String> {
        self.apply(event, retained)
    }
}

/// Export an application with automatic dependency tracking and retained views.
#[macro_export]
macro_rules! app {
    ($model:ty) => {
        $crate::export!($crate::Runtime<$model>, reactive);
    };
}

#[cfg(test)]
mod tests;

//! Drive the real update loop with deterministic HTTP responses and timers.
//! No network, browser, database, sleeping or task IDs in app tests.
use super::*;
use crate::store::Change;
use std::cell::OnceCell;
mod controls;
use controls::Binding;
#[cfg(test)]
mod tests;

const STORAGE_REQUIRED: &str = "Start the test with TestApp::with_storage to retain records";

/// In-memory copies of serialized records for migration and restart tests.
/// Seed this fixture with an earlier record type, or borrow one from
/// [TestApp::snapshot]. It never opens a browser database or stores files.
/// Opening a snapshot does not mutate it, even if startup writes new rows.
#[derive(Default, Clone)]
pub struct StorageSnapshot {
    collections: BTreeMap<String, BTreeMap<String, Vec<u8>>>,
}

impl StorageSnapshot {
    pub fn new() -> Self {
        Self::default()
    }

    /// Seed a record in the startup index (empty collection name) or a
    /// named collection. The source type need only implement Serialize.
    pub fn put<R: Serialize>(
        &mut self,
        collection: impl Into<String>,
        key: impl ToString,
        value: R,
    ) -> AppResult {
        let mut changes = Changes::default();
        changes.put_in(collection, key, value);
        self.commit(&changes)
    }

    /// Start a fresh model with its own copy, decoding the index as A::Record.
    /// A named collection is decoded only when the test calls TestApp::records.
    pub fn open<A: Application>(&self, environment: Environment) -> Result<TestApp<A>, String> {
        TestApp::from_storage(Box::new(self.clone()), environment)
    }

    fn commit<R: Serialize>(&mut self, changes: &Changes<R>) -> AppResult {
        // Encode the entire batch before writing anything. One invalid record
        // must not leave earlier puts, removals or clears committed.
        let writes = changes.writes();
        let mut batch = Vec::with_capacity(writes.len());
        for change in writes {
            let bytes = match change {
                Change::Put(_, _, record) => {
                    serde_json::to_vec(record).map_err(|e| e.to_string())?
                }
                _ => Vec::new(),
            };
            batch.push((change, bytes));
        }
        for (change, bytes) in batch {
            match change {
                Change::Put(name, key, _) => {
                    self.collections
                        .entry(name.clone())
                        .or_default()
                        .insert(key.clone(), bytes);
                }
                Change::Remove(name, key) => {
                    if let Some(rows) = self.collections.get_mut(name) {
                        rows.remove(key);
                        if rows.is_empty() {
                            self.collections.remove(name);
                        }
                    }
                }
                Change::Clear(name) => {
                    self.collections.remove(name);
                }
                Change::KeepFiles(..) => {}
            }
        }
        Ok(())
    }

    fn read<R: DeserializeOwned>(&self, name: &str) -> Result<Records<R>, String> {
        self.collections
            .get(name)
            .into_iter()
            .flatten()
            .map(|(key, bytes)| crate::wire::from_slice(bytes).map(|value| (key.clone(), value)))
            .collect()
    }
}

/// What the reactive host receives for one successful update.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ViewUpdate {
    /// The scene was projected from the root.
    Scene,
    /// Only the named regions changed, in registration order.
    Regions(Vec<String>),
    /// Reapply the acknowledged controls after an unaccepted native edit.
    Reconcile,
    /// No scene or region was sent. Effects and record writes can still run.
    Unchanged,
}

struct Tracking<M> {
    cache: crate::Observation,
    root: Option<String>,
    update: Option<ViewUpdate>,
    // Control lookup needs typed actions from a complete, current model.
    // Direct events and inspections of the update never request this scene.
    controls: OnceCell<Scene<M>>,
}

impl<M> Tracking<M> {
    fn reset(&mut self) {
        self.root = None;
        self.update = None;
        self.cache = crate::Observation::default();
        self.controls.take();
    }

    fn accept<R>(&mut self, frame: &Frame<M, R>) {
        self.update = Some(if let Some(patches) = &frame.regions {
            if patches.is_empty() {
                ViewUpdate::Reconcile
            } else {
                let ids = patches
                    .iter()
                    .map(|patch| {
                        let View::Retained { name, .. } = patch else {
                            unreachable!("region patch must be a retained view")
                        };
                        // A direct region's entire key follows its first length prefix.
                        name.split_once(':').unwrap().1.to_owned()
                    })
                    .collect();
                ViewUpdate::Regions(ids)
            }
        } else if frame.unchanged {
            ViewUpdate::Unchanged
        } else {
            ViewUpdate::Scene
        });
        // preserve_scene can accept the browser's edit without sending it back.
        self.controls.take();
        if !frame.unchanged {
            self.root = Some(frame.root.clone().unwrap_or_default());
        }
    }
}

pub struct TestApp<A: Application> {
    runtime: Runtime<A>,
    last: Frame<A::Action, A::Record>,
    // Keep just pending requests and timers, not a history of model snapshots.
    pending: BTreeMap<u32, Command>,
    storage: Option<Box<StorageSnapshot>>,
    tracking: Option<Box<Tracking<A::Action>>>,
}

impl<A: Application> TestApp<A> {
    pub fn launch(rows: Records<A::Record>, environment: Environment) -> Result<Self, String> {
        let mut runtime = Runtime::<A>::default();
        let last = runtime.update(Message::Launch(rows, environment))?;
        let mut app = Self {
            runtime,
            last,
            pending: BTreeMap::new(),
            storage: None,
            tracking: None,
        };
        app.collect();
        Ok(app)
    }
    pub fn start() -> Result<Self, String> {
        Self::launch(vec![], Environment::default())
    }

    /// Mount the current model in a test host that acknowledges reactive
    /// frames. Does not replay startup, commands or writes. Call once before
    /// the events under test. A restart reestablishes the tracked baseline.
    pub fn track_updates(&mut self) -> AppResult {
        let mut cache = crate::Observation::default();
        let ack = Retained::for_test_host(&cache, None);
        let root = cache.project(&ack, || {
            Ok(root::project(self.model(), &ack, false, true, false).root)
        })?;
        self.tracking = Some(Box::new(Tracking {
            cache,
            root: Some(root.unwrap_or_default()),
            update: Some(ViewUpdate::Scene),
            controls: OnceCell::new(),
        }));
        Ok(())
    }

    /// Last reactive frame. Returns None before track_updates or after a
    /// failed event. Control lookup builds its own complete scene on demand.
    pub fn view_update(&self) -> Option<&ViewUpdate> {
        self.tracking.as_ref()?.update.as_ref()
    }
    /// Launch with an in-memory index and retain writes from every successful
    /// frame, including startup. Record values round-trip through JSON. Files,
    /// search results and automatic load delivery are outside this harness.
    /// Use [`Self::restart`] to test restoration and [`Self::records`] to answer loads.
    /// [`Self::start`] and [`Self::launch`] keep no storage or serialized copies.
    pub fn with_storage(
        rows: Records<A::Record>,
        environment: Environment,
    ) -> Result<Self, String> {
        let mut storage = Box::<StorageSnapshot>::default();
        let mut seed = Changes::default();
        for (key, value) in rows {
            seed.put(key, value);
        }
        storage.commit(&seed)?;
        Self::from_storage(storage, environment)
    }
    fn from_storage(
        mut storage: Box<StorageSnapshot>,
        environment: Environment,
    ) -> Result<Self, String> {
        let mut app = Self::restore(&mut storage, environment, false)?;
        app.storage = Some(storage);
        Ok(app)
    }
    fn restore(
        storage: &mut StorageSnapshot,
        environment: Environment,
        track: bool,
    ) -> Result<Self, String> {
        let mut app = Self::launch(storage.read("")?, environment)?;
        if track {
            app.track_updates()?;
        }
        storage.commit(&app.last.changes)?;
        Ok(app)
    }
    /// Recreate the model from the saved index in the current environment.
    /// Pending tasks are discarded and only the new launch commands run.
    /// A failed launch leaves the previous model, tasks and records available.
    /// Requires [`Self::with_storage`].
    pub fn restart(&mut self) -> AppResult {
        let storage = self.storage.as_mut().ok_or(STORAGE_REQUIRED)?;
        let mut next = Self::restore(
            storage,
            self.runtime.context.environment(),
            self.tracking.is_some(),
        )?;
        next.storage = self.storage.take();
        *self = next;
        Ok(())
    }
    /// Borrow all committed collections together. Use `.clone()` to keep an
    /// independent point in time or `.open::<OtherApp>(environment)` to test
    /// a different model on the same data. No pending commands are copied.
    pub fn snapshot(&self) -> Result<&StorageSnapshot, String> {
        self.storage
            .as_deref()
            .ok_or_else(|| STORAGE_REQUIRED.into())
    }
    /// Read a copy of a saved collection, or the startup index with `""`.
    /// Submitting a response remains explicit so tests control its timing:
    /// `app.loaded("notes", app.records("notes")?)?;`
    /// Requires [`Self::with_storage`].
    pub fn records(&self, collection: &str) -> Result<Records<A::Record>, String> {
        self.snapshot()?.read(collection)
    }
    pub fn model(&self) -> &A {
        &self.runtime.model
    }
    /// The latest raw runtime frame. In tracked mode a partial update can
    /// omit the scene or reuse acknowledged bodies. See [Self::view_update].
    pub fn frame(&self) -> &Frame<A::Action, A::Record> {
        &self.last
    }
    fn control_scene(&self) -> Option<&Scene<A::Action>> {
        match &self.tracking {
            Some(views) => Some(views.controls.get_or_init(|| {
                let _isolate = crate::state::outside_view();
                self.model().view_with(&Retained::default())
            })),
            None => self.last.scene.as_ref(),
        }
    }
    pub fn toasts(&self) -> impl Iterator<Item = &str> {
        self.last.commands.iter().filter_map(|c| match c {
            Command::Toast(message) => Some(message.as_str()),
            _ => None,
        })
    }
    /// Screen reader requests in the latest frame, in the order they were issued.
    pub fn announcements(&self) -> impl Iterator<Item = &Announcement> {
        self.last.commands.iter().filter_map(|c| match c {
            Command::Announce(announcement) => Some(announcement),
            _ => None,
        })
    }
    pub fn request(&self, key: &str) -> Option<&Request> {
        let id = self.runtime.context.active.get(key)?.id;
        match self.pending.get(&id)? {
            Command::Fetch(_, request) => Some(request),
            _ => None,
        }
    }
    /// Deliver an update without consuming the subscription.
    pub fn display_changed(&mut self, key: &str, settings: DisplaySettings) -> AppResult {
        let id = self
            .runtime
            .context
            .active
            .get(key)
            .map(|task| task.id)
            .filter(|id| matches!(self.pending.get(id), Some(Command::WatchDisplay(_))))
            .ok_or_else(|| format!("No display subscription for {key}"))?;
        self.send(Message::Display(id, settings))
    }
    pub fn photo_source(&self, key: &str) -> Option<PhotoSource> {
        let id = self.runtime.context.active.get(key)?.id;
        match self.pending.get(&id)? {
            Command::PickPhoto(_, _, source) => Some(*source),
            _ => None,
        }
    }
    pub fn released_photos(&self) -> impl Iterator<Item = &str> {
        self.last.commands.iter().filter_map(|c| match c {
            Command::ReleasePhoto(key) => Some(key.as_str()),
            _ => None,
        })
    }
    pub fn platform(&self, key: &str) -> Option<&PlatformRequest> {
        let id = self.runtime.context.active.get(key)?.id;
        match self.pending.get(&id)? {
            Command::Platform(_, request) => Some(request),
            _ => None,
        }
    }
    pub fn delay(&self, key: &str) -> Option<Duration> {
        let id = self.runtime.context.active.get(key)?.id;
        match self.pending.get(&id)? {
            Command::After(_, ms) => Some(Duration::from_millis(*ms as u64)),
            _ => None,
        }
    }
    fn collect(&mut self) {
        for command in &self.last.commands {
            match command {
                Command::Fetch(id, _)
                | Command::WatchDisplay(id)
                | Command::After(id, _)
                | Command::Platform(id, _)
                | Command::PickPhoto(id, ..) => {
                    self.pending.insert(*id, command.clone());
                }
                Command::Cancel(id) => {
                    self.pending.remove(id);
                }
                Command::Toast(_) | Command::Announce(_) | Command::ReleasePhoto(_) => (),
            }
        }
    }
    fn send(&mut self, message: Message<A::Action, A::Record>) -> AppResult {
        self.last = if let Some(views) = &mut self.tracking {
            let ack = Retained::for_test_host(&views.cache, views.root.as_deref());
            // An error cannot acknowledge an event. Recover with a complete
            // scene on the next successful dispatch.
            views
                .cache
                .project(&ack, || self.runtime.apply(message, &ack))
                .inspect_err(|_| views.reset())?
        } else {
            self.runtime.update(message)?
        };
        self.collect();
        if let Some(storage) = &mut self.storage
            && let Err(error) = storage.commit(&self.last.changes)
        {
            if let Some(views) = &mut self.tracking {
                views.reset();
            }
            return Err(error);
        }
        if let Some(views) = &mut self.tracking {
            views.accept(&self.last);
        }
        Ok(())
    }
    pub fn action(&mut self, action: A::Action) -> AppResult {
        self.send(Message::Action(action))
    }
    pub fn input(&mut self, action: A::Action, text: impl Into<String>) -> AppResult {
        self.send(Message::Input(action, text.into()))
    }
    pub fn toggle(&mut self, action: A::Action, value: bool) -> AppResult {
        self.send(Message::Toggle(action, value))
    }
    pub fn environment(&mut self, value: Environment) -> AppResult {
        self.send(Message::Environment(value))
    }
    pub fn loaded(&mut self, collection: impl Into<String>, rows: Records<A::Record>) -> AppResult {
        self.send(Message::Loaded(collection.into(), rows))
    }
    pub fn matches(&mut self, query: impl Into<String>, names: Vec<String>) -> AppResult {
        self.send(Message::Matches(query.into(), names))
    }
    pub fn idle(&mut self) -> AppResult {
        self.send(Message::Idle)
    }
    pub fn fire(&mut self, key: &str) -> AppResult {
        self.finish(key, Completion::Elapsed)
    }
    pub fn reply_json(&mut self, key: &str, value: &impl Serialize) -> AppResult {
        self.reply_text(
            key,
            serde_json::to_string(value).map_err(|e| e.to_string())?,
        )
    }
    pub fn reply_text(&mut self, key: &str, text: impl Into<String>) -> AppResult {
        self.finish(key, Completion::Text(text.into()))
    }
    pub fn reply_photo(&mut self, key: &str, result: PhotoResult) -> AppResult {
        self.finish(key, Completion::Photo(result))
    }
    pub fn reply_platform(&mut self, key: &str, result: PlatformResult) -> AppResult {
        self.finish(key, Completion::Platform(result.err()))
    }
    pub fn fail(&mut self, key: &str, error: HttpError) -> AppResult {
        self.finish(key, Completion::Failed(error))
    }
    fn finish(&mut self, key: &str, result: Completion) -> AppResult {
        let id = self
            .runtime
            .context
            .active
            .get(key)
            .ok_or_else(|| format!("No pending task for {key}"))?
            .id;
        match (&result, self.pending.get(&id)) {
            (Completion::Photo(_), Some(Command::PickPhoto(..)))
            | (Completion::Platform(_), Some(Command::Platform(..)))
            | (Completion::Elapsed, Some(Command::After(..)))
            | (Completion::Text(_) | Completion::Failed(_), Some(Command::Fetch(..))) => {}
            _ => return Err(format!("Wrong response type for {key}")),
        }
        self.pending.remove(&id);
        self.send(Message::Resolve(id, result))
    }
}

/// Match one control by label or by a stable test identifier.
#[derive(Clone, Copy, Debug)]
pub struct Target<'a> {
    label: &'a str,
    selector: Selector<'a>,
}

#[derive(Clone, Copy, Debug)]
enum Selector<'a> {
    Label,
    Within(&'a str),
    Id,
    #[cfg(feature = "extended-ui")]
    Action(Option<&'a str>),
    #[cfg(feature = "extended-ui")]
    ToolbarAction,
}

impl<'a> Target<'a> {
    /// Match an exact label under a keyed view, for example a repeated row.
    pub fn within(key: &'a str, label: &'a str) -> Self {
        Self {
            label,
            selector: Selector::Within(key),
        }
    }
    /// Match a single control marked with View::test_id across translations.
    pub fn id(id: &'a str) -> Self {
        Self {
            label: id,
            selector: Selector::Id,
        }
    }
    /// Match a unique ActionItem by its stable ID, independently of the label.
    #[cfg(feature = "extended-ui")]
    pub fn action(id: &'a str) -> Self {
        Self {
            label: id,
            selector: Selector::Action(None),
        }
    }
    /// Match the action with this ID under a keyed row or group.
    #[cfg(feature = "extended-ui")]
    pub fn action_in(key: &'a str, id: &'a str) -> Self {
        Self {
            label: id,
            selector: Selector::Action(Some(key)),
        }
    }
    /// Select the toolbar presentation even when rows share the same command.
    #[cfg(feature = "extended-ui")]
    pub fn toolbar_action(id: &'a str) -> Self {
        Self {
            label: id,
            selector: Selector::ToolbarAction,
        }
    }
}
impl<'a> From<&'a str> for Target<'a> {
    fn from(label: &'a str) -> Self {
        Self {
            label,
            selector: Selector::Label,
        }
    }
}
impl<'a> From<&'a String> for Target<'a> {
    fn from(label: &'a String) -> Self {
        label.as_str().into()
    }
}

fn decode<M: Serialize + DeserializeOwned>(action: &M) -> Result<M, String> {
    // Follow the same JSON contract as an event crossing the host boundary.
    // This also works for actions with non-Clone network response variants.
    let bytes = serde_json::to_vec(action).map_err(|e| e.to_string())?;
    crate::wire::from_slice(&bytes)
}

/// The operation supported by a model binding in the active scene.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub enum ControlKind {
    Button,
    Field,
    Toggle,
    Choice,
    Slider,
    Stepper,
    #[cfg(feature = "extended-ui")]
    Color,
    #[cfg(feature = "extended-ui")]
    Date,
}

/// Reachable integer bounds after applying View::step. The actual selection
/// is available only by explicitly inspecting a control.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[non_exhaustive]
pub struct ControlRange {
    pub min: i32,
    pub max: i32,
    pub step: u32,
}

/// All presentations of one action share this metadata and a single binding.
#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[non_exhaustive]
pub struct ActionInfo<'a> {
    pub id: &'a str,
    pub destructive: bool,
    /// The requested toolbar placement. Actual overflow depends on layout.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placement: Option<crate::Placement>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub swipe: Option<crate::SwipeEdge>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<crate::Shortcut>,
}

/// A read-only inventory entry. No input contents, action payloads or
/// selection values are included. Labels are application-authored text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ControlInfo<'a> {
    pub kind: ControlKind,
    pub label: &'a str,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<ActionInfo<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub test_id: Option<&'a str>,
    pub enabled: bool,
    pub can_submit: bool,
    /// True for a selectable field that rejects edits.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    /// Native editing limit in UTF-16 code units, if specified.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_length: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<ControlRange>,
}

/// The current state of one control in the active scene. Inspection neither
/// sends an event nor exposes text field contents, including passwords.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub struct ControlState<'a> {
    /// Includes restrictions inherited from ancestor views.
    pub enabled: bool,
    /// Presentation metadata for this action, without its message payload.
    #[cfg(feature = "extended-ui")]
    pub action: Option<ActionInfo<'a>>,
    /// Checkbox, switch, filter chip or disclosure state.
    pub checked: Option<bool>,
    /// A partially selected group has no boolean value yet.
    #[cfg(feature = "extended-ui")]
    pub indeterminate: bool,
    /// Pressed state of a toggle button or selectable action.
    pub pressed: Option<bool>,
    /// Bound option key or the selected local date/time string.
    pub selection: Option<&'a str>,
    /// True for a selectable field that rejects edits.
    pub read_only: bool,
    /// Native editing limit in UTF-16 code units, if specified.
    pub max_length: Option<u16>,
    /// Value displayed by a slider or stepper, on its configured step.
    pub number: Option<i32>,
    /// Selected sRGB, including black. None for an empty well.
    #[cfg(feature = "extended-ui")]
    pub color: Option<u32>,
    pub range: Option<ControlRange>,
}

impl<A: Application> TestApp<A> {
    // libtest prints a returned Err without its origin. Keep a source position
    // even when a scenario uses `?` instead of panicking on a missing control.
    #[track_caller]
    fn locate(
        &self,
        kind: Option<ControlKind>,
        target: Target<'_>,
    ) -> Result<(Binding<'_, A::Action>, bool), String> {
        let at = std::panic::Location::caller();
        let scene = self
            .control_scene()
            .ok_or_else(|| format!("{at}: No active scene"))?;
        controls::find(scene, kind, target).map_err(|message| format!("{at}: {message}"))
    }

    #[track_caller]
    fn binding(
        &self,
        kind: ControlKind,
        target: Target<'_>,
    ) -> Result<Binding<'_, A::Action>, String> {
        self.locate(Some(kind), target).map(|(binding, _)| binding)
    }

    /// List bindings in the same model projection used by control and tap.
    /// Sheets, collapsed groups and stacks follow their active state.
    #[track_caller]
    pub fn controls(&self) -> Result<Vec<ControlInfo<'_>>, String> {
        let at = std::panic::Location::caller();
        let scene = self
            .control_scene()
            .ok_or_else(|| format!("{at}: No active scene"))?;
        controls::list(scene).map_err(|message| format!("{at}: {message}"))
    }

    /// Read an active control by label, key or test ID.
    /// Disabled controls can be inspected. An ambiguous label requires
    /// Target::within, including matches across different control kinds.
    #[track_caller]
    pub fn control<'a>(&self, target: impl Into<Target<'a>>) -> Result<ControlState<'_>, String> {
        let (binding, disabled) = self.locate(None, target.into())?;
        let mut state = ControlState {
            enabled: !disabled,
            #[cfg(feature = "extended-ui")]
            action: None,
            checked: None,
            #[cfg(feature = "extended-ui")]
            indeterminate: false,
            pressed: None,
            selection: None,
            read_only: false,
            max_length: None,
            number: None,
            #[cfg(feature = "extended-ui")]
            color: None,
            range: None,
        };
        match binding {
            Binding::Tap(_, pressed) => state.pressed = pressed,
            #[cfg(feature = "extended-ui")]
            Binding::Action(_, selected, action) => {
                state.pressed = selected;
                state.action = Some(action);
            }
            Binding::Check(_, checked) => {
                state.checked = checked;
                #[cfg(feature = "extended-ui")]
                {
                    state.indeterminate = checked.is_none();
                }
            }
            Binding::Choice { value, .. } => state.selection = Some(value),
            #[cfg(feature = "extended-ui")]
            Binding::Date { value, .. } => state.selection = Some(value),
            #[cfg(feature = "extended-ui")]
            Binding::Color(_, color) => state.color = color,
            Binding::Number { value, range, .. } => {
                state.number = Some(value);
                state.range = Some(range);
            }
            Binding::Field {
                read_only,
                max_length,
                ..
            } => {
                state.read_only = read_only;
                state.max_length = max_length;
            }
        }
        Ok(state)
    }

    /// Send the action bound to a visible button, link or navigation item.
    /// Missing, disabled or ambiguous controls fail without sending an event.
    /// The projection uses the active page or modal, without browser layout.
    #[track_caller]
    pub fn tap<'a>(&mut self, target: impl Into<Target<'a>>) -> AppResult {
        let binding = self.binding(ControlKind::Button, target.into())?;
        self.action(decode(binding.action())?)
    }

    /// Replace the contents of a text field, editor or search. Reject a
    /// read-only or oversized edit without truncating or logging its contents.
    #[track_caller]
    pub fn fill<'a>(
        &mut self,
        target: impl Into<Target<'a>>,
        value: impl Into<String>,
    ) -> AppResult {
        let target = target.into();
        let binding = self.binding(ControlKind::Field, target)?;
        let Binding::Field {
            on,
            read_only,
            max_length,
            ..
        } = binding
        else {
            unreachable!()
        };
        let at = std::panic::Location::caller();
        if read_only {
            return Err(format!("{at}: Read-only field {:?}", target.label));
        }
        let value = value.into();
        if let Some(limit) = max_length
            && value.encode_utf16().nth(usize::from(limit)).is_some()
        {
            return Err(format!(
                "{at}: Field {:?} exceeds {limit} UTF-16 code units",
                target.label
            ));
        }
        self.input(decode(on)?, value)
    }

    /// Select a civil date, time or local date and time. Accepts YYYY-MM-DD,
    /// HH:MM and YYYY-MM-DDTHH:MM according to the binding's mode.
    #[cfg(feature = "extended-ui")]
    #[track_caller]
    pub fn set_date<'a>(&mut self, target: impl Into<Target<'a>>, value: &str) -> AppResult {
        let Binding::Date {
            on,
            value: current,
            mode,
            min,
            max,
        } = self.binding(ControlKind::Date, target.into())?
        else {
            unreachable!()
        };
        if !controls::valid_date(mode, value) {
            return Err(format!("Invalid {mode:?} value {value:?}"));
        }
        let min = min.filter(|limit| controls::valid_date(mode, limit));
        let max = max.filter(|limit| controls::valid_date(mode, limit));
        let before = min.is_some_and(|low| value < low);
        let after = max.is_some_and(|high| value > high);
        let overnight = mode == crate::DateMode::Time && min.zip(max).is_some_and(|(a, b)| a > b);
        if if overnight {
            before && after
        } else {
            before || after
        } {
            return Err(format!(
                "Date or time {value:?} outside the permitted range"
            ));
        }
        if value == current {
            return Ok(());
        }
        self.input(decode(on)?, value)
    }

    /// Select an sRGB color in a color picker or compact well. Mirrors the
    /// browser's single input event and the framework's 24-bit color format.
    #[cfg(feature = "extended-ui")]
    #[track_caller]
    pub fn set_color<'a>(&mut self, target: impl Into<Target<'a>>, rgb: u32) -> AppResult {
        let Binding::Color(on, selected) = self.binding(ControlKind::Color, target.into())? else {
            unreachable!()
        };
        let rgb = rgb & 0xffffff;
        if selected == Some(rgb) {
            return Ok(());
        }
        self.input(decode(on)?, format!("#{rgb:06x}"))
    }

    /// Move a slider to an exact reachable value. An unchanged value sends
    /// no event. Out-of-range or off-step values fail before model dispatch.
    #[track_caller]
    pub fn set_slider<'a>(&mut self, target: impl Into<Target<'a>>, value: i32) -> AppResult {
        let target = target.into();
        let Binding::Number {
            on,
            value: current,
            range,
            ..
        } = self.binding(ControlKind::Slider, target)?
        else {
            unreachable!()
        };
        if value < range.min
            || value > range.max
            || !range.min.abs_diff(value).is_multiple_of(range.step)
        {
            return Err(format!(
                "{}: Slider {:?} expects {}..={} with step {}",
                std::panic::Location::caller(),
                target.label,
                range.min,
                range.max,
                range.step
            ));
        }
        if value == current {
            return Ok(());
        }
        self.input(decode(on)?, value.to_string())
    }

    /// Press the stepper's plus button once. A disabled button is an error.
    #[track_caller]
    pub fn increment<'a>(&mut self, target: impl Into<Target<'a>>) -> AppResult {
        self.adjust_stepper(target.into(), true)
    }

    /// Press the stepper's minus button once. A disabled button is an error.
    #[track_caller]
    pub fn decrement<'a>(&mut self, target: impl Into<Target<'a>>) -> AppResult {
        self.adjust_stepper(target.into(), false)
    }

    #[track_caller]
    fn adjust_stepper(&mut self, target: Target<'_>, increment: bool) -> AppResult {
        let Binding::Number {
            on, value, range, ..
        } = self.binding(ControlKind::Stepper, target)?
        else {
            unreachable!()
        };
        let next = if increment {
            value
                .checked_add_unsigned(range.step)
                .filter(|n| *n <= range.max)
        } else {
            value
                .checked_sub_unsigned(range.step)
                .filter(|n| *n >= range.min)
        };
        let next = next.ok_or_else(|| {
            format!(
                "{}: Disabled stepper {} for {:?}",
                std::panic::Location::caller(),
                if increment { "increment" } else { "decrement" },
                target.label
            )
        })?;
        self.input(decode(on)?, next.to_string())
    }

    /// Choose a stable option value in a picker, segmented control or radio
    /// group. Reject missing, disabled and ambiguous choices without updating.
    /// Selecting the current value does not dispatch a second input.
    #[track_caller]
    pub fn choose<'a>(
        &mut self,
        target: impl Into<Target<'a>>,
        option: impl AsRef<str>,
    ) -> AppResult {
        let target = target.into();
        let option = option.as_ref();
        let Binding::Choice { on, value, options } = self.binding(ControlKind::Choice, target)?
        else {
            unreachable!()
        };
        let at = std::panic::Location::caller();
        options
            .validate(option)
            .map_err(|e| format!("{at}: {e} for {:?}", target.label))?;
        if value == option {
            return Ok(());
        }
        self.input(decode(on)?, option)
    }

    /// Deliver the explicit Return action of a field or page search.
    #[track_caller]
    pub fn submit<'a>(&mut self, target: impl Into<Target<'a>>) -> AppResult {
        let target = target.into();
        match self.binding(ControlKind::Field, target)? {
            Binding::Field {
                submit: Some(action),
                ..
            } => self.action(decode(action)?),
            _ => Err(format!(
                "{}: No submit binding for {:?}",
                std::panic::Location::caller(),
                target.label
            )),
        }
    }

    /// Set a checkbox, switch, filter chip or disclosure. Like a browser,
    /// skip the change event if it is already in the requested state.
    #[track_caller]
    pub fn set_checked<'a>(&mut self, target: impl Into<Target<'a>>, checked: bool) -> AppResult {
        let binding = self.binding(ControlKind::Toggle, target.into())?;
        if matches!(binding, Binding::Check(_, Some(value)) if value == checked) {
            return Ok(());
        }
        self.toggle(decode(binding.action())?, checked)
    }

    /// Read the current inline error without reading a field's value.
    #[cfg(feature = "extended-ui")]
    #[track_caller]
    pub fn field_error<'a>(&self, target: impl Into<Target<'a>>) -> Result<Option<&str>, String> {
        let target = target.into();
        match self.binding(ControlKind::Field, target)? {
            Binding::Field {
                error: Some(error), ..
            } => Ok((!error.is_empty()).then_some(error)),
            _ => Err(format!(
                "{}: No inline validation for {:?}",
                std::panic::Location::caller(),
                target.label
            )),
        }
    }
}

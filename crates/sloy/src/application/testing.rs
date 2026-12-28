//! Drive the real update loop with deterministic HTTP responses and timers.
//! No network, browser, database, sleeping or task IDs in app tests.
use super::*;
use crate::store::Change;

const STORAGE_REQUIRED: &str = "Start the test with TestApp::with_storage to retain records";

/// Keep owned copies of records without requiring Clone on the app's record type.
/// The original Changes stay in the frame so tests can still inspect the outbox.
#[derive(Default)]
struct Storage {
    collections: BTreeMap<String, BTreeMap<String, Vec<u8>>>,
}

impl Storage {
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
            .map(|(key, bytes)| {
                serde_json::from_slice(bytes)
                    .map(|value| (key.clone(), value))
                    .map_err(|e| e.to_string())
            })
            .collect()
    }
}

pub struct TestApp<A: Application> {
    runtime: Runtime<A>,
    last: Frame<A::Action, A::Record>,
    // Keep just pending requests and timers, not a history of model snapshots.
    pending: BTreeMap<u32, Command>,
    storage: Option<Box<Storage>>,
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
        };
        app.collect();
        Ok(app)
    }
    pub fn start() -> Result<Self, String> {
        Self::launch(vec![], Environment::default())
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
        let mut storage = Box::<Storage>::default();
        let mut seed = Changes::default();
        for (key, value) in rows {
            seed.put(key, value);
        }
        storage.commit(&seed)?;
        drop(seed);
        let mut app = Self::restore(&mut storage, environment)?;
        app.storage = Some(storage);
        Ok(app)
    }
    fn restore(storage: &mut Storage, environment: Environment) -> Result<Self, String> {
        let app = Self::launch(storage.read("")?, environment)?;
        storage.commit(&app.last.changes)?;
        Ok(app)
    }
    /// Recreate the model from the saved index in the current environment.
    /// Pending tasks are discarded and only the new launch commands run.
    /// A failed launch leaves the previous model, tasks and records available.
    /// Requires [`Self::with_storage`].
    pub fn restart(&mut self) -> AppResult {
        let storage = self.storage.as_mut().ok_or(STORAGE_REQUIRED)?;
        let mut next = Self::restore(storage, self.runtime.context.environment())?;
        next.storage = self.storage.take();
        *self = next;
        Ok(())
    }
    /// Read a copy of a saved collection, or the startup index with `""`.
    /// Submitting a response remains explicit so tests control its timing:
    /// `app.loaded("notes", app.records("notes")?)?;`
    /// Requires [`Self::with_storage`].
    pub fn records(&self, collection: &str) -> Result<Records<A::Record>, String> {
        self.storage
            .as_ref()
            .ok_or(STORAGE_REQUIRED)?
            .read(collection)
    }
    pub fn model(&self) -> &A {
        &self.runtime.model
    }
    pub fn frame(&self) -> &Frame<A::Action, A::Record> {
        &self.last
    }
    pub fn toasts(&self) -> impl Iterator<Item = &str> {
        self.last.commands.iter().filter_map(|c| match c {
            Command::Toast(message) => Some(message.as_str()),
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
                Command::Toast(_) | Command::ReleasePhoto(_) => (),
            }
        }
    }
    fn send(&mut self, message: Message<A::Action, A::Record>) -> AppResult {
        self.last = self.runtime.update(message)?;
        self.collect();
        if let Some(storage) = &mut self.storage {
            storage.commit(&self.last.changes)?;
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

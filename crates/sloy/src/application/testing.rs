//! Drive the real update loop with deterministic HTTP responses and timers.
//! No network, browser, database, sleeping or task IDs in app tests.
use super::*;

pub struct TestApp<A: Application> {
    runtime: Runtime<A>,
    last: Frame<A::Action, A::Record>,
    // Keep just pending requests and timers, not a history of model snapshots.
    pending: BTreeMap<u32, Command>,
}

impl<A: Application> TestApp<A> {
    pub fn launch(rows: Records<A::Record>, environment: Environment) -> Result<Self, String> {
        let mut runtime = Runtime::<A>::default();
        let last = runtime.update(Message::Launch(rows, environment))?;
        let mut app = Self {
            runtime,
            last,
            pending: BTreeMap::new(),
        };
        app.collect();
        Ok(app)
    }
    pub fn start() -> Result<Self, String> {
        Self::launch(vec![], Environment::default())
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

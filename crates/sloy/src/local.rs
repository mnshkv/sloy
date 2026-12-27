//! Optional local persistence for small UI models. The app explicitly chooses
//! the snapshot. Focus, navigation, transient prompts and credentials can stay
//! out of storage. For large or private data use a dedicated store instead.
use crate::{App, Scene, UiApp, UiEvent};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

pub trait LocalState: UiApp {
    type Snapshot: Serialize + DeserializeOwned;
    fn snapshot(&self) -> Self::Snapshot;
    fn restore(&mut self, value: Self::Snapshot) -> Result<(), String>;
    /// Optional per-instance revision. Increment it on every persistent edit.
    /// The default always sends the full snapshot.
    fn snapshot_version(&self) -> Option<u64> {
        None
    }
}

#[derive(Default)]
pub struct Local<T>(pub(crate) T);

#[derive(Deserialize)]
#[serde(untagged)]
pub enum LocalMessage<M, S> {
    Restore { restore: S },
    Event(UiEvent<M>),
}

#[derive(Serialize)]
pub struct LocalFrame<M, S> {
    pub scene: Scene<M>,
    pub snapshot: S,
}

impl<T: LocalState> Local<T> {
    pub(crate) fn apply(
        &mut self,
        event: LocalMessage<T::Action, T::Snapshot>,
    ) -> Result<(), String> {
        match event {
            LocalMessage::Restore { restore } => self.0.restore(restore),
            LocalMessage::Event(event) => self.0.handle(event),
        }
    }
}

impl<T: LocalState> App for Local<T> {
    type Message = LocalMessage<T::Action, T::Snapshot>;
    type Frame = LocalFrame<T::Action, T::Snapshot>;
    fn update(&mut self, event: Self::Message) -> Result<Self::Frame, String> {
        self.apply(event)?;
        Ok(LocalFrame {
            scene: self.0.body(),
            snapshot: self.0.snapshot(),
        })
    }
}

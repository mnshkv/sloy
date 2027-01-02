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

// A tagged decoder reads the snapshot once, directly into the app's type.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum LocalWire<M, S> {
    Restore(S),
    Action(M),
    Input(M, String),
    Toggle(M, bool),
}

#[derive(Deserialize)]
#[serde(from = "LocalWire<M, S>")]
pub enum LocalMessage<M, S> {
    Restore { restore: S },
    Event(UiEvent<M>),
}

impl<M, S> From<LocalWire<M, S>> for LocalMessage<M, S> {
    fn from(value: LocalWire<M, S>) -> Self {
        match value {
            LocalWire::Restore(restore) => Self::Restore { restore },
            LocalWire::Action(action) => Self::Event(UiEvent::Action(action)),
            LocalWire::Input(action, value) => Self::Event(UiEvent::Input(action, value)),
            LocalWire::Toggle(action, value) => Self::Event(UiEvent::Toggle(action, value)),
        }
    }
}

#[derive(Serialize)]
pub struct LocalFrame<M, S> {
    pub scene: Scene<M>,
    pub snapshot: S,
}

impl<M: Serialize, S: Serialize> crate::wire_out::Wire for LocalFrame<M, S> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        w.field_val(crate::wire_out::k!("scene"), &self.scene);
        w.field_serde(crate::wire_out::k!("snapshot"), &self.snapshot);
        w.byte(b'}');
    }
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

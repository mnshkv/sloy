//! Durable, keyed state for applications too large for a Local snapshot.
//! The empty collection is the startup index. All other collections are
//! loaded on demand. A single frame's writes commit together in IndexedDB.
use crate::wire_out::{Wire, Writer, k};
use crate::{App, Retained, Scene, UiApp, UiEvent, retained::RetainedApp, state::root};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

/// Keys are unique within each collection. Restore validates their values in Rust.
pub type Records<R> = Vec<(String, R)>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Change<R> {
    Put(String, String, R),
    Remove(String, String),
    Clear(String),
    KeepFiles(String, Vec<String>),
}

#[derive(Debug, Serialize)]
struct RecordQuery {
    text: String,
    prefix: String,
    fields: Vec<String>,
}

impl<R: Serialize> Wire for Change<R> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Put(collection, key, value) => {
                w.raw(b"{\"put\":[");
                w.str_val(collection);
                w.sep();
                w.str_val(key);
                w.sep();
                w.serde_val(value);
                w.raw(b"]}");
            }
            Self::Remove(collection, key) => {
                w.raw(b"{\"remove\":[");
                w.str_val(collection);
                w.sep();
                w.str_val(key);
                w.raw(b"]}");
            }
            Self::Clear(collection) => {
                w.raw(b"{\"clear\":");
                w.str_val(collection);
                w.byte(b'}');
            }
            Self::KeepFiles(collection, keep) => {
                w.raw(b"{\"keepFiles\":[");
                w.str_val(collection);
                w.sep();
                keep.write_wire(w);
                w.raw(b"]}");
            }
        }
    }
}

impl Wire for RecordQuery {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("text"), &self.text);
        w.field_str(k!("prefix"), &self.prefix);
        w.field_val(k!("fields"), &self.fields);
        w.byte(b'}');
    }
}

/// Outbox drained by `Stored` after a successful event. Data never crosses the
/// bridge again merely because another part of the scene was redrawn.
#[derive(Debug, Serialize)]
pub struct Changes<R> {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    writes: Vec<Change<R>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    load: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    search: Option<RecordQuery>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    idle: bool,
    #[serde(skip)]
    pub(crate) preserve_scene: bool,
}

impl<R> Default for Changes<R> {
    fn default() -> Self {
        Self {
            writes: vec![],
            load: None,
            search: None,
            idle: false,
            preserve_scene: false,
        }
    }
}

impl<R: Serialize> Wire for Changes<R> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        if !self.writes.is_empty() {
            w.field_val(k!("writes"), &self.writes);
        }
        w.field_opt_str(k!("load"), &self.load);
        w.field_opt_val(k!("search"), self.search.as_ref());
        w.field_true(k!("idle"), self.idle);
        w.byte(b'}');
    }
}

impl<R> Changes<R> {
    // The test host consumes the same ordered writes as the browser, without
    // draining them from the frame or decoding a second copy of the protocol.
    pub(crate) fn writes(&self) -> &[Change<R>] {
        &self.writes
    }
    pub fn put(&mut self, key: impl ToString, value: R) {
        self.put_in("", key, value)
    }
    pub fn remove(&mut self, key: impl ToString) {
        self.remove_in("", key)
    }
    pub fn put_in(&mut self, collection: impl Into<String>, key: impl ToString, value: R) {
        self.writes
            .push(Change::Put(collection.into(), key.to_string(), value));
    }
    pub fn remove_in(&mut self, collection: impl Into<String>, key: impl ToString) {
        self.writes
            .push(Change::Remove(collection.into(), key.to_string()));
    }
    /// Delete this collection's records and files, leaving other collections intact.
    pub fn clear(&mut self, collection: impl Into<String>) {
        self.writes.push(Change::Clear(collection.into()));
    }
    /// Reclaim files no longer referenced by a document after closing its undo history.
    pub fn keep_files(&mut self, collection: impl Into<String>, ids: Vec<String>) {
        self.writes.push(Change::KeepFiles(collection.into(), ids));
    }
    /// Ask for one collection after earlier writes finish. The latest request
    /// wins. Confirm the current selection in `RecordState::loaded`.
    pub fn load(&mut self, collection: impl Into<String>) {
        self.load = Some(collection.into());
    }
    /// Match text in the named JSON fields, including nested objects and
    /// arrays. The host scans collections beginning with the prefix in
    /// bounded batches. Only matching collection names cross back into Rust.
    /// Use an empty query to cancel an earlier search.
    pub fn search(&mut self, text: impl Into<String>, prefix: impl Into<String>, fields: &[&str]) {
        self.search = Some(RecordQuery {
            text: text.into(),
            prefix: prefix.into(),
            fields: fields.iter().map(|name| (*name).into()).collect(),
        });
    }
    /// Schedule one RecordState::idle callback when the browser has time.
    /// Requests coalesce. Keep each slice small and schedule the next slice
    /// from that callback if there is more work.
    pub fn request_idle(&mut self) {
        self.idle = true;
    }
    /// Only for events already reflected in the host, such as native text
    /// input with no other visible effects. Skip projection and reconciliation
    /// for this event only. Full renders and first mounts are never skipped.
    pub fn preserve_scene(&mut self) {
        self.preserve_scene = true;
    }
    pub fn is_empty(&self) -> bool {
        self.writes.is_empty() && self.load.is_none() && self.search.is_none() && !self.idle
    }
}

pub trait RecordState: UiApp {
    type Record: Serialize + DeserializeOwned;
    fn changes(&mut self) -> &mut Changes<Self::Record>;
    fn restore(&mut self, index: Records<Self::Record>) -> Result<(), String>;
    /// Optional, short preparation step. No guarantee of execution while hidden.
    fn idle(&mut self) -> Result<(), String> {
        Ok(())
    }
    fn matches(&mut self, _query: String, _collections: Vec<String>) -> Result<(), String> {
        Err("Unexpected search results".into())
    }
    fn loaded(
        &mut self,
        _collection: String,
        _records: Records<Self::Record>,
    ) -> Result<(), String> {
        Err("Unexpected collection".into())
    }
}

#[derive(Default)]
pub struct Stored<T>(pub T);

// Decode the outer key before deserializing its payload. An untagged enum
// buffers the whole index as a second, generic representation in Wasm.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum RecordWire<M, R> {
    Restore(Records<R>),
    Loaded(String, Records<R>),
    Matches(String, Vec<String>),
    Idle,
    Action(M),
    Input(M, String),
    Toggle(M, bool),
}

#[derive(Deserialize)]
#[serde(from = "RecordWire<M, R>")]
pub enum RecordMessage<M, R> {
    Restore { restore: Records<R> },
    Loaded { loaded: (String, Records<R>) },
    Matches { matches: (String, Vec<String>) },
    Idle,
    Event(UiEvent<M>),
}

impl<M, R> From<RecordWire<M, R>> for RecordMessage<M, R> {
    fn from(value: RecordWire<M, R>) -> Self {
        match value {
            RecordWire::Restore(restore) => Self::Restore { restore },
            RecordWire::Loaded(name, rows) => Self::Loaded {
                loaded: (name, rows),
            },
            RecordWire::Matches(query, names) => Self::Matches {
                matches: (query, names),
            },
            RecordWire::Idle => Self::Idle,
            RecordWire::Action(action) => Self::Event(UiEvent::Action(action)),
            RecordWire::Input(action, value) => Self::Event(UiEvent::Input(action, value)),
            RecordWire::Toggle(action, value) => Self::Event(UiEvent::Toggle(action, value)),
        }
    }
}

#[derive(Serialize)]
pub struct RecordFrame<M, R> {
    pub scene: Scene<M>,
    #[serde(skip_serializing_if = "Changes::is_empty")]
    pub changes: Changes<R>,
}

impl<M: Serialize, R: Serialize> Wire for RecordFrame<M, R> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_val(k!("scene"), &self.scene);
        if !self.changes.is_empty() {
            w.field_val(k!("changes"), &self.changes);
        }
        w.byte(b'}');
    }
}

impl<T: RecordState> Stored<T> {
    fn apply(
        &mut self,
        event: RecordMessage<T::Action, T::Record>,
    ) -> Result<Changes<T::Record>, String> {
        let result = match event {
            RecordMessage::Restore { restore } => self.0.restore(restore),
            RecordMessage::Loaded {
                loaded: (name, records),
            } => self.0.loaded(name, records),
            RecordMessage::Matches {
                matches: (query, names),
            } => self.0.matches(query, names),
            RecordMessage::Idle => self.0.idle(),
            RecordMessage::Event(event) => self.0.handle(event),
        };
        // A rejected event must not leave writes for an unrelated future action.
        let changes = std::mem::take(self.0.changes());
        result?;
        Ok(changes)
    }
}

impl<T: RecordState> App for Stored<T> {
    type Message = RecordMessage<T::Action, T::Record>;
    type Frame = RecordFrame<T::Action, T::Record>;
    fn update(&mut self, event: Self::Message) -> Result<Self::Frame, String> {
        let changes = self.apply(event)?;
        Ok(RecordFrame {
            scene: self.0.body_with(&Retained::default()),
            changes,
        })
    }
}
// Changes have the same wire representation in both cases. Keep a single
// frame so growing the scene does not require a separate heap allocation.
#[derive(Serialize)]
struct StoredUpdate<M, R> {
    #[serde(flatten)]
    projection: root::Projection<M>,
    #[serde(skip_serializing_if = "Changes::is_empty")]
    changes: Changes<R>,
}

impl<M: Serialize, R: Serialize> Wire for StoredUpdate<M, R> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.projection.write_fields(w);
        if !self.changes.is_empty() {
            w.field_val(k!("changes"), &self.changes);
        }
        w.byte(b'}');
    }
}

impl<T: RecordState> RetainedApp for Stored<T> {
    const TRACK_BODY: bool = T::TRACK_VIEW;

    fn render(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<T>, String> {
        let changes = self.apply(event)?;
        let scene = retained.project_scene(changes.preserve_scene, || self.0.body_with(retained));
        Ok(StoredUpdate {
            projection: root::Projection::scene(scene),
            changes,
        })
    }

    fn render_mounted(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<T>, String>
    where
        Self: 'static,
    {
        let restore = matches!(event, RecordMessage::Restore { .. });
        let edit = matches!(
            event,
            RecordMessage::Event(UiEvent::Input(..) | UiEvent::Toggle(..))
        );
        let changes = self.apply(event)?;
        Ok(StoredUpdate {
            projection: root::project_ui(&self.0, retained, changes.preserve_scene, restore, edit),
            changes,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Page, View};
    use serde_json::{from_value, json, to_value};
    #[derive(Default)]
    struct Model {
        changes: Changes<u32>,
        total: u32,
    }
    impl UiApp for Model {
        type Action = u32;
        fn handle(&mut self, event: UiEvent<u32>) -> Result<(), String> {
            if let UiEvent::Action(value) = event {
                self.changes.put("index", value);
                if value == 0 {
                    return Err("bad".into());
                }
                self.changes.put_in("item", "count", value);
                self.changes.remove_in("item", "old");
                self.changes.load("item");
            }
            Ok(())
        }
        fn body(&self) -> Scene<u32> {
            Page::new("Page", View::text(self.total.to_string())).into()
        }
    }
    impl RecordState for Model {
        type Record = u32;
        fn changes(&mut self) -> &mut Changes<u32> {
            &mut self.changes
        }
        fn restore(&mut self, rows: Records<u32>) -> Result<(), String> {
            self.total = rows.into_iter().map(|(_, n)| n).sum();
            Ok(())
        }
        fn loaded(&mut self, name: String, rows: Records<u32>) -> Result<(), String> {
            assert_eq!(name, "item");
            self.restore(rows)
        }
    }
    #[test]
    fn only_an_acknowledged_scene_can_be_omitted_from_a_retained_frame() {
        let mut app = Stored::<Model>::default();
        let mut retained = Retained::default();
        app.0.changes.preserve_scene();
        let full = to_value(app.render(RecordMessage::Idle, &retained).unwrap()).unwrap();
        assert!(full.get("scene").is_some());
        assert!(full.get("unchanged").is_none());
        assert!(full.get("changes").is_none());
        retained.scene = true;
        app.0.changes.preserve_scene();
        app.0.changes.load("notes");
        let delta = to_value(app.render(RecordMessage::Idle, &retained).unwrap()).unwrap();
        assert_eq!(delta, json!({"unchanged":true,"changes":{"load":"notes"}}));
    }

    #[test]
    fn output_contains_only_accepted_changes_and_requested_pages() {
        let mut app = Stored::<Model>::default();
        let mut step = |v| {
            app.update(from_value(v).unwrap())
                .map(|r| to_value(r).unwrap())
        };
        assert_eq!(
            step(json!({"restore":[["a",1],["b",2]]})).unwrap()["scene"]["body"]["text"],
            "3"
        );
        assert!(step(json!({"action":0})).is_err());
        let frame = step(json!({"action":7})).unwrap();
        assert_eq!(
            frame["changes"],
            json!({
               "writes":[{"put":["","index",7]},{"put":["item","count",7]},{"remove":["item","old"]}],
               "load":"item"
            })
        );
        let frame = step(json!({"loaded":["item",[["count",7]]]})).unwrap();
        assert!(frame.get("changes").is_none());
        assert_eq!(frame["scene"]["body"]["text"], "7");
    }
}

//! A host can acknowledge specific view revisions after applying a frame.
//! No previous scene, renderer state or pointers are stored in Wasm.
use crate::wire_out::{Wire, Writer, k};
use crate::{App, Local, LocalMessage, LocalState, UiApp, UiEvent, View, state::root};
use serde::{Deserialize, Serialize};

#[cfg(test)]
mod mounted;
mod versions;
use versions::ViewVersions;

/// Revisions acknowledged by this mounted host. Default creates a complete
/// scene suitable for tests, native consumers and the original bridge.
#[derive(Default, Deserialize)]
pub struct Retained {
    pub(crate) views: Option<ViewVersions>,
    snapshot: Option<String>,
    #[serde(default)]
    pub(crate) scene: bool,
    /// A host supporting independent regions sends "" until it has applied
    /// a tracked scene, then echoes its opaque root revision.
    pub(crate) root: Option<String>,
    /// Only a host that retains the last applied rows can accept sparse edits.
    #[serde(default, rename = "rowChanges")]
    pub(crate) row_changes: bool,
    /// The host also supports sparse edits in plain rows, lists and cards.
    #[serde(default, rename = "keyedChanges")]
    pub(crate) keyed_changes: bool,
    /// The host can expand plain keyed rows in a complete selection body.
    #[serde(default, rename = "compactRows")]
    pub(crate) compact_rows: bool,
    /// Resolve an independently retained search in the page's search slot.
    #[serde(default, rename = "pageSearch")]
    pub(crate) page_search: bool,
}

impl Retained {
    pub(crate) fn for_test_host(cache: &crate::Observation, root: Option<&str>) -> Self {
        Self {
            views: Some(ViewVersions::from_sorted(cache.versions())),
            scene: root.is_some(),
            root: Some(root.unwrap_or_default().into()),
            row_changes: true,
            keyed_changes: true,
            page_search: true,
            ..Self::default()
        }
    }

    /// Use a unique name within the scene. Change the revision whenever any
    /// visible data OR action captured by the subtree changes.
    pub fn view<M>(
        &self,
        name: &str,
        version: impl ToString,
        build: impl FnOnce() -> View<M>,
    ) -> View<M> {
        let Some(views) = &self.views else {
            return build();
        };
        let version = version.to_string();
        let body = (views.get(name) != Some(version.as_str())).then(|| Box::new(build()));
        View::Retained {
            name: name.into(),
            version,
            body,
        }
    }
}

#[derive(Deserialize)]
pub(crate) struct Request<M> {
    pub event: M,
    pub retained: Retained,
}

#[allow(private_bounds)]
pub(crate) trait RetainedApp: App {
    const TRACK_BODY: bool = false;

    fn render(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<Self>, String>;

    fn render_mounted(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<Self>, String>
    where
        Self: 'static,
    {
        self.render(event, retained)
    }
}

// Raw UiApp hosts expect a Scene at the top level. Only hosts that send a
// root acknowledgement understand the envelope used for independent regions.
#[derive(Serialize)]
#[serde(untagged)]
enum UiUpdate<M> {
    Scene(crate::Scene<M>),
    Tracked(root::Projection<M>),
}

impl<M: Serialize> Wire for UiUpdate<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Scene(scene) => scene.write_wire(w),
            Self::Tracked(projection) => projection.write_wire(w),
        }
    }
}

impl<T: UiApp> RetainedApp for T {
    const TRACK_BODY: bool = T::TRACK_VIEW;

    fn render(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<T>, String> {
        self.handle(event)?;
        Ok(self.body_with(retained))
    }

    fn render_mounted(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<T>, String>
    where
        Self: 'static,
    {
        let native_edit = !matches!(event, UiEvent::Action(_));
        self.handle(event)?;
        if retained.root.is_none() {
            return Ok(UiUpdate::Scene(self.body_with(retained)));
        }
        Ok(UiUpdate::Tracked(root::project_ui(
            self,
            retained,
            false,
            false,
            native_edit,
        )))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalUpdate<M, S> {
    #[serde(flatten)]
    projection: root::Projection<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<S>,
    snapshot_version: Option<String>,
}

impl<M: Serialize, S: Serialize> Wire for LocalUpdate<M, S> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.projection.write_fields(w);
        w.field_opt_serde(k!("snapshot"), self.snapshot.as_ref());
        w.field_null_str(k!("snapshotVersion"), self.snapshot_version.as_deref());
        w.byte(b'}');
    }
}

impl<T: LocalState> RetainedApp for Local<T> {
    const TRACK_BODY: bool = T::TRACK_VIEW;

    fn render(
        &mut self,
        event: Self::Message,
        retained: &Retained,
    ) -> Result<impl Wire + Serialize + use<T>, String> {
        self.update_local(event, retained, |app, _, _| {
            root::Projection::scene(Some(app.body_with(retained)))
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
        self.update_local(event, retained, |app, restore, edit| {
            root::project_ui(app, retained, false, restore, edit)
        })
    }
}

impl<T: LocalState> Local<T> {
    fn update_local(
        &mut self,
        event: LocalMessage<T::Action, T::Snapshot>,
        retained: &Retained,
        project: impl FnOnce(&T, bool, bool) -> root::Projection<T::Action>,
    ) -> Result<LocalUpdate<T::Action, T::Snapshot>, String> {
        let restore = matches!(event, LocalMessage::Restore { .. });
        let edit = matches!(
            event,
            LocalMessage::Event(UiEvent::Input(..) | UiEvent::Toggle(..))
        );
        self.apply(event)?;
        let snapshot_version = self.0.snapshot_version().map(|n| n.to_string());
        let changed = snapshot_version.is_none() || snapshot_version != retained.snapshot;
        Ok(LocalUpdate {
            projection: project(&self.0, restore, edit),
            snapshot: changed.then(|| self.0.snapshot()),
            snapshot_version,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Bridge, Page, Scene, UiEvent};
    use serde_json::{Value, json};
    use std::cell::Cell;

    #[derive(Default)]
    struct Model {
        data: u64,
        builds: Cell<u32>,
        saves: Cell<u32>,
    }

    impl UiApp for Model {
        type Action = u64;
        fn handle(&mut self, event: UiEvent<u64>) -> Result<(), String> {
            match event {
                UiEvent::Action(n) => self.data = n,
                _ => return Err("wrong event".into()),
            }
            Ok(())
        }
        fn body(&self) -> Scene<u64> {
            self.body_with(&Retained::default())
        }
        fn body_with(&self, retained: &Retained) -> Scene<u64> {
            Page::new(
                "Page",
                retained.view("counter", self.data, || {
                    self.builds.set(self.builds.get() + 1);
                    View::text(self.data.to_string())
                }),
            )
            .into()
        }
    }
    impl LocalState for Model {
        type Snapshot = u64;
        fn snapshot_version(&self) -> Option<u64> {
            Some(self.data)
        }
        fn snapshot(&self) -> u64 {
            self.saves.set(self.saves.get() + 1);
            self.data
        }
        fn restore(&mut self, value: u64) -> Result<(), String> {
            self.data = value;
            Ok(())
        }
    }
    fn send<A: RetainedApp>(bridge: &mut Bridge<A>, request: Value) -> Value {
        bridge.input = serde_json::to_vec(&request).unwrap();
        bridge.send_retained();
        serde_json::from_slice(&bridge.output).unwrap()
    }

    #[test]
    fn revisions_are_acked_independently_and_never_needed_by_plain_send() {
        let mut bridge = Bridge::<Local<Model>>::default();
        let value = u64::MAX; // Revisions are strings, even beyond JS safe integers.
        let version = value.to_string();
        let ack = json!({"counter":version});
        let first = send(
            &mut bridge,
            json!({"event":{"restore":value},"retained":{"views":{}}}),
        );
        assert_eq!(first["ok"]["scene"]["body"]["body"]["text"], version);
        assert_eq!(first["ok"]["snapshotVersion"], version);
        assert_eq!(first["ok"]["snapshot"], value);
        let next = send(
            &mut bridge,
            json!({"event":{"action":value},"retained":{"views":ack}}),
        );
        assert_eq!(
            next["ok"]["scene"]["body"],
            json!({"kind":"retained","name":"counter","version":version})
        );
        assert_eq!(next["ok"]["snapshot"], value);
        let saved = send(
            &mut bridge,
            json!({"event":{"action":value},"retained":{"views":ack,"snapshot":version}}),
        );
        assert!(saved["ok"].get("snapshot").is_none());
        assert_eq!(bridge.app.0.builds.get(), 1);
        assert_eq!(bridge.app.0.saves.get(), 2);
        let changed = send(
            &mut bridge,
            json!({"event":{"action":2},"retained":{"views":ack,"snapshot":version}}),
        );
        assert_eq!(changed["ok"]["scene"]["body"]["body"]["text"], "2");
        assert_eq!(changed["ok"]["snapshot"], 2);
        bridge.input = br#"{"action":2}"#.to_vec();
        bridge.send();
        let full: Value = serde_json::from_slice(&bridge.output).unwrap();
        assert_eq!(
            full["ok"]["scene"]["body"],
            json!({"kind":"text","text":"2"})
        );
        assert_eq!(full["ok"]["snapshot"], 2);
        assert_eq!(bridge.app.0.builds.get(), 3);
        assert_eq!(bridge.app.0.saves.get(), 4);
    }

    #[test]
    fn unacknowledged_scene_and_bad_requests_do_not_poison_the_next_frame() {
        let mut bridge = Bridge::<Model>::default();
        let event = json!({"action":7});
        assert!(send(&mut bridge, json!({"event":event}))["error"].is_string());
        let first = send(&mut bridge, json!({"event":event,"retained":{"views":{}}}));
        let retry = send(&mut bridge, json!({"event":event,"retained":{"views":{}}}));
        assert_eq!(retry, first);
        assert_eq!(bridge.app.builds.get(), 2);
        let no_change = send(
            &mut bridge,
            json!({"event":event,"retained":{"views":{"counter":"7"}}}),
        );
        assert_eq!(no_change["ok"]["body"]["kind"], "retained");
        assert!(no_change["ok"]["body"].get("body").is_none());
        assert_eq!(bridge.app.builds.get(), 2);
    }
}

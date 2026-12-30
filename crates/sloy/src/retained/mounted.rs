use super::*;
use crate::{Bridge, Changes, Observation, Page, RecordState, Records, Scene, State, Stored};
use serde_json::{Value, json};
use std::cell::Cell;

#[derive(Default)]
struct Model {
    title: State<String>,
    saved: State<bool>,
    calls: Cell<u32>,
    changes: Changes<bool>,
}

impl UiApp for Model {
    type Action = String;
    const TRACK_VIEW: bool = true;

    fn handle(&mut self, event: UiEvent<String>) -> Result<(), String> {
        match event {
            UiEvent::Input(_, value) => {
                self.title.set(value.trim().to_owned());
            }
            UiEvent::Toggle(_, value) => {
                self.saved.set(value);
                self.changes.put("saved", value);
            }
            UiEvent::Action(command) if command == "fail" => return Err("rejected".into()),
            UiEvent::Action(_) => {}
        }
        Ok(())
    }
    fn body(&self) -> Scene<String> {
        self.calls.set(self.calls.get() + 1);
        let title = self.select_value(|m| m.title.get().is_empty());
        Page::new(
            if title { "New" } else { "Edit" },
            View::column([
                self.region("field", |m| {
                    View::field("Name", m.title.get(), "name".into())
                }),
                self.select_region(
                    "flag",
                    |m| *m.saved.get(),
                    |_, &on| View::toggle("Save", on, "save".into()),
                ),
            ]),
        )
        .into()
    }
}

impl LocalState for Model {
    type Snapshot = bool;
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.saved.revision())
    }
    fn snapshot(&self) -> bool {
        *self.saved.get()
    }
    fn restore(&mut self, value: bool) -> Result<(), String> {
        self.saved.set(value);
        Ok(())
    }
}
impl RecordState for Model {
    type Record = bool;
    fn changes(&mut self) -> &mut Changes<bool> {
        &mut self.changes
    }
    fn restore(&mut self, _: Records<bool>) -> Result<(), String> {
        Ok(())
    }
}

#[derive(Default)]
struct Host<A: App> {
    bridge: Bridge<A>,
    cache: Observation,
    root: String,
    snapshot: Option<String>,
}
impl<A: RetainedApp + 'static> Host<A> {
    fn send(&mut self, event: Value, ack: Value) -> Value {
        self.bridge.input = serde_json::to_vec(&json!({"event": event,"retained":ack})).unwrap();
        self.bridge.send_mounted(&mut self.cache);
        serde_json::from_slice(&self.bridge.output).unwrap()
    }
    fn step(&mut self, event: Value) -> Value {
        self.step_with_search(event, false)
    }
    fn step_with_search(&mut self, event: Value, page_search: bool) -> Value {
        let mut ack = json!({"root":self.root, "views":{}, "scene":!self.root.is_empty(), "snapshot":self.snapshot});
        if page_search {
            ack["pageSearch"] = json!(true);
        }
        for (key, version) in self.cache.versions() {
            ack["views"][key] = json!(version);
        }
        let mut result = self.send(event, ack);
        assert!(result.get("ok").is_some(), "{result}");
        if let Some(token) = result["ok"]["root"].as_str() {
            self.root = token.to_owned();
        }
        result["ok"].take()
    }
}

#[derive(Default)]
struct Finder {
    query: State<String>,
    calls: Cell<u32>,
    map_actions: bool,
}

impl UiApp for Finder {
    type Action = String;
    const TRACK_VIEW: bool = true;

    fn handle(&mut self, event: UiEvent<String>) -> Result<(), String> {
        if let UiEvent::Input(_, value) = event {
            self.query.set(value);
        }
        Ok(())
    }
    fn body(&self) -> Scene<String> {
        self.calls.set(self.calls.get() + 1);
        let page = Page::new("Find", View::text("List"));
        let page = self.search_region("find", page, |app| {
            crate::Search::new("Query", app.query.get(), "input".into())
                .toolbar_on_wide(true)
                .submit("submit".into())
        });
        if self.map_actions {
            let prefix = format!("{}.", self.calls.get());
            return page.map(|action| format!("{prefix}{action}")).into();
        }
        page.into()
    }
}

#[test]
fn page_search_retains_the_binding_only_for_a_supporting_host() {
    let mut host = Host::<Finder>::default();
    let edit = |text| json!({"input":["input",text]});
    let full = host.step(edit("A"));
    assert_eq!(full["scene"]["search"]["value"], "A");
    assert_eq!(full["scene"]["body"]["kind"], "text");
    let initial = host.step_with_search(edit("A"), true);
    let body = &initial["scene"]["body"];
    assert_eq!(body["kind"], "pageSearch");
    assert_eq!(body["body"]["text"], "List");
    assert_eq!(body["search"]["body"]["name"], "@/4:find");
    assert!(initial["scene"].get("search").is_none());

    let change = host.step_with_search(edit("ABC"), true);
    assert_eq!(host.bridge.app.calls.get(), 2);
    assert!(change.get("scene").is_none());
    let patch = &change["regions"][0];
    assert_eq!(patch["name"], "@/4:find");
    assert_eq!(
        patch["body"],
        json!({
            "kind":"searchField", "label":"Query", "value":"ABC", "on":"input",
            "submit":"submit", "toolbarOnWide":true,
        })
    );
    let plain = host.step(edit("ABC"));
    assert_eq!(plain["scene"]["search"]["value"], "ABC");
    assert_eq!(host.step(edit("ABCD"))["scene"]["search"]["value"], "ABCD");
    assert_eq!(host.bridge.app.calls.get(), 4);
}

#[test]
fn mapped_page_search_reenters_the_mapper_on_change() {
    let mut host = Host::<Finder>::default();
    host.bridge.app.map_actions = true;
    for i in 1..=2 {
        let frame = host.step_with_search(json!({"input":["query",i.to_string()]}), true);
        let search = &frame["scene"]["body"]["search"]["body"]["body"];
        assert_eq!(search["on"], format!("{i}.input"));
        assert_eq!(search["submit"], format!("{i}.submit"));
    }
}

#[test]
fn ui_updates_regions_or_reconciles_without_body_and_recovers_after_a_rejection() {
    let mut host = Host::<Model>::default();
    assert_eq!(
        host.step(json!({"action":"start"}))["scene"]["title"],
        "New"
    );
    assert_eq!(
        host.step(json!({"input":["name","A"]}))["scene"]["title"],
        "Edit"
    );
    let edit = host.step(json!({"input":["name","AB"]}));
    assert_eq!(edit["regions"][0]["name"], "@/5:field");
    assert_eq!(edit["regions"][0]["body"]["value"], "AB");
    assert_eq!(edit["regions"].as_array().unwrap().len(), 1);
    assert_eq!(
        host.step(json!({"input":["name","AB "]}))["regions"],
        json!([])
    );
    assert_eq!(
        host.step(json!({"action":"noop"})),
        json!({"unchanged":true})
    );
    assert_eq!(host.bridge.app.calls.get(), 2);
    let error = host.send(
        json!({"action":"fail"}),
        json!({"views":{},"root":host.root}),
    );
    assert_eq!(error["error"], "rejected");
    assert_eq!(
        host.step(json!({"action":"retry"}))["scene"]["title"],
        "Edit"
    );
    assert_eq!(host.bridge.app.calls.get(), 3);
}

#[test]
fn a_plain_model_can_invalidate_its_readers_without_rebuilding_the_page() {
    #[derive(Default)]
    struct Draft {
        text: String,
        changed: State<()>,
        calls: Cell<u32>,
    }

    impl UiApp for Draft {
        type Action = String;
        const TRACK_VIEW: bool = true;

        fn handle(&mut self, event: UiEvent<String>) -> Result<(), String> {
            if let UiEvent::Input(_, text) = event
                && text != self.text
            {
                self.text = text;
                self.changed.invalidate();
            }
            Ok(())
        }

        fn body(&self) -> Scene<String> {
            self.calls.set(self.calls.get() + 1);
            let blank = self.select_value(|app| {
                app.changed.revision();
                app.text.is_empty()
            });
            let draft = self.region("draft", |app| {
                app.changed.revision();
                View::field("Draft", &app.text, "edit".into())
            });
            Page::new(if blank { "New" } else { "Edit" }, draft).into()
        }
    }

    let mut host = Host::<Draft>::default();
    let edit = |value| json!({"input":["edit", value]});
    assert_eq!(host.step(edit(""))["scene"]["title"], "New");
    assert_eq!(host.step(edit("A"))["scene"]["title"], "Edit");
    let change = host.step(edit("AB"));
    assert!(change.get("scene").is_none());
    assert_eq!(change["regions"][0]["name"], "@/5:draft");
    assert_eq!(change["regions"][0]["body"]["value"], "AB");
    assert_eq!(host.step(edit("AB"))["regions"], json!([]));
    assert_eq!(host.bridge.app.calls.get(), 2);
    assert_eq!(host.step(edit(""))["scene"]["title"], "New");
    assert_eq!(host.bridge.app.calls.get(), 3);
}

#[test]
fn local_retries_an_unsaved_snapshot_independently_of_the_scene() {
    let mut host = Host::<Local<Model>>::default();
    let start = host.step(json!({"restore":false}));
    host.snapshot = start["snapshotVersion"].as_str().map(str::to_owned);
    let changed = host.step(json!({"toggle":["save",true]}));
    assert_eq!(changed["regions"][0]["name"], "@/4:flag");
    assert_eq!(changed["snapshot"], true);
    let retry = host.step(json!({"action":"retry"}));
    assert_eq!(retry["unchanged"], true);
    assert_eq!(retry["snapshot"], true);
    host.snapshot = retry["snapshotVersion"].as_str().map(str::to_owned);
    assert!(
        host.step(json!({"action":"noop"}))
            .get("snapshot")
            .is_none()
    );
    assert_eq!(host.bridge.app.0.calls.get(), 1);
    assert!(host.step(json!({"restore":true})).get("scene").is_some());
    assert_eq!(host.bridge.app.0.calls.get(), 2);
}

#[test]
fn records_flush_writes_with_regions_and_with_rejected_native_edits() {
    let mut host = Host::<Stored<Model>>::default();
    host.step(json!({"restore":[]}));
    for count in [1, 0] {
        let edit = host.step(json!({"toggle":["save",true]}));
        assert_eq!(edit["regions"].as_array().unwrap().len(), count);
        assert_eq!(
            edit["changes"]["writes"][0]["put"],
            json!(["", "saved", true])
        );
    }
    assert_eq!(host.step(json!({"idle":null})), json!({"unchanged":true}));
    assert_eq!(host.bridge.app.0.calls.get(), 1);
}

#[test]
fn legacy_hosts_get_unwrapped_ui_and_self_contained_snapshots() {
    let mut host = Host::<Model>::default();
    let old = host.send(json!({"action":"start"}), json!({"views":{}}));
    assert_eq!(old["ok"]["kind"], "page");
    assert!(old["ok"].get("root").is_none());
    let mut local = Host::<Local<Model>>::default();
    let old = local.send(json!({"restore":true}), json!({"views":{}}));
    assert_eq!(old["ok"]["scene"]["kind"], "page");
    assert_eq!(old["ok"]["snapshot"], true);
    local.bridge.input = br#"{"action":"noop"}"#.to_vec();
    local.bridge.send();
    let full: Value = serde_json::from_slice(&local.bridge.output).unwrap();
    assert_eq!(full["ok"]["snapshot"], true);
    assert!(!full.to_string().contains("retained"));
    assert!(!full.to_string().contains("regions"));
}

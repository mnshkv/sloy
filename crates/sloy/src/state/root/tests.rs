use crate::testing::{TestApp, ViewUpdate};
use crate::{
    AppResult, Application, Bridge, Context, Observation, Page, Runtime, Scene, State, UiEvent,
    View,
};
use serde_json::{Value, json};
use std::cell::Cell;

#[derive(Default)]
struct Model {
    title: State<String>,
    values: [State<usize>; 2],
    hidden: State<usize>,
    recipient: State<usize>,
    plain: usize,
    calls: Cell<usize>,
    draws: [Cell<usize>; 2],
}

impl Application for Model {
    type Action = String;
    type Record = usize;
    const TRACK_VIEW: bool = true;

    fn update(&mut self, event: UiEvent<String>, cx: &mut Context<Self>) -> AppResult {
        if let UiEvent::Action(action) = event {
            match action.as_str() {
                "noop" => {
                    self.hidden.update(|n| *n += 1);
                }
                "save" => {
                    cx.records.put("hidden", *self.hidden.get());
                    cx.toast("saved");
                }
                "inspect" => {
                    let preview = View::<String>::component("row:0", || View::text("preview"));
                    assert!(
                        matches!(preview, View::Keyed { body, .. } if matches!(*body, View::Text { .. }))
                    );
                }
                "first" => {
                    self.values[0].set(1);
                }
                "both" => {
                    self.values[0].update(|n| *n += 1);
                    self.values[1].update(|n| *n += 1);
                }
                "replace" => self.values[1] = State::new(9),
                "rename" => {
                    self.title.set("new".into());
                }
                "hide" => {
                    self.title.set("hidden".into());
                }
                "plain" => {
                    self.plain += 1;
                    cx.invalidate_view();
                    cx.preserve_scene();
                }
                "preserve" => {
                    self.values[0].set(7);
                    cx.preserve_scene();
                }
                "reject" => {
                    self.title.set("after error".into());
                    cx.toast("bad");
                    return Err("rejected".into());
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn view(&self) -> Scene<String> {
        self.calls.set(self.calls.get() + 1);
        let title = self.title.get();
        if title == "indicator" {
            let unread = self.select_value(|app| {
                app.draws[0].set(app.draws[0].get() + 1);
                *app.values[app.hidden.get() % 2].get() > 0
            });
            let body = self.region("count", |app| {
                app.draws[1].set(app.draws[1].get() + 1);
                let count = app.select_value(|app| *app.values[1].get());
                View::text(count.to_string())
            });
            return Page::new(if unread { "New" } else { "Inbox" }, body).into();
        }
        if let Some(route) = title.strip_prefix("select:") {
            let target = format!("{route}/{}", self.plain);
            let badge = self.select_region(
                "badge",
                |app| {
                    app.draws[0].set(app.draws[0].get() + 1);
                    *app.values[app.hidden.get() % 2].get() > 0
                },
                move |app, unread| {
                    app.draws[1].set(app.draws[1].get() + 1);
                    View::button(
                        unread.to_string(),
                        format!("{target}/{}", app.recipient.get()),
                    )
                },
            );
            return Page::new(title, badge).into();
        }
        if title == "mapped" {
            let child = self.region("child", |app| {
                View::button("Open", app.values[0].get().to_string())
            });
            return Page::new(title, child.map(|action| format!("{title}/{action}"))).into();
        }
        if title == "nested" {
            let outer = self.region("outer", |app| {
                app.draws[0].set(app.draws[0].get() + 1);
                View::column([
                    app.region("nested", |app| View::text(app.values[0].get().to_string())),
                    View::select(
                        "even",
                        || app.values[1].get() % 2 == 0,
                        |even| {
                            app.draws[1].set(app.draws[1].get() + 1);
                            View::text(even.to_string())
                        },
                    ),
                ])
            });
            let ordinary = View::component("other", || View::text(self.hidden.get().to_string()));
            return Page::new(title, View::row([outer, ordinary])).into();
        }
        let rows = if title == "hidden" { 1 } else { 2 };
        let body = View::column((0..rows).map(|i| {
            self.region(format!("row:{i}"), move |app| {
                app.draws[i].set(app.draws[i].get() + 1);
                View::text(format!("{}-{}", app.plain, app.values[i].get()))
            })
        }));
        Page::new(title, body).into()
    }
}

#[derive(Default)]
struct Host {
    bridge: Bridge<Runtime<Model>>,
    cache: Observation,
    root: String,
}
impl Host {
    fn ack(&self) -> Value {
        let mut ack = json!({"views":{}, "scene":!self.root.is_empty(), "root":self.root,"keyedChanges":true});
        for (name, part) in &self.cache.saved {
            ack["views"][name] = json!(part.version);
        }
        ack
    }
    fn send(&mut self, event: Value, retained: Value) -> Value {
        self.bridge.input =
            serde_json::to_vec(&json!({ "event": event, "retained": retained })).unwrap();
        self.bridge.send_reactive(&mut self.cache);
        let reply: Value = serde_json::from_slice(&self.bridge.output).unwrap();
        if let Some(root) = reply["ok"]["root"].as_str() {
            self.root = root.to_owned();
        }
        reply
    }
    fn step(&mut self, event: Value) -> Value {
        let result = self.send(event, self.ack());
        assert!(result.get("ok").is_some(), "{result}");
        result["ok"].clone()
    }
    fn act(&mut self, event: &str) -> Value {
        self.step(json!({"action": event}))
    }
    fn calls(&self) -> [usize; 3] {
        let m = &self.bridge.app.model;
        [m.calls.get(), m.draws[0].get(), m.draws[1].get()]
    }
}

#[test]
fn tracked_test_app_runs_one_event_and_acknowledges_regions_without_reading_controls() -> AppResult
{
    use ViewUpdate::*;
    let mut app = TestApp::<Model>::with_storage(vec![], Default::default())?;
    assert_eq!(app.view_update(), None);
    app.track_updates()?;
    assert_eq!(app.view_update(), Some(&Scene));
    let calls = app.model().calls.get();
    app.action("noop".into())?;
    assert_eq!(app.view_update(), Some(&Unchanged));
    app.action("save".into())?;
    assert_eq!(app.toasts().collect::<Vec<_>>(), ["saved"]);
    assert_eq!(app.records("")?, [("hidden".to_owned(), 1)]);
    app.action("first".into())?;
    assert_eq!(app.view_update(), Some(&Regions(vec!["row:0".into()])));
    assert!(app.frame().scene.is_none());
    app.action("both".into())?;
    assert_eq!(
        app.view_update(),
        Some(&Regions(vec!["row:0".into(), "row:1".into()]))
    );
    app.input("edit".into(), "rejected")?;
    assert_eq!(app.view_update(), Some(&Reconcile));
    assert_eq!(app.model().calls.get(), calls);
    app.action("plain".into())?;
    assert_eq!(app.view_update(), Some(&Scene));
    assert_eq!(app.model().calls.get(), calls + 1);
    app.restart()?;
    assert_eq!(app.view_update(), Some(&Scene));
    assert_eq!(app.records("")?, [("hidden".to_owned(), 1)]);
    app.action("first".into())?;
    assert_eq!(app.view_update(), Some(&Regions(vec!["row:0".into()])));
    Ok(())
}

#[test]
fn tracked_test_app_recovers_from_failed_updates_and_isolates_other_mounts() -> AppResult {
    let mut left = TestApp::<Model>::start()?;
    let mut right = TestApp::<Model>::start()?;
    left.track_updates()?;
    right.track_updates()?;
    assert_eq!(left.action("reject".into()), Err("rejected".into()));
    assert_eq!(left.view_update(), None);
    assert_eq!(right.view_update(), Some(&ViewUpdate::Scene));
    right.action("first".into())?;
    assert_eq!(
        right.view_update(),
        Some(&ViewUpdate::Regions(vec!["row:0".into()]))
    );
    left.action("first".into())?;
    assert_eq!(left.view_update(), Some(&ViewUpdate::Scene));
    left.action("noop".into())?;
    assert_eq!(left.view_update(), Some(&ViewUpdate::Unchanged));
    Ok(())
}

#[test]
fn scene_values_follow_fresh_branches_and_only_invalidate_the_root_on_change() {
    let mut h = Host::default();
    h.bridge.app.model.title.set("indicator".into());
    assert_eq!(h.act("save")["scene"]["title"], "Inbox");
    let ack = h.ack();
    assert_eq!(h.act("noop"), json!({"unchanged":true}));
    assert_eq!(h.ack(), ack);
    assert_eq!(h.calls(), [1, 2, 1]);
    // The old branch is no longer observed, even though both were empty.
    assert_eq!(h.act("first"), json!({"unchanged":true}));
    assert_eq!(h.calls(), [1, 2, 1]);
    assert_eq!(h.act("replace")["scene"]["title"], "New");
    let patch = h.act("both");
    assert!(patch.get("scene").is_none());
    assert_eq!(patch["regions"][0]["body"]["text"], "10");
    assert_eq!(h.calls()[0], 2);
    // A same-result edit still reconciles the host's native field.
    h.bridge.app.model.hidden.set(2);
    let edit = h.step(json!({"input":["draft","reject"]}));
    assert_eq!(edit, json!({"root":h.root, "regions":[]}));
    h.bridge.app.model.values[0].set(0);
    assert_eq!(h.act("save")["scene"]["title"], "Inbox");
    assert_eq!(h.calls()[0], 3);
}

#[test]
fn scene_values_respect_preservation_explicit_invalidation_and_untracked_hosts() {
    let mut h = Host::default();
    h.bridge.app.model.title.set("indicator".into());
    h.act("save");
    assert_eq!(h.act("preserve"), json!({"unchanged":true}));
    assert_eq!(h.calls(), [1, 1, 1]);
    assert_eq!(h.act("save")["scene"]["title"], "New");
    assert_eq!(h.act("plain")["scene"]["title"], "New");
    assert_eq!(h.calls()[0], 3);
    h.bridge.app.model.values[0].set(0);
    let legacy = h.send(json!({"action":"save"}), json!({}));
    assert_eq!(legacy["ok"]["scene"]["title"], "Inbox");
    h.act("rename");
    let calls = h.calls();
    assert_eq!(h.act("noop"), json!({"unchanged":true}));
    assert_eq!(h.calls(), calls);
}

#[test]
fn direct_selector_renews_branch_dependencies_without_rebuilding_an_equal_button() {
    let mut h = Host::default();
    h.bridge.app.model.title.set("select:mail".into());
    let first = h.act("save");
    assert_eq!(first["scene"]["body"]["body"]["body"]["on"], "mail/0/0");
    let ack = h.ack();
    // The second folder has the same unread status. Rebind the dependencies
    // even though neither the host nor the builder should see an update.
    assert_eq!(h.act("noop"), json!({"unchanged":true}));
    assert_eq!(h.ack(), ack);
    assert_eq!(h.calls(), [1, 2, 1]);
    assert_eq!(h.act("first"), json!({"unchanged":true}));
    assert_eq!(h.calls(), [1, 2, 1]);
    let patch = h.act("replace");
    assert_eq!(patch["regions"][0]["name"], "@/5:badge");
    assert_eq!(patch["regions"][0]["body"]["text"], "true");
    assert_eq!(h.calls(), [1, 3, 2]);
    assert_eq!(h.act("both"), json!({"unchanged":true}));
    assert_eq!(h.calls(), [1, 4, 2]);
    // A read made only while building can change the action independently.
    h.bridge.app.model.recipient.set(3);
    let patch = h.act("save");
    assert_eq!(patch["regions"][0]["body"]["on"], "mail/0/3");
    assert_eq!(patch["commands"][0]["toast"], "saved");
    assert_eq!(h.calls(), [1, 4, 3]);
}

#[test]
fn selector_rebinds_captures_and_reconciles_unchanged_edits_on_the_current_root() {
    let mut h = Host::default();
    h.bridge.app.model.title.set("select:mail".into());
    h.act("save");
    h.bridge.app.model.title.set("select:work".into());
    let scene = h.act("save");
    assert_eq!(scene["scene"]["body"]["body"]["body"]["on"], "work/0/0");
    let scene = h.act("plain");
    assert_eq!(scene["scene"]["body"]["body"]["body"]["on"], "work/1/0");
    assert_eq!(h.calls(), [3, 3, 3]);
    h.bridge.app.model.values[0].update(|_| {});
    let root = h.root.clone();
    let edit = h.step(json!({"input":["edit","rejected"]}));
    assert_eq!(edit, json!({"root":root, "regions":[]}));
    assert_eq!(h.calls(), [3, 4, 3]);
    let patch = h.act("first");
    assert_eq!(patch["regions"][0]["body"]["on"], "work/1/0");
    let fallback = h.send(json!({"action":"save"}), json!({}));
    assert_eq!(fallback["ok"]["scene"]["body"]["body"]["on"], "work/1/0");
}

#[test]
fn mapped_actions_are_recomputed_by_the_enclosing_builder() {
    let mut host = Host::default();
    host.bridge.app.model.title.set("mapped".into());
    host.act("noop");
    assert_eq!(host.act("noop")["unchanged"], true);
    let scene = host.act("first");
    assert_eq!(scene["scene"]["body"]["body"]["body"]["on"], "mapped/1");
    assert_eq!(host.calls()[0], 2);
}

#[test]
fn nested_regions_share_the_outer_renderer_and_ordinary_components_still_refresh() {
    let mut host = Host::default();
    host.bridge.app.model.title.set("nested".into());
    host.act("save");
    assert_eq!(host.act("save")["unchanged"], true);
    let patch = host.act("first");
    assert_eq!(patch["regions"][0]["name"], "@/5:outer");
    assert_eq!(patch["regions"][0]["body"]["kind"], "rowChanges");
    assert_eq!(patch["regions"][0]["body"]["changes"][0][0], 0);
    assert_eq!(host.calls(), [1, 2, 1]);
    assert_eq!(host.cache.saved.len(), 4);
    let patch = host.act("replace");
    assert_eq!(
        patch["regions"][0]["body"]["children"][1]["body"]["body"]["text"],
        "false"
    );
    assert_eq!(host.calls(), [1, 3, 2]);
    let full = host.act("noop");
    assert_eq!(
        full["scene"]["body"]["children"][1]["body"]["body"]["text"],
        "1"
    );
    assert_eq!(host.calls(), [2, 4, 2]);
}

#[test]
fn only_the_readers_of_changed_state_run_and_effects_are_still_delivered() {
    let mut h = Host::default();
    assert!(h.act("noop")["scene"].is_object());
    assert_eq!(h.calls(), [1, 1, 1]);
    let stored = h.act("save");
    assert_eq!(stored["unchanged"], true);
    assert_eq!(stored["commands"][0]["toast"], "saved");
    assert_eq!(
        stored["changes"]["writes"][0]["put"],
        json!(["", "hidden", 1])
    );
    assert_eq!(h.act("noop"), json!({"unchanged":true}));
    assert_eq!(h.act("inspect"), json!({"unchanged":true}));
    let first = h.act("first");
    assert!(first.get("scene").is_none());
    assert_eq!(first["regions"][0]["body"]["text"], "0-1");
    assert_eq!(first["regions"].as_array().unwrap().len(), 1);
    assert_eq!(h.act("first"), json!({"unchanged":true}));
    assert_eq!(h.calls(), [1, 2, 1]);
    let both = h.act("both");
    assert_eq!(both["regions"][0]["body"]["text"], "0-2");
    assert_eq!(both["regions"][1]["body"]["text"], "0-1");
    assert_eq!(h.act("replace")["regions"][0]["body"]["text"], "0-9");
    assert_eq!(h.calls(), [1, 3, 3]);
    assert_eq!(
        h.act("plain")["scene"]["body"]["children"][1]["body"]["body"]["text"],
        "1-9"
    );
    assert_eq!(h.act("noop")["unchanged"], true);
    assert_eq!(h.calls(), [2, 4, 4]);
}

#[test]
fn root_reads_replace_the_registry_and_remove_invisible_dependencies() {
    let mut h = Host::default();
    h.act("noop");
    assert_eq!(h.act("hide")["scene"]["title"], "hidden");
    assert_eq!(h.cache.saved.len(), 1);
    assert_eq!(h.act("replace")["unchanged"], true);
    assert_eq!(h.calls(), [2, 2, 1]);
    let scene = h.act("rename");
    assert_eq!(
        scene["scene"]["body"]["children"][1]["body"]["body"]["text"],
        "0-9"
    );
    assert_eq!(h.calls(), [3, 3, 2]);
}

#[test]
fn native_rejection_reconciles_the_last_frame_while_preserve_is_explicit() {
    let mut h = Host::default();
    h.act("noop");
    for event in [
        json!({"input":["edit", "ignored"]}),
        json!({"toggle":["check", true]}),
    ] {
        let root = h.root.clone();
        assert_eq!(h.step(event), json!({"root":root,"regions":[]}));
    }
    assert_eq!(h.act("preserve"), json!({"unchanged":true}));
    assert_eq!(h.act("noop")["regions"][0]["body"]["text"], "0-7");
    assert_eq!(h.calls(), [1, 2, 1]);
}

#[test]
fn only_the_exact_mount_and_applied_scene_can_skip_view() {
    let mut h = Host::default();
    h.act("noop");
    let old = h.ack();
    h.act("first");
    let recovered = h.send(json!({"action":"noop"}), old);
    assert!(recovered["ok"]["scene"].is_object());
    let mut wrong = h.ack();
    wrong["root"] = json!("other");
    assert!(h.send(json!({"action":"noop"}), wrong)["ok"]["scene"].is_object());
    let mut lost = h.ack();
    lost["views"] = json!({});
    assert!(h.send(json!({"action":"noop"}), lost)["ok"]["scene"].is_object());
    let mut failed = h.ack();
    failed["scene"] = json!(false);
    assert!(h.send(json!({"action":"noop"}), failed)["ok"]["scene"].is_object());
    assert_eq!(h.calls(), [5, 6, 5]);
    let rejected = h.send(json!({"action":"reject"}), h.ack());
    assert_eq!(rejected["error"], "rejected");
    let retry = h.act("noop");
    assert_eq!(retry["scene"]["title"], "after error");
    assert!(retry.get("commands").is_none());
    let older = h.send(json!({"action":"noop"}), json!({"views":{}, "scene":true}));
    assert!(older["ok"]["scene"].is_object());
    assert!(older["ok"].get("root").is_none());
    assert!(h.act("noop")["scene"].is_object());
    assert_eq!(h.calls(), [8, 9, 8]);
}

#[test]
fn plain_models_and_unacknowledged_consumers_keep_full_projections() {
    use crate::App;
    #[derive(Default)]
    struct Plain(usize);
    impl Application for Plain {
        type Action = ();
        type Record = ();

        fn update(&mut self, _: UiEvent<()>, _: &mut Context<Self>) -> AppResult {
            self.0 += 1;
            Ok(())
        }
        fn view(&self) -> Scene<()> {
            Page::new(self.0.to_string(), View::text("ok")).into()
        }
    }

    let mut plain = Bridge::<Runtime<Plain>>::default();
    let mut cache = Observation::default();
    for count in 1..=2 {
        plain.input =
            br#"{"event":{"action":null},"retained":{"scene":true,"views":{},"root":"1"}}"#
                .to_vec();
        plain.send_reactive(&mut cache);
        let result: Value = serde_json::from_slice(&plain.output).unwrap();
        assert_eq!(result["ok"]["scene"]["title"], count.to_string());
        assert!(result["ok"].get("root").is_none());
    }
    let mut app = Runtime::<Model>::default();
    for _ in 0..2 {
        let frame = app
            .update(crate::application::Message::Action("noop".into()))
            .unwrap();
        let raw = serde_json::to_value(frame).unwrap();
        assert_eq!(raw["scene"]["body"]["children"][0]["body"]["text"], "0-0");
        assert!(raw.get("root").is_none());
    }
    assert_eq!(app.model.calls.get(), 2);
}

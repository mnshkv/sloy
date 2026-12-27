use super::*;
use crate::{Bridge, Local, LocalState, Page, Scene, UiApp, UiEvent};
use serde_json::{Value, json};

type V = View<u32>;

fn ack(cache: &Observation) -> Retained {
    let views: BTreeMap<_, _> = cache
        .saved
        .iter()
        .map(|(key, part)| (key, &part.version))
        .collect();
    serde_json::from_value(json!({"views":views})).unwrap()
}

fn draw(cache: &mut Observation, make: impl FnOnce() -> V) -> Value {
    let result = cache.project(&ack(cache), || Ok(make())).unwrap();
    serde_json::to_value(result).unwrap()
}

#[test]
fn conditional_reads_and_keyed_children_have_distinct_lifetimes() {
    let mut cache = Observation::default();
    let mut a = State::new("first");
    let mut b = State::new("second");
    let mut show_a = State::new(true);
    let calls = Cell::new(0);
    let run = |a: &State<&str>, b: &State<&str>, show_a: &State<bool>, cache: &mut Observation| {
        draw(cache, || {
            V::component("root", || {
                V::column([V::component("title", || {
                    calls.set(calls.get() + 1);
                    let state = if *show_a.get() { a } else { b };
                    V::text(*state.get())
                })])
            })
        })
    };
    let first = run(&a, &b, &show_a, &mut cache);
    assert_eq!(
        first["body"]["body"]["children"][0]["body"]["body"]["text"],
        "first"
    );
    assert_eq!(cache.saved.len(), 2);
    assert!(b.set("hidden"));
    assert!(!a.set("first"));
    assert!(
        run(&a, &b, &show_a, &mut cache)["body"]
            .get("body")
            .is_none()
    );
    assert_eq!(calls.get(), 1);
    show_a.set(false);
    assert_eq!(
        run(&a, &b, &show_a, &mut cache)["body"]["body"]["children"][0]["body"]["body"]["text"],
        "hidden"
    );
    a.set("unobserved");
    run(&a, &b, &show_a, &mut cache);
    assert_eq!(calls.get(), 2);
    b.set("changed");
    run(&a, &b, &show_a, &mut cache);
    assert_eq!(calls.get(), 3);
}

#[test]
fn nested_hits_propagate_dependencies_and_dropped_states_expire() {
    let mut cache = Observation::default();
    let mut source = State::new(String::from("a"));
    let run = |source: &State<String>, prop: u32, cache: &mut Observation| {
        draw(cache, || {
            V::component_with("parent", prop, || {
                V::component("child", || V::text(source.get()))
            })
        })
    };
    run(&source, 1, &mut cache);
    let second = run(&source, 2, &mut cache);
    assert!(second["body"]["body"]["body"].get("body").is_none());
    source.update(|value| value.push('b'));
    assert_eq!(
        run(&source, 2, &mut cache)["body"]["body"]["body"]["body"]["text"],
        "ab"
    );
    let revision = source.revision();
    source = State::new("replaced".to_string());
    assert_ne!(revision, source.revision());
    assert_eq!(
        run(&source, 2, &mut cache)["body"]["body"]["body"]["body"]["text"],
        "replaced"
    );
    draw(&mut cache, || V::text("left view"));
    assert!(cache.saved.is_empty());
}

#[test]
fn independent_roots_and_error_paths_do_not_leak_observations() {
    let mut outer = Observation::default();
    let mut inner = Observation::default();
    let s = State::new("hello");
    let make = || V::component("a", || V::text(*s.get()));
    draw(&mut outer, || {
        V::component("a", || {
            draw(&mut inner, make);
            V::text(*s.get())
        })
    });
    assert_eq!(inner.saved.len(), 1);
    assert_eq!(outer.saved.len(), 1);
    assert_ne!(inner.saved["@/1:a"].version, outer.saved["@/1:a"].version);
    let error = outer.project(&ack(&outer), || Ok(V::list([make(), make()])));
    assert!(error.unwrap_err().contains("Duplicate component"));
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        draw(&mut outer, || V::component("a", || panic!("test unwind")));
    }))
    .unwrap_err();
    let untracked = serde_json::to_value(make()).unwrap();
    assert_eq!(untracked["body"]["text"], "hello");
    assert!(draw(&mut inner, make)["body"].get("body").is_none());
}

#[derive(Default)]
struct Demo {
    data: State<u32>,
    draft: String,
}
impl UiApp for Demo {
    type Action = u32;
    fn handle(&mut self, e: UiEvent<u32>) -> Result<(), String> {
        match e {
            UiEvent::Action(n) => {
                self.data.set(n);
            }
            UiEvent::Input(_, s) => self.draft = s,
            _ => return Err("bad event".into()),
        }
        Ok(())
    }
    fn body(&self) -> Scene<u32> {
        Page::new(
            &self.draft,
            V::component("score", || V::text(self.data.get().to_string())),
        )
        .into()
    }
}
impl LocalState for Demo {
    type Snapshot = u32;
    fn snapshot_version(&self) -> Option<u64> {
        Some(self.data.revision())
    }
    fn snapshot(&self) -> u32 {
        *self.data.get()
    }
    fn restore(&mut self, n: u32) -> Result<(), String> {
        self.data.set(n);
        Ok(())
    }
}

#[test]
fn bridge_retries_unapplied_views_and_unsaved_snapshots_separately() {
    let mut bridge = Bridge::<Local<Demo>>::default();
    let mut cache = Observation::default();
    let mut send = |event: Value, retained: Value| {
        bridge.input = serde_json::to_vec(&json!({"event":event,"retained":retained})).unwrap();
        bridge.send_reactive(&mut cache);
        let response: Value = serde_json::from_slice(&bridge.output).unwrap();
        response["ok"].clone()
    };
    let first = send(json!({"restore":13}), json!({"views":{}}));
    let snapshot = first["snapshotVersion"].clone();
    let retry = send(
        json!({"action":13}),
        json!({"views":{}, "snapshot":snapshot}),
    );
    assert_eq!(retry["scene"]["body"]["body"]["body"]["text"], "13");
    assert!(retry.get("snapshot").is_none());
    let part = &retry["scene"]["body"]["body"];
    let views = json!({(part["name"].as_str().unwrap()):part["version"]});
    let saved = send(json!({"input":[0,"x"]}), json!({"views":views}));
    assert_eq!(saved["snapshot"], 13);
    assert!(saved["scene"]["body"]["body"].get("body").is_none());
    let changed = send(
        json!({"action":14}),
        json!({"views":views,"snapshot":snapshot}),
    );
    assert_eq!(changed["snapshot"], 14);
    assert_eq!(changed["scene"]["body"]["body"]["body"]["text"], "14");
    bridge.input = br#"{"action":15}"#.to_vec();
    bridge.send();
    let raw: Value = serde_json::from_slice(&bridge.output).unwrap();
    assert_eq!(raw["ok"]["scene"]["body"]["body"]["text"], "15");
}

#[test]
fn an_acknowledged_delta_keeps_dependencies_only_while_the_host_has_the_scene() {
    let mut cache = Observation::default();
    let mut data = State::new("one");
    let make = |s: &State<&str>| V::component("result", || V::text(*s.get()));
    draw(&mut cache, || make(&data));
    let mut retained = ack(&cache);
    retained.scene = true;
    cache.project(&retained, || Ok(())).unwrap();
    assert!(
        draw(&mut cache, || make(&data))["body"]
            .get("body")
            .is_none()
    );
    cache.project(&retained, || Ok(())).unwrap();
    data.set("two");
    assert_eq!(
        draw(&mut cache, || make(&data))["body"]["body"]["text"],
        "two"
    );
    retained = ack(&cache);
    retained.scene = true;
    cache.project(&retained, || Ok(())).unwrap();
    retained.views.as_mut().unwrap().clear();
    let fresh = cache.project(&retained, || Ok(make(&data))).unwrap();
    assert_eq!(
        serde_json::to_value(fresh).unwrap()["body"]["body"]["text"],
        "two"
    );
}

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
fn reusing_a_parent_keeps_its_children_until_they_leave_the_tree() {
    let mut cache = Observation::default();
    let mut title = State::new("A");
    let mut visible = State::new(true);
    let stable_calls = Cell::new(0);
    let run = |cache: &mut Observation, title: &State<&str>, visible: &State<bool>| {
        draw(cache, || {
            V::component("group/🌲", || {
                let mut parts = vec![V::component("title", || V::text(*title.get()))];
                if *visible.get() {
                    parts.push(V::component("row", || {
                        V::component("nested/:", || {
                            stable_calls.set(stable_calls.get() + 1);
                            V::text("stable")
                        })
                    }));
                }
                V::column(parts)
            })
        })
    };
    run(&mut cache, &title, &visible);
    for _ in 0..2 {
        assert!(
            run(&mut cache, &title, &visible)["body"]
                .get("body")
                .is_none()
        );
    }
    title.set("B");
    let changed = run(&mut cache, &title, &visible);
    let rows = &changed["body"]["body"]["children"];
    assert_eq!(rows[0]["body"]["body"]["text"], "B");
    assert!(rows[1]["body"].get("body").is_none());
    assert_eq!(stable_calls.get(), 1);
    assert_eq!(cache.saved.len(), 4);
    visible.set(false);
    run(&mut cache, &title, &visible);
    assert_eq!(cache.saved.len(), 2);
    visible.set(true);
    run(&mut cache, &title, &visible);
    assert_eq!(stable_calls.get(), 2);
}

#[test]
fn selectors_compare_final_values_and_retain_only_unchanged_rows() {
    let mut cache = Observation::default();
    let mut data = State::new([false, false, true]);
    let mut filter = State::new(false);
    let reads = Cell::new(0);
    let builds = Cell::new(0);
    let run = |cache: &mut Observation, data: &State<[bool; 3]>, filter: &State<bool>| {
        draw(cache, || {
            V::component("group", || {
                V::column((0..3).map(|i| {
                    V::select(
                        i,
                        || {
                            reads.set(reads.get() + 1);
                            data.get()[i]
                        },
                        |checked| {
                            builds.set(builds.get() + 1);
                            V::toggle(
                                if *filter.get() { "new" } else { "old" },
                                *checked,
                                i as u32,
                            )
                        },
                    )
                }))
            })
        })
    };
    let first = run(&mut cache, &data, &filter);
    let original = &first["body"]["body"]["children"];
    run(&mut cache, &data, &filter);
    assert_eq!((reads.get(), builds.get()), (3, 3));
    data.update(|v| v[0] = true);
    data.update(|v| v[0] = false);
    data.update(|v| v[1] = true);
    let changed = run(&mut cache, &data, &filter);
    let rows = &changed["body"]["body"]["children"];
    assert_eq!((reads.get(), builds.get()), (6, 4));
    for i in [0, 2] {
        assert_eq!(rows[i]["body"]["version"], original[i]["body"]["version"]);
        assert!(rows[i]["body"].get("body").is_none());
    }
    assert_ne!(rows[1]["body"]["version"], original[1]["body"]["version"]);
    assert_eq!(rows[1]["body"]["body"]["on"], 1);
    assert_eq!(rows[1]["body"]["body"]["checked"], true);
    // A separate read from the builder refreshes its content without
    // recomputing a still-valid selector.
    filter.set(true);
    let changed = run(&mut cache, &data, &filter);
    assert_eq!((reads.get(), builds.get()), (6, 7));
    assert_eq!(
        changed["body"]["body"]["children"][1]["body"]["body"]["label"],
        "new"
    );
}

#[test]
fn a_column_emits_only_the_changed_slots_of_an_acknowledged_sequence() {
    let mut cache = Observation::default();
    let mut data = State::new([1u32, 2, 3]);
    let run = |cache: &mut Observation, data: &State<[u32; 3]>, order: &[usize], sparse: bool| {
        let mut retained = ack(cache);
        retained.row_changes = sparse;
        let tree = cache
            .project(&retained, || {
                Ok(V::component_with("labels", format!("{order:?}"), || {
                    V::column(order.iter().map(|&i| {
                        V::select(
                            format!("item/:🌲{i}"),
                            || data.get()[i],
                            |n| V::button(n.to_string(), *n),
                        )
                    }))
                }))
            })
            .unwrap();
        serde_json::to_value(tree).unwrap()["body"].take()
    };
    let order = [0, 1, 2];
    let first = run(&mut cache, &data, &order, true);
    assert_eq!(first["body"]["kind"], "column");
    data.set([1, 2, 4]);
    let second = run(&mut cache, &data, &order, true);
    assert_eq!(second["body"]["kind"], "rowChanges");
    let changes = second["body"]["changes"].as_array().unwrap();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0][0], 2);
    assert_eq!(changes[0][1]["body"]["body"]["on"], 4);
    data.invalidate();
    let same = run(&mut cache, &data, &order, true);
    assert_eq!(same["version"], second["version"]);
    assert!(same.get("body").is_none());
    data.set([7, 8, 4]);
    let next = run(&mut cache, &data, &order, true);
    let changes = next["body"]["changes"].as_array().unwrap();
    assert_eq!(changes.len(), 2);
    assert_eq!(
        (changes[0][0].as_u64(), changes[1][0].as_u64()),
        (Some(0), Some(1))
    );
    let reordered = run(&mut cache, &data, &[2, 0, 1], true);
    assert_eq!(reordered["body"]["kind"], "column");
    assert_eq!(reordered["body"]["children"][0]["key"], "item/:🌲2");
    let removed = run(&mut cache, &data, &[2, 1], true);
    assert_eq!(removed["body"]["children"].as_array().unwrap().len(), 2);
    let inserted = run(&mut cache, &data, &order, true);
    assert_eq!(inserted["body"]["children"][0]["body"]["body"]["on"], 7);
    data.set([7, 8, 9]);
    let legacy = run(&mut cache, &data, &order, false);
    assert_eq!(legacy["body"]["kind"], "column");
    assert_eq!(legacy["body"]["children"][2]["body"]["body"]["on"], 9);
}

#[test]
fn keyed_deltas_require_a_capable_host_and_the_same_container_kind() {
    let mut cache = Observation::default();
    let mut version = 0;
    let mut run = |kind, capable| {
        version += 1;
        let mut retained = ack(&cache);
        retained.row_changes = true;
        retained.keyed_changes = capable;
        let tree = cache
            .project(&retained, || {
                Ok(V::component_with("settings", version, || {
                    let rows = [
                        V::component("name", || V::text("Name")),
                        V::component_with("save", version, || V::button("Save", version)),
                    ];
                    match kind {
                        "column" => V::column(rows),
                        "list" => V::list(rows),
                        "row" => V::row(rows),
                        "card" => V::card(rows),
                        _ => unreachable!(),
                    }
                }))
            })
            .unwrap();
        serde_json::to_value(tree).unwrap()["body"]["body"].take()
    };
    for kind in ["list", "row", "card", "column"] {
        assert_eq!(run(kind, true)["kind"], kind);
        let delta = run(kind, true);
        assert_eq!(delta["kind"], "rowChanges");
        assert_eq!(delta["changes"].as_array().unwrap().len(), 1);
        assert_eq!(delta["changes"][0][0], 1);
        assert_eq!(delta["changes"][0][1]["key"], "save");
    }
    // Hosts from before keyedChanges only expand column and lazyList deltas.
    for kind in ["list", "row", "card"] {
        assert_eq!(run(kind, true)["kind"], kind);
        assert_eq!(run(kind, false)["kind"], kind);
        assert_eq!(run(kind, false)["kind"], kind);
    }
}

#[test]
fn column_delta_requires_the_actual_component_keys_and_previous_host_version() {
    let mut cache = Observation::default();
    let make = |key: &str, value: u32| {
        V::component_with("parent", value, || {
            V::column([
                V::component("left", || V::text("left")).key(key),
                V::component_with("right", value, || V::button("next", value)),
            ])
        })
    };
    let mut run = |key, value, accepted| {
        let mut retained = ack(&cache);
        retained.row_changes = true;
        if !accepted {
            retained.views.as_mut().unwrap().clear();
        }
        let tree = cache.project(&retained, || Ok(make(key, value))).unwrap();
        serde_json::to_value(tree).unwrap()["body"]["body"].take()
    };
    assert_eq!(run("left", 1, true)["kind"], "column");
    assert_eq!(run("right-alias", 2, true)["kind"], "column");
    assert_eq!(run("left", 3, true)["kind"], "column");
    assert_eq!(run("left", 4, true)["kind"], "rowChanges");
    let retry = run("left", 4, false);
    assert_eq!(retry["kind"], "column");
    assert_eq!(retry["children"][1]["body"]["body"]["on"], 4);
}

#[test]
fn equal_branch_switch_renews_selector_dependencies_even_under_a_parent() {
    let mut cache = Observation::default();
    let mut left = State::new(1);
    let mut right = State::new(1);
    let mut branch = State::new(true);
    let draws = Cell::new(0);
    let run =
        |cache: &mut Observation, left: &State<u32>, right: &State<u32>, branch: &State<bool>| {
            draw(cache, || {
                V::component("parent", || {
                    V::select(
                        "choice",
                        || *if *branch.get() { left } else { right }.get(),
                        |n| {
                            draws.set(draws.get() + 1);
                            V::button(n.to_string(), *n)
                        },
                    )
                })
            })
        };
    run(&mut cache, &left, &right, &branch);
    branch.set(false);
    let switched = run(&mut cache, &left, &right, &branch);
    assert!(switched["body"]["body"]["body"].get("body").is_none());
    left.set(2);
    assert!(
        run(&mut cache, &left, &right, &branch)["body"]
            .get("body")
            .is_none()
    );
    assert_eq!(draws.get(), 1);
    right.set(2);
    let changed = run(&mut cache, &left, &right, &branch);
    assert_eq!(changed["body"]["body"]["body"]["body"]["on"], 2);
    assert_eq!(draws.get(), 2);
}

fn select_with_badge(
    source: &State<u32>,
    revision: impl ToString,
    reads: &Cell<u32>,
    builds: &Cell<u32>,
    payload: u32,
) -> V {
    V::select_with(
        "badge",
        revision,
        || {
            reads.set(reads.get() + 1);
            *source.get()
        },
        |&value| {
            builds.set(builds.get() + 1);
            V::button("Go", payload * 100 + value)
        },
    )
}

#[test]
fn select_with_revision_rereads_live_source_and_rebuilds_payload_on_equal_value() {
    let mut cache = Observation::default();
    let mut a = State::new(5u32);
    let mut b = State::new(4u32);
    let reads = Cell::new(0);
    let builds = Cell::new(0);
    let run = |cache: &mut Observation, source: &State<u32>, payload: u32| {
        draw(cache, || {
            select_with_badge(source, payload, &reads, &builds, payload)
        })
    };
    let first = run(&mut cache, &a, 1);
    assert_eq!(first["key"], "badge");
    assert_eq!(first["body"]["name"], "@/5:badge");
    assert_eq!(first["body"]["body"]["on"], 105);
    assert_eq!((reads.get(), builds.get()), (1, 1));
    let version = first["body"]["version"].clone();

    let hit = run(&mut cache, &a, 1);
    assert!(hit["body"].get("body").is_none());
    assert_eq!(hit["body"]["version"], version);
    assert_eq!((reads.get(), builds.get()), (1, 1));

    // b holds the same selected value 5 as a. A new revision must still
    // re-read b and rebuild the action payload.
    b.set(5);
    let switched = run(&mut cache, &b, 2);
    assert_eq!(switched["key"], "badge");
    assert_eq!(switched["body"]["name"], "@/5:badge");
    assert_eq!(switched["body"]["body"]["on"], 205);
    assert_ne!(switched["body"]["version"], version);
    assert_eq!((reads.get(), builds.get()), (2, 2));

    // The old live source is no longer observed, and the same revision repeats.
    a.set(9);
    assert!(run(&mut cache, &b, 2)["body"].get("body").is_none());
    assert_eq!((reads.get(), builds.get()), (2, 2));

    // Going back to the earlier revision refreshes even with a live source.
    let back = run(&mut cache, &b, 1);
    assert_eq!(back["body"]["body"]["on"], 105);
    assert_eq!((reads.get(), builds.get()), (3, 3));

    // The new source stays tracked under an unchanged revision.
    b.set(7);
    assert_eq!(run(&mut cache, &b, 1)["body"]["body"]["on"], 107);
}

#[test]
fn select_with_distinguishes_select_and_recovers_without_ack_or_observer() {
    let mut cache = Observation::default();
    let source = State::new(5u32);
    let reads = Cell::new(0);
    let builds = Cell::new(0);
    // An untracked render reads and builds directly without a Retained marker.
    let raw = serde_json::to_value(select_with_badge(&source, "r1", &reads, &builds, 1)).unwrap();
    assert_eq!(raw["kind"], "keyed");
    assert_eq!(raw["key"], "badge");
    assert_eq!(raw["body"]["kind"], "button");
    assert_eq!(raw["body"]["on"], 105);
    assert_eq!((reads.get(), builds.get()), (1, 1));
    assert!(cache.saved.is_empty());

    let plain = |cache: &mut Observation| {
        draw(cache, || {
            V::select("badge", || *source.get(), |&v| V::text(v.to_string()))
        })
    };
    let plain_version = plain(&mut cache)["body"]["version"].clone();

    let with = |cache: &mut Observation| {
        draw(cache, || {
            select_with_badge(&source, "r1", &reads, &builds, 1)
        })
    };
    // select and select_with are different cache entries even for equal
    // values and a live source.
    let converted = with(&mut cache);
    assert_eq!(converted["body"]["body"]["on"], 105);
    assert_ne!(converted["body"]["version"], plain_version);
    assert_eq!((reads.get(), builds.get()), (2, 2));
    let version = converted["body"]["version"].clone();

    let hit = with(&mut cache);
    assert!(hit["body"].get("body").is_none());
    assert_eq!(hit["body"]["version"], version);
    assert_eq!((reads.get(), builds.get()), (2, 2));

    assert!(plain(&mut cache)["body"].get("body").is_some());

    let missing: Retained = serde_json::from_value(json!({"views": {}})).unwrap();
    let rebuilt = cache
        .project(&missing, || {
            Ok(select_with_badge(&source, "r1", &reads, &builds, 1))
        })
        .unwrap();
    let rebuilt = serde_json::to_value(rebuilt).unwrap();
    assert!(rebuilt["body"].get("body").is_some());
    assert_eq!((reads.get(), builds.get()), (3, 3));

    assert!(with(&mut cache)["body"].get("body").is_none());
    assert_eq!((reads.get(), builds.get()), (3, 3));
}

#[test]
fn select_with_under_parent_rereads_when_choice_state_switches() {
    let mut cache = Observation::default();
    let mut left = State::new(1u32);
    let mut right = State::new(1u32);
    let mut branch = State::new(true);
    let reads = Cell::new(0);
    let builds = Cell::new(0);
    let run =
        |cache: &mut Observation, left: &State<u32>, right: &State<u32>, branch: &State<bool>| {
            draw(cache, || {
                V::component("parent", || {
                    let (source, revision, payload) = if *branch.get() {
                        (left, "left", 100u32)
                    } else {
                        (right, "right", 200u32)
                    };
                    V::select_with(
                        "choice",
                        revision,
                        || {
                            reads.set(reads.get() + 1);
                            *source.get()
                        },
                        |&n| {
                            builds.set(builds.get() + 1);
                            V::button("Go", payload + n)
                        },
                    )
                })
            })
        };
    let first = run(&mut cache, &left, &right, &branch);
    assert_eq!(first["body"]["body"]["body"]["body"]["on"], 101);
    let name = first["body"]["body"]["body"]["name"].clone();

    // The parent reads the branch State. The switched source holds the same
    // value, yet the new revision refreshes the payload and keeps the DOM key.
    branch.set(false);
    let switched = run(&mut cache, &left, &right, &branch);
    assert_eq!(switched["body"]["body"]["key"], "choice");
    assert_eq!(switched["body"]["body"]["body"]["name"], name);
    assert_eq!(switched["body"]["body"]["body"]["body"]["on"], 201);
    assert_eq!((reads.get(), builds.get()), (2, 2));

    // The previous source is no longer a dependency of the parent.
    left.set(9);
    assert!(
        run(&mut cache, &left, &right, &branch)["body"]
            .get("body")
            .is_none()
    );
    assert_eq!((reads.get(), builds.get()), (2, 2));

    // A change of the active source rebuilds inside the parent.
    right.set(2);
    assert_eq!(
        run(&mut cache, &left, &right, &branch)["body"]["body"]["body"]["body"]["on"],
        202
    );

    // Returning to the first branch refreshes its payload from the live source.
    branch.set(true);
    assert_eq!(
        run(&mut cache, &left, &right, &branch)["body"]["body"]["body"]["body"]["on"],
        109
    );
}

#[test]
fn selector_handles_type_changes_dropped_sources_and_missing_acknowledgements() {
    let mut cache = Observation::default();
    let mut source = State::new(1u32);
    let project = |s: &State<u32>| V::select("one", || *s.get(), |n| V::button("One", *n));
    let raw = serde_json::to_value(project(&source)).unwrap();
    assert_eq!(raw["body"]["on"], 1);
    draw(&mut cache, || project(&source));
    source = State::new(2);
    assert_eq!(
        draw(&mut cache, || project(&source))["body"]["body"]["on"],
        2
    );
    let missing = serde_json::from_value(json!({"views":{}})).unwrap();
    let retry = cache.project(&missing, || Ok(project(&source))).unwrap();
    assert_eq!(
        serde_json::to_value(retry).unwrap()["body"]["body"]["on"],
        2
    );
    let changed = draw(&mut cache, || {
        V::select("one", || *source.get() > 0, |_| V::text("Positive"))
    });
    assert_eq!(changed["body"]["body"]["text"], "Positive");
    let plain = draw(&mut cache, || V::component("one", || V::text("Plain")));
    assert_eq!(plain["body"]["body"]["text"], "Plain");
    for n in [7, 8] {
        let frame = draw(&mut cache, || {
            V::select("one", || n, |n| V::button("Go", *n))
        });
        assert_eq!(frame["body"]["body"]["on"], n);
    }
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
fn a_new_plain_scene_releases_selected_values_even_if_the_previous_scene_was_acknowledged() {
    let mut cache = Observation::default();
    let value = Rc::new("Selected");
    let weak = Rc::downgrade(&value);
    draw(&mut cache, || {
        V::select("preview", || value, |v| V::text(**v))
    });
    let mut retained = ack(&cache);
    retained.scene = true;
    assert!(weak.upgrade().is_some());
    cache
        .project(&retained, || {
            Ok(retained.project_scene(false, || Page::new("Home", V::text("Gone")).into()))
        })
        .unwrap();
    assert!(weak.upgrade().is_none());
}

#[test]
fn an_acknowledged_delta_keeps_dependencies_only_while_the_host_has_the_scene() {
    fn preserve(cache: &mut Observation, retained: &Retained) {
        let scene = cache
            .project(retained, || {
                Ok(retained.project_scene::<u32>(true, || panic!("unexpected projection")))
            })
            .unwrap();
        assert!(scene.is_none());
    }
    let mut cache = Observation::default();
    let mut data = State::new("one");
    let make = |s: &State<&str>| V::component("result", || V::text(*s.get()));
    draw(&mut cache, || make(&data));
    let mut retained = ack(&cache);
    retained.scene = true;
    preserve(&mut cache, &retained);
    assert!(
        draw(&mut cache, || make(&data))["body"]
            .get("body")
            .is_none()
    );
    preserve(&mut cache, &retained);
    data.set("two");
    assert_eq!(
        draw(&mut cache, || make(&data))["body"]["body"]["text"],
        "two"
    );
    retained = ack(&cache);
    retained.scene = true;
    preserve(&mut cache, &retained);
    retained.views.as_mut().unwrap().clear();
    let fresh = cache.project(&retained, || Ok(make(&data))).unwrap();
    assert_eq!(
        serde_json::to_value(fresh).unwrap()["body"]["body"]["text"],
        "two"
    );
}

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq)]
enum BindingAction {
    Name,
    Done,
    Alerts,
    Note,
}

#[derive(Default)]
struct BindingForm {
    name: State<String>,
    done: State<bool>,
    alerts: State<bool>,
    note: State<String>,
}

impl UiApp for BindingForm {
    type Action = BindingAction;

    fn handle(&mut self, event: UiEvent<BindingAction>) -> Result<(), String> {
        use BindingAction::*;
        match event {
            UiEvent::Input(Name, value) => {
                self.name.set(value);
            }
            UiEvent::Input(Note, value) => {
                self.note.set(value);
            }
            UiEvent::Toggle(Done, value) => {
                self.done.set(value);
            }
            UiEvent::Toggle(Alerts, value) => {
                self.alerts.set(value);
            }
            _ => return Err("Unexpected binding event".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<BindingAction> {
        Page::new(
            "Bindings",
            View::column([
                crate::ui::text_field("Name", self.name.binding(BindingAction::Name)),
                crate::ui::toggle("Done", self.done.binding(BindingAction::Done)),
                crate::ui::switch("Alerts", self.alerts.binding(BindingAction::Alerts)),
                crate::ui::text_editor("Note", self.note.binding(BindingAction::Note)),
            ]),
        )
        .into()
    }
}

fn send_binding(bridge: &mut Bridge<BindingForm>, event: Value) -> Value {
    bridge.input = serde_json::to_vec(&event).unwrap();
    bridge.send();
    serde_json::from_slice(&bridge.output).unwrap()
}

#[test]
fn public_ui_bindings_dispatch_real_events_and_update_the_model() {
    let mut bridge = Bridge::<BindingForm>::default();
    let typed = send_binding(&mut bridge, json!({"input":["Name", "Grace"]}));
    assert_eq!(typed["ok"]["body"]["children"][0]["value"], "Grace");

    let checked = send_binding(&mut bridge, json!({"toggle":["Done", true]}));
    assert_eq!(checked["ok"]["body"]["children"][1]["checked"], true);

    let switched = send_binding(&mut bridge, json!({"toggle":["Alerts", true]}));
    assert_eq!(switched["ok"]["body"]["children"][2]["checked"], true);

    let edited = send_binding(&mut bridge, json!({"input":["Note", "Two lines\n"]}));
    assert_eq!(edited["ok"]["body"]["children"][3]["value"], "Two lines\n");

    assert_eq!(bridge.app.name.get(), "Grace");
    assert!(*bridge.app.done.get());
    assert!(*bridge.app.alerts.get());
    assert_eq!(bridge.app.note.get(), "Two lines\n");
}

#[test]
fn into_parts_supports_non_clone_values_and_actions() {
    struct Value(String);
    struct Action;

    let state = State::new(Value(String::from("current")));
    let (value, action) = state.binding(Action).into_parts();
    assert_eq!(value.0, "current");
    let _: Action = action;
}

#[test]
fn public_ui_bindings_track_only_the_state_read_by_each_component() {
    let mut cache = Observation::default();
    let mut name = State::new(String::from("Ada"));
    let mut done = State::new(false);
    let run = |cache: &mut Observation, name: &State<String>, done: &State<bool>| {
        let name_binding = name.binding(1);
        let done_binding = done.binding(2);
        draw(cache, || {
            V::column([
                V::component("name", || crate::ui::text_field("Name", name_binding)),
                V::component("done", || crate::ui::toggle("Done", done_binding)),
            ])
        })
    };

    let first = run(&mut cache, &name, &done);
    assert_eq!(first["children"][0]["body"]["body"]["value"], "Ada");
    assert_eq!(first["children"][1]["body"]["body"]["checked"], false);

    let unchanged = run(&mut cache, &name, &done);
    assert!(unchanged["children"][0]["body"].get("body").is_none());
    assert!(unchanged["children"][1]["body"].get("body").is_none());

    name.set(String::from("Grace"));
    let renamed = run(&mut cache, &name, &done);
    assert_eq!(renamed["children"][0]["body"]["body"]["value"], "Grace");
    assert!(renamed["children"][1]["body"].get("body").is_none());

    done.set(true);
    let checked = run(&mut cache, &name, &done);
    assert!(checked["children"][0]["body"].get("body").is_none());
    assert_eq!(checked["children"][1]["body"]["body"]["checked"], true);
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
enum AutoUiAction {
    Name,
    Enabled,
    Count,
}

#[derive(Default)]
struct AutoUi {
    name: State<String>,
    enabled: State<bool>,
    count: State<i32>,
}

impl UiApp for AutoUi {
    type Action = AutoUiAction;

    crate::bindings! {
        handle;
        AutoUiAction::Name => name,
        AutoUiAction::Enabled => enabled,
        AutoUiAction::Count => count,
    }

    fn body(&self) -> Scene<AutoUiAction> {
        Page::new(
            "Automatic",
            View::column([
                crate::ui::text_field("Name", self.name.binding(AutoUiAction::Name)),
                crate::ui::switch("Enabled", self.enabled.binding(AutoUiAction::Enabled)),
                crate::ui::stepper("Count", self.count.binding(AutoUiAction::Count), 0..=10),
            ]),
        )
        .into()
    }
}

impl LocalState for AutoUi {
    type Snapshot = bool;

    fn snapshot(&self) -> bool {
        *self.enabled.get()
    }

    fn snapshot_version(&self) -> Option<u64> {
        Some(self.enabled.revision())
    }

    fn restore(&mut self, value: bool) -> Result<(), String> {
        self.enabled.set(value);
        Ok(())
    }
}

#[test]
fn generated_ui_bindings_accept_json_without_a_handler_and_version_snapshots() {
    let mut bridge = Bridge::<AutoUi>::default();
    let mut send = |event: Value| {
        bridge.input = serde_json::to_vec(&event).unwrap();
        bridge.send();
        serde_json::from_slice::<Value>(&bridge.output).unwrap()
    };
    assert!(send(json!({"input":["Name", "Grace"]}))["ok"].is_object());
    assert!(send(json!({"toggle":["Enabled", true]}))["ok"].is_object());
    assert!(send(json!({"input":["Count", "4"]}))["ok"].is_object());
    assert!(send(json!({"toggle":["Name", true]}))["ok"].is_object());
    assert!(send(json!({"action":"Name"}))["ok"].is_object());
    assert!(send(json!({"input":["Count", "2147483648"]}))["error"].is_string());

    assert_eq!(bridge.app.name.get(), "Grace");
    assert!(*bridge.app.enabled.get());
    assert_eq!(*bridge.app.count.get(), 4);

    let mut local = Bridge::<Local<AutoUi>>::default();
    let mut cache = Observation::default();
    let mut send = |event: Value, snapshot: Value| {
        local.input = serde_json::to_vec(&json!({
            "event": event,
            "retained": {"views":{}, "snapshot":snapshot}
        }))
        .unwrap();
        local.send_reactive(&mut cache);
        let response: Value = serde_json::from_slice(&local.output).unwrap();
        assert!(response.get("error").is_none(), "{response}");
        response["ok"].clone()
    };
    let initial = send(json!({"restore":false}), Value::Null);
    assert_eq!(initial["snapshot"], false);
    assert!(initial["snapshotVersion"].is_string());
    let first_version = initial["snapshotVersion"].clone();
    let changed = send(json!({"toggle":["Enabled", true]}), first_version);
    assert_eq!(changed["snapshot"], true);
    assert!(changed["snapshotVersion"].is_string());
    assert_ne!(changed["snapshotVersion"], initial["snapshotVersion"]);
    let repeated = send(
        json!({"toggle":["Enabled", true]}),
        changed["snapshotVersion"].clone(),
    );
    assert!(repeated.get("snapshot").is_none());
    assert_eq!(repeated["snapshotVersion"], changed["snapshotVersion"]);
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
enum AutoAppAction {
    Name,
    Enabled,
    Count,
    Custom(String),
    Save,
}

#[derive(Default)]
struct AutoApplication {
    name: State<String>,
    enabled: State<bool>,
    count: State<i32>,
    body_calls: Cell<u32>,
    fallbacks: u32,
    effects: u32,
    wrong_kind: Option<bool>,
    custom: Option<String>,
}

impl crate::Application for AutoApplication {
    type Action = AutoAppAction;
    type Record = String;
    const TRACK_VIEW: bool = true;

    crate::ui::bindings! {
        update => on_event;
        AutoAppAction::Name => name,
        AutoAppAction::Enabled => enabled,
        AutoAppAction::Count => count,
    }

    fn view(&self) -> Scene<AutoAppAction> {
        self.body_calls.set(self.body_calls.get() + 1);
        Page::new(
            "Automatic",
            View::column([
                self.region("name", |model| {
                    crate::ui::text_field("Name", model.name.binding(AutoAppAction::Name))
                }),
                self.region("enabled", |model| {
                    crate::ui::switch("Enabled", model.enabled.binding(AutoAppAction::Enabled))
                }),
                self.region("count", |model| {
                    crate::ui::stepper("Count", model.count.binding(AutoAppAction::Count), 0..=10)
                }),
            ]),
        )
        .into()
    }
}

impl AutoApplication {
    fn on_event(
        &mut self,
        event: UiEvent<AutoAppAction>,
        cx: &mut crate::Context<Self>,
    ) -> crate::AppResult {
        self.fallbacks += 1;
        match event {
            UiEvent::Toggle(AutoAppAction::Name, value) => self.wrong_kind = Some(value),
            UiEvent::Action(AutoAppAction::Custom(value)) => {
                self.custom = Some(value);
                self.effects += 1;
                cx.toast("custom");
            }
            UiEvent::Action(AutoAppAction::Save) => {
                self.effects += 1;
                cx.records.put("name", self.name.get().clone());
                cx.toast("saved");
            }
            _ => {}
        }
        Ok(())
    }
}

#[test]
fn generated_application_bindings_preserve_regions_fallback_and_effects() -> crate::AppResult {
    use crate::application::testing::ViewUpdate;

    let mut app = crate::application::testing::TestApp::<AutoApplication>::with_storage(
        vec![],
        crate::Environment::default(),
    )?;
    app.track_updates()?;
    let body_calls = app.model().body_calls.get();

    app.input(AutoAppAction::Name, "Grace")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["name".into()]))
    );
    app.toggle(AutoAppAction::Enabled, true)?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["enabled".into()]))
    );
    app.input(AutoAppAction::Count, "4")?;
    assert_eq!(
        app.view_update(),
        Some(&ViewUpdate::Regions(vec!["count".into()]))
    );
    assert_eq!(app.model().body_calls.get(), body_calls);
    assert_eq!(app.model().fallbacks, 0);
    assert!(app.records("")?.is_empty());

    app.input(AutoAppAction::Name, "Grace")?;
    assert_eq!(app.view_update(), Some(&ViewUpdate::Reconcile));
    assert_eq!(app.model().body_calls.get(), body_calls);
    assert_eq!(app.model().fallbacks, 0);

    assert!(app.input(AutoAppAction::Count, "2147483648").is_err());
    assert_eq!(*app.model().count.get(), 4);
    assert_eq!(app.model().fallbacks, 0);

    app.toggle(AutoAppAction::Name, true)?;
    assert_eq!(app.model().wrong_kind, Some(true));
    assert_eq!(app.model().name.get(), "Grace");
    assert_eq!(app.model().fallbacks, 1);

    app.action(AutoAppAction::Custom("original".into()))?;
    assert_eq!(app.model().custom.as_deref(), Some("original"));
    assert_eq!(app.toasts().collect::<Vec<_>>(), ["custom"]);

    app.action(AutoAppAction::Save)?;
    assert_eq!(app.toasts().collect::<Vec<_>>(), ["saved"]);
    assert_eq!(app.frame().changes.writes().len(), 1);
    assert_eq!(app.records("")?, [("name".into(), "Grace".into())]);
    assert_eq!(app.model().fallbacks, 3);
    assert_eq!(app.model().effects, 2);
    assert!(app.model().enabled.get());
    Ok(())
}

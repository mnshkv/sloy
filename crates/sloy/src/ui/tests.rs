use super::*;
use crate::UiApp;
use crate::prelude::*;
use serde_json::{json, to_value};

#[derive(Serialize)]
enum Msg {
    Add,
    Save,
    Check(usize),
    Open(usize),
}

fn my_view(id: usize) -> View<Msg> {
    View::text(format!("row {id}")).key(format!("row-{id}"))
}

fn texts(view: View<Msg>) -> Vec<String> {
    to_value(view).unwrap()["children"]
        .as_array()
        .unwrap()
        .iter()
        .map(|child| child["text"].as_str().unwrap_or_default().to_string())
        .collect()
}

#[test]
fn nested_stacks_and_modifiers_match_hand_built_views() {
    let built: View<Msg> = vstack! {
        text("Title").font_weight(FontWeight::Semibold),
        hstack! {
            button("Save", Msg::Save).button_style(ButtonStyle::Prominent),
            View::button("Cancel", Msg::Add).key("cancel"),
        }
        .gap(8)
        .align(Align::Center),
        text("Footer").foreground(ColorRole::Muted).padding(4),
    }
    .gap(12)
    .padding(16);
    let expected: View<Msg> = View::column(vec![
        View::text("Title").font_weight(FontWeight::Semibold),
        View::row(vec![
            View::button("Save", Msg::Save).button_style(ButtonStyle::Prominent),
            View::button("Cancel", Msg::Add).key("cancel"),
        ])
        .gap(8)
        .align(Align::Center),
        View::text("Footer").foreground(ColorRole::Muted).padding(4),
    ])
    .gap(12)
    .padding(16);
    assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
}

#[test]
fn if_else_chains_keep_all_branches_and_following_siblings() {
    fn view(a: bool, b: bool, note: Option<&str>) -> View<Msg> {
        vstack! {
            text("Head"),
            if a {
                View::text("a1"),
                View::text("a2"),
            } else if b {
                if !a {
                    View::text("b1");
                }
                View::text("b2"),
            } else {
                View::text("c1"),
                View::text("c2"),
                View::text("c3"),
            },
            if let Some(note) = note {
                View::text(note),
            }
            text("Tail"),
        }
    }
    assert_eq!(texts(view(true, true, None)), ["Head", "a1", "a2", "Tail"]);
    assert_eq!(texts(view(false, true, None)), ["Head", "b1", "b2", "Tail"]);
    assert_eq!(
        texts(view(false, false, Some("note"))),
        ["Head", "c1", "c2", "c3", "note", "Tail"]
    );
    let conditional = to_value(view(true, false, Some("x"))).unwrap();
    assert_eq!(conditional["children"].as_array().unwrap().len(), 5);
    assert_eq!(
        to_value(view(false, false, None)).unwrap(),
        json!({"kind":"column","children":[
            {"kind":"text","text":"Head"},
            {"kind":"text","text":"c1"},
            {"kind":"text","text":"c2"},
            {"kind":"text","text":"c3"},
            {"kind":"text","text":"Tail"}
        ]})
    );
}

#[test]
fn for_loops_keep_stable_keys_and_source_order() {
    let items = [
        (7usize, "Alpha", true),
        (9, "Beta", false),
        (11, "Gamma", true),
    ];
    let view: View<Msg> = vstack! {
        for (id, name, done) in items {
            View::toggle(name, done, Msg::Check(id)).key(id),
        },
        for id in [8usize, 9] {
            my_view(id),
        },
    };
    let wire = to_value(&view).unwrap();
    let children = wire["children"].as_array().unwrap();
    let keys: Vec<_> = children
        .iter()
        .map(|c| c["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys, ["7", "9", "11", "row-8", "row-9"]);
    assert_eq!(children[0]["body"]["on"], json!({"Check": 7}));
    assert_eq!(children[1]["body"]["label"], "Beta");
    assert_eq!(children[2]["body"]["on"], json!({"Check": 11}));
}

#[test]
fn user_functions_and_hygiene_stay_intact() {
    let children = vec![View::text("prebuilt")];
    let flag = true;
    let view: View<Msg> = vstack! {
        my_view(1),
        View::text(if flag { "yes" } else { "no" }),
        View::list(children),
        for id in 2..4 {
            my_view(id),
        },
    };
    let wire = to_value(&view).unwrap();
    let items = wire["children"].as_array().unwrap();
    assert_eq!(items.len(), 5);
    assert_eq!(items[0]["key"], "row-1");
    assert_eq!(items[1]["text"], "yes");
    assert_eq!(items[2]["children"][0]["text"], "prebuilt");
    assert_eq!(items[3]["key"], "row-2");
    assert_eq!(items[4]["key"], "row-3");
}

#[test]
fn zstack_centers_by_default_and_accepts_an_explicit_anchor() {
    let centered: View<Msg> = zstack! {
        View::text("Body"),
        text("Badge"),
    };
    let expected_center: View<Msg> = View::zstack(
        Anchor::Center,
        vec![View::text("Body"), View::text("Badge")],
    );
    assert_eq!(
        to_value(&centered).unwrap(),
        to_value(&expected_center).unwrap()
    );

    let pinned: View<Msg> = zstack! {
        alignment: Anchor::BottomEnd;
        View::text("Body"),
        if true {
            text("Pinned"),
            View::button("Close", Msg::Add),
        } else {},
    };
    let expected_pinned: View<Msg> = View::zstack(
        Anchor::BottomEnd,
        vec![
            View::text("Body"),
            View::text("Pinned"),
            View::button("Close", Msg::Add),
        ],
    );
    assert_eq!(
        to_value(&pinned).unwrap(),
        to_value(&expected_pinned).unwrap()
    );

    let empty: View<Msg> = zstack! {
        alignment: Anchor::TopEnd;
    };
    assert_eq!(
        to_value(&empty).unwrap(),
        json!({"kind":"zStack","anchor":"topEnd","children":[]})
    );
}

#[test]
fn children_feeds_lists_cards_and_sections() {
    let show = true;
    let list: View<Msg> = View::list(children! {
        text("Header"),
        if show {
            View::button("A", Msg::Add),
            View::button("B", Msg::Save),
        } else {},
        for id in 0..2 {
            my_view(id),
        },
        View::text("Footer"),
    });
    let expected: View<Msg> = View::list(vec![
        View::text("Header"),
        View::button("A", Msg::Add),
        View::button("B", Msg::Save),
        my_view(0),
        my_view(1),
        View::text("Footer"),
    ]);
    assert_eq!(to_value(&list).unwrap(), to_value(&expected).unwrap());

    let card: View<Msg> = View::card(children! {
        text("Title"),
        View::spacer(),
        text("Body"),
    });
    let card = to_value(&card).unwrap();
    assert_eq!(card["kind"], "card");
    assert_eq!(card["children"].as_array().unwrap().len(), 3);

    let section: View<Msg> = View::section(
        "Group",
        children! {
            text("One");
            text("Two");
        },
    );
    let section = to_value(&section).unwrap();
    assert_eq!(section["title"], "Group");
    assert_eq!(section["children"][1]["text"], "Two");
}

#[test]
fn empty_blocks_produce_empty_stacks() {
    let empty: View<Msg> = vstack! {};
    assert_eq!(
        to_value(&empty).unwrap(),
        json!({"kind": "column", "children": []})
    );
    let nested: View<Msg> = vstack! {
        hstack! {},
        zstack! {},
        if false {
            View::text("never");
        } else {},
        for id in std::iter::empty::<usize>() {
            my_view(id);
        },
    };
    let expected: View<Msg> = View::column(vec![
        View::row(vec![]),
        View::zstack(Anchor::Center, vec![]),
    ]);
    assert_eq!(to_value(&nested).unwrap(), to_value(&expected).unwrap());
    let empty_children = children! {} as Vec<View<Msg>>;
    assert!(
        to_value(empty_children)
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn single_views_and_bound_controls_match_constructors() {
    let leaf: View<Msg> = View::row([text("A"), spacer(), button("B", Msg::Add)]);
    let expected: View<Msg> =
        View::row([View::text("A"), View::spacer(), View::button("B", Msg::Add)]);
    assert_eq!(to_value(&leaf).unwrap(), to_value(&expected).unwrap());

    let match_child: View<Msg> = vstack! {
        match 1 {
            1 => View::text("one"),
            _ => View::text("other"),
        },
    };
    assert_eq!(
        to_value(&match_child).unwrap(),
        json!({"kind":"column","children":[{"kind":"text","text":"one"}]})
    );

    let name = State::new(String::from("Ada"));
    let note = State::new(String::from("Line"));
    let done = State::new(true);
    let enabled = State::new(false);
    let built: View<Msg> = vstack! {
        text_field("Name", name.binding(Msg::Add)),
        text_editor("Note", note.binding(Msg::Save)),
        toggle("Done", done.binding(Msg::Check(1))),
        switch("Enabled", enabled.binding(Msg::Open(2))),
    };
    let controls: View<Msg> = View::column(vec![
        View::field("Name", "Ada", Msg::Add),
        View::text_editor("Note", "Line", Msg::Save),
        View::toggle("Done", true, Msg::Check(1)),
        View::switch("Enabled", false, Msg::Open(2)),
    ]);
    assert_eq!(to_value(&built).unwrap(), to_value(&controls).unwrap());
}

#[test]
fn bound_form_controls_match_constructors() {
    let query = State::new(String::from("ada"));
    let sort = State::new(String::from("name"));
    let count = State::new(12);
    let volume = State::new(150);
    let built: View<Msg> = vstack! {
        search_field("Search", query.binding(Msg::Add)),
        picker(
            "Sort",
            sort.binding(Msg::Save),
            [("name", "Name"), ("date", "Date")],
        ),
        stepper("Count", count.binding(Msg::Check(1)), 4..=20),
        slider("Volume", volume.binding(Msg::Open(2)), 10..=100),
        submit_field("Name", query.binding(Msg::Add), Msg::Save),
    };
    let expected: View<Msg> = View::column(vec![
        View::search_field("Search", "ada", Msg::Add),
        View::picker(
            "Sort",
            "name",
            [("name", "Name"), ("date", "Date")],
            Msg::Save,
        ),
        View::stepper("Count", 12, 4..=20, Msg::Check(1)),
        View::slider("Volume", 150, 10..=100, Msg::Open(2)),
        View::submit_field("Name", "ada", Msg::Add, Msg::Save),
    ]);
    assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
    #[cfg(feature = "extended-ui")]
    {
        let day = State::new(String::from("2027-01-05"));
        let time = State::new(String::from("09:30"));
        let built: View<Msg> = vstack! {
            date_picker("Day", day.binding(Msg::Add)),
            time_picker("At", time.binding(Msg::Save)),
        };
        let expected: View<Msg> = View::column(vec![
            View::date_picker("Day", "2027-01-05", Msg::Add),
            View::time_picker("At", "09:30", Msg::Save),
        ]);
        assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
    }
}

fn alignment() -> View<Msg> {
    View::text("aligned")
}

fn spacing() -> View<Msg> {
    View::text("spaced")
}

fn mark(log: &std::cell::RefCell<Vec<&'static str>>, name: &'static str) -> View<Msg> {
    log.borrow_mut().push(name);
    View::text(name)
}

#[test]
fn stack_parameters_match_align_and_gap_modifiers() {
    let calls = std::cell::Cell::new(0);
    let log = std::cell::RefCell::new(Vec::new());
    let built: View<Msg> = vstack! {
        alignment: { log.borrow_mut().push("outer alignment"); Align::Start },
        spacing: { calls.set(calls.get() + 1); log.borrow_mut().push("outer spacing"); 12 };
        mark(&log, "Head"),
        hstack! {
            spacing: { log.borrow_mut().push("row spacing"); 6 };
            View::button("A", Msg::Add),
            View::button("B", Msg::Save),
        },
        hstack! {
            alignment: { log.borrow_mut().push("inner alignment"); Align::End },
            spacing: { log.borrow_mut().push("inner spacing"); 4 };
            text("One"),
            vstack! {
                alignment: { log.borrow_mut().push("nested alignment"); Align::Center };
                text("Nested"),
                text("Lines"),
            },
            alignment(),
            spacing(),
        },
        zstack! {
            alignment: { log.borrow_mut().push("zstack alignment"); Anchor::BottomEnd };
            mark(&log, "Layer"),
        },
    };
    assert_eq!(calls.get(), 1);
    assert_eq!(
        log.borrow().as_slice(),
        [
            "outer alignment",
            "outer spacing",
            "Head",
            "row spacing",
            "inner alignment",
            "inner spacing",
            "nested alignment",
            "zstack alignment",
            "Layer",
        ]
    );
    let expected: View<Msg> = View::column(vec![
        View::text("Head"),
        View::row(vec![
            View::button("A", Msg::Add),
            View::button("B", Msg::Save),
        ])
        .gap(6),
        View::row(vec![
            View::text("One"),
            View::column(vec![View::text("Nested"), View::text("Lines")]).align(Align::Center),
            View::text("aligned"),
            View::text("spaced"),
        ])
        .align(Align::End)
        .gap(4),
        View::zstack(Anchor::BottomEnd, vec![View::text("Layer")]),
    ])
    .align(Align::Start)
    .gap(12);
    assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
}

#[test]
#[cfg(any(feature = "extended-ui", feature = "stack-images"))]
fn image_matches_constructor() {
    let a: View<Msg> = image("/a.webp", "A", 120, ImageFit::Cover);
    let b: View<Msg> = View::image("/a.webp", "A", 120, ImageFit::Cover);
    assert_eq!(to_value(&a).unwrap(), to_value(&b).unwrap());
}

#[derive(Serialize, Deserialize)]
enum FormAction {
    Name,
    Enabled,
    Count,
    Text,
    Event,
    Unmapped,
    Other(String),
}

#[derive(Default)]
struct UiForm {
    name: State<String>,
    enabled: State<bool>,
    count: State<i32>,
    value: State<String>,
    event: State<String>,
    calls: usize,
    seen: Vec<String>,
}

impl UiForm {
    fn on_custom(&mut self, event: UiEvent<FormAction>) -> AppResult {
        self.calls += 1;
        match event {
            UiEvent::Input(_, payload) => self.seen.push(format!("input:{payload}")),
            UiEvent::Toggle(_, value) => self.seen.push(format!("toggle:{value}")),
            UiEvent::Action(FormAction::Other(payload)) => {
                self.seen.push(format!("action:{payload}"))
            }
            UiEvent::Action(_) => self.seen.push("action".into()),
        }
        Ok(())
    }
}

impl UiApp for UiForm {
    type Action = FormAction;

    bindings! {
        handle => on_custom;
        FormAction::Name => name,
        FormAction::Enabled => enabled,
        FormAction::Count => count,
        FormAction::Text => value,
        FormAction::Event => event,
    }

    fn body(&self) -> Scene<FormAction> {
        Page::new("Form", View::text("x")).into()
    }
}

#[derive(Serialize, Deserialize)]
enum QuietAction {
    Name,
    Count,
    Unmapped,
}

#[derive(Default)]
struct QuietForm {
    name: State<String>,
    count: State<i32>,
}

impl UiApp for QuietForm {
    type Action = QuietAction;

    bindings! {
        handle;
        QuietAction::Name => name,
        QuietAction::Count => count
    }

    fn body(&self) -> Scene<QuietAction> {
        Page::new("Quiet", View::text("x")).into()
    }
}

#[derive(Serialize, Deserialize)]
enum AppAction {
    Name,
    Count,
    Save,
    Unmapped,
}

#[derive(Default)]
struct UpdateForm {
    name: State<String>,
    count: State<i32>,
    saved: State<bool>,
    calls: usize,
    last: Option<String>,
}

impl UpdateForm {
    fn on_update(&mut self, event: UiEvent<AppAction>, cx: &mut Context<Self>) -> AppResult {
        self.calls += 1;
        cx.invalidate_view();
        match event {
            UiEvent::Action(AppAction::Save) => {
                self.saved.set(true);
            }
            UiEvent::Input(_, value) => self.last = Some(value),
            _ => {}
        }
        Ok(())
    }
}

impl Application for UpdateForm {
    type Action = AppAction;
    type Record = ();

    bindings! {
        update => on_update;
        AppAction::Name => name,
        AppAction::Count => count,
    }

    fn view(&self) -> Scene<AppAction> {
        Page::new("Update", View::text("x")).into()
    }
}

#[derive(Default)]
struct QuietUpdateForm {
    name: State<String>,
    count: State<i32>,
}

impl Application for QuietUpdateForm {
    type Action = AppAction;
    type Record = ();

    bindings! {
        update;
        AppAction::Name => name,
        AppAction::Count => count
    }

    fn view(&self) -> Scene<AppAction> {
        Page::new("QuietUpdate", View::text("x")).into()
    }
}

#[test]
fn bindings_generated_handle_writes_typed_fields_and_parses_i32() {
    let mut form = UiForm::default();
    form.handle(UiEvent::Input(FormAction::Name, "Ada".into()))
        .unwrap();
    assert_eq!(form.name.get().as_str(), "Ada");
    form.handle(UiEvent::Input(FormAction::Text, "field".into()))
        .unwrap();
    assert_eq!(form.value.get().as_str(), "field");
    form.handle(UiEvent::Input(FormAction::Event, "hygiene".into()))
        .unwrap();
    assert_eq!(form.event.get().as_str(), "hygiene");
    form.handle(UiEvent::Toggle(FormAction::Enabled, true))
        .unwrap();
    assert!(*form.enabled.get());
    form.handle(UiEvent::Toggle(FormAction::Enabled, false))
        .unwrap();
    assert!(!*form.enabled.get());
    form.handle(UiEvent::Input(FormAction::Count, "42".into()))
        .unwrap();
    assert_eq!(*form.count.get(), 42);
    form.handle(UiEvent::Input(FormAction::Count, "-7".into()))
        .unwrap();
    assert_eq!(*form.count.get(), -7);
    form.handle(UiEvent::Input(FormAction::Count, "2147483647".into()))
        .unwrap();
    assert_eq!(*form.count.get(), i32::MAX);
    form.handle(UiEvent::Input(FormAction::Count, "-2147483648".into()))
        .unwrap();
    assert_eq!(*form.count.get(), i32::MIN);
    assert_eq!(form.calls, 0);
    assert!(form.seen.is_empty());
}

#[test]
fn bindings_invalid_integer_keeps_state_and_skips_fallback() {
    let mut form = UiForm::default();
    form.handle(UiEvent::Input(FormAction::Count, "42".into()))
        .unwrap();
    let revision = form.count.revision();
    for input in [
        "2147483648",
        "-2147483649",
        "999999999999999999999999999",
        "secret-42",
        "",
        " 1",
        "1.5",
    ] {
        let error = form
            .handle(UiEvent::Input(FormAction::Count, input.into()))
            .unwrap_err();
        assert_eq!(error, "Invalid integer");
        assert!(!error.contains("secret-42"));
        assert_eq!(*form.count.get(), 42);
        assert_eq!(form.count.revision(), revision);
        assert_eq!(form.calls, 0);
    }
}

#[test]
fn bindings_equal_input_is_handled_without_fallback_or_invalidation() {
    let mut form = UiForm::default();
    form.handle(UiEvent::Input(FormAction::Name, "Ada".into()))
        .unwrap();
    form.handle(UiEvent::Input(FormAction::Count, "5".into()))
        .unwrap();
    form.handle(UiEvent::Toggle(FormAction::Enabled, true))
        .unwrap();
    let revisions = [
        form.name.revision(),
        form.count.revision(),
        form.enabled.revision(),
    ];
    form.handle(UiEvent::Input(FormAction::Name, "Ada".into()))
        .unwrap();
    form.handle(UiEvent::Input(FormAction::Count, "5".into()))
        .unwrap();
    form.handle(UiEvent::Toggle(FormAction::Enabled, true))
        .unwrap();
    assert_eq!(
        [
            form.name.revision(),
            form.count.revision(),
            form.enabled.revision()
        ],
        revisions
    );
    assert_eq!(form.name.get().as_str(), "Ada");
    assert_eq!(*form.count.get(), 5);
    assert!(*form.enabled.get());
    assert_eq!(form.calls, 0);
}

#[test]
fn bindings_forward_other_events_once_and_intact() {
    let mut form = UiForm::default();
    form.handle(UiEvent::Input(FormAction::Enabled, "payload".into()))
        .unwrap();
    form.handle(UiEvent::Toggle(FormAction::Name, true))
        .unwrap();
    form.handle(UiEvent::Action(FormAction::Name)).unwrap();
    form.handle(UiEvent::Input(
        FormAction::Other("foreign".into()),
        "data".into(),
    ))
    .unwrap();
    form.handle(UiEvent::Toggle(FormAction::Unmapped, false))
        .unwrap();
    form.handle(UiEvent::Action(FormAction::Other("saved".into())))
        .unwrap();
    assert_eq!(form.calls, 6);
    assert_eq!(
        form.seen,
        [
            "input:payload",
            "toggle:true",
            "action",
            "input:data",
            "toggle:false",
            "action:saved",
        ]
    );
    assert_eq!(form.name.get().as_str(), "");
    assert_eq!(form.value.get().as_str(), "");
    assert_eq!(form.event.get().as_str(), "");
    assert_eq!(*form.count.get(), 0);
    assert!(!*form.enabled.get());
}

#[test]
fn bindings_support_update_forms_without_fallback_and_trailing_commas() {
    let mut quiet = QuietForm::default();
    quiet
        .handle(UiEvent::Input(QuietAction::Name, "Ada".into()))
        .unwrap();
    quiet
        .handle(UiEvent::Toggle(QuietAction::Name, true))
        .unwrap();
    quiet
        .handle(UiEvent::Action(QuietAction::Unmapped))
        .unwrap();
    quiet
        .handle(UiEvent::Input(QuietAction::Unmapped, "ignored".into()))
        .unwrap();
    quiet
        .handle(UiEvent::Input(QuietAction::Count, "3".into()))
        .unwrap();
    assert_eq!(quiet.name.get().as_str(), "Ada");
    assert_eq!(*quiet.count.get(), 3);
    assert!(
        quiet
            .handle(UiEvent::Input(QuietAction::Count, "bad".into()))
            .is_err()
    );
    assert_eq!(*quiet.count.get(), 3);

    let mut form = UpdateForm::default();
    let mut cx = Context::<UpdateForm>::default();
    form.update(UiEvent::Input(AppAction::Name, "Ada".into()), &mut cx)
        .unwrap();
    assert_eq!(form.name.get().as_str(), "Ada");
    form.update(UiEvent::Input(AppAction::Count, "-3".into()), &mut cx)
        .unwrap();
    assert_eq!(*form.count.get(), -3);
    assert_eq!(form.calls, 0);
    assert!(
        form.update(UiEvent::Input(AppAction::Count, "1e9".into()), &mut cx)
            .is_err()
    );
    assert_eq!(*form.count.get(), -3);
    assert_eq!(form.calls, 0);
    form.update(UiEvent::Action(AppAction::Save), &mut cx)
        .unwrap();
    assert!(*form.saved.get());
    assert_eq!(form.calls, 1);
    form.update(UiEvent::Input(AppAction::Unmapped, "kept".into()), &mut cx)
        .unwrap();
    assert_eq!(form.last.as_deref(), Some("kept"));
    assert_eq!(form.calls, 2);

    let mut quiet_update = QuietUpdateForm::default();
    let mut cx = Context::<QuietUpdateForm>::default();
    quiet_update
        .update(UiEvent::Input(AppAction::Name, "Grace".into()), &mut cx)
        .unwrap();
    assert_eq!(quiet_update.name.get().as_str(), "Grace");
    quiet_update
        .update(UiEvent::Action(AppAction::Save), &mut cx)
        .unwrap();
    assert!(
        quiet_update
            .update(UiEvent::Input(AppAction::Count, "bad".into()), &mut cx)
            .is_err()
    );
    assert_eq!(*quiet_update.count.get(), 0);
}

#[derive(PartialEq, Serialize)]
enum NavRoute {
    Home,
    Detail(u32),
    Other(String),
}

#[derive(Serialize)]
enum NavAction {
    Open(NavRoute),
    Back,
}

#[test]
fn navigation_stack_matches_navigation_stack_and_mixed_keys() {
    let mut path = Navigation::new(NavRoute::Home);
    path.push(NavRoute::Detail(7));
    path.push(NavRoute::Other("x".into()));
    let built: Stack<NavAction> = crate::ui::navigation_stack! {
        path: &path,
        back: NavAction::Back,
        NavRoute::Home => ("home", Page::new("Home", View::text("List"))),
        NavRoute::Detail(id) => (42, Page::new(format!("Detail {id}"), View::text("Item"))),
        NavRoute::Other(name) => (&name, Page::new("Other", View::text(name.as_str()))),
    };
    let expected: Stack<NavAction> = path.stack(NavAction::Back, |route| match route {
        NavRoute::Home => ("home".to_string(), Page::new("Home", View::text("List"))),
        NavRoute::Detail(id) => (
            42.to_string(),
            Page::new(format!("Detail {id}"), View::text("Item")),
        ),
        NavRoute::Other(name) => (name.clone(), Page::new("Other", View::text(name.as_str()))),
    });
    assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
    let wire = to_value(&built).unwrap();
    assert_eq!(wire["pages"][0]["id"], "home");
    assert_eq!(wire["pages"][1]["id"], "42");
    assert_eq!(wire["pages"][2]["id"], "x");
    assert_eq!(built.current().title, "Other");
    assert!(built.can_go_back());
    let _ = NavAction::Open(NavRoute::Home);
}

#[test]
fn navigation_stack_depth_guards_and_missing_trailing_comma() {
    let mut path = Navigation::new(NavRoute::Home);
    path.push(NavRoute::Detail(7));
    let built: Stack<NavAction> = crate::navigation_stack! {
        path: &path,
        back: NavAction::Back,
        depth: level,
        NavRoute::Home => ("home", Page::new(format!("Home {level}"), View::text("List"))),
        NavRoute::Detail(id) if *id > 10 => ("big", Page::new("Big", View::text("Big"))),
        NavRoute::Detail(id) => (
            format!("detail-{id}-{level}"),
            Page::new(format!("Detail {level}"), View::text(format!("Item {id}"))),
        ),
        NavRoute::Other(_) => ("other", Page::new("Other", View::text("Other")))
    };
    let expected: Stack<NavAction> =
        path.stack_indexed(NavAction::Back, |depth, route| match route {
            NavRoute::Home => (
                "home".to_string(),
                Page::new(format!("Home {depth}"), View::text("List")),
            ),
            NavRoute::Detail(id) if *id > 10 => {
                ("big".to_string(), Page::new("Big", View::text("Big")))
            }
            NavRoute::Detail(id) => (
                format!("detail-{id}-{depth}"),
                Page::new(format!("Detail {depth}"), View::text(format!("Item {id}"))),
            ),
            NavRoute::Other(_) => ("other".to_string(), Page::new("Other", View::text("Other"))),
        });
    assert_eq!(to_value(&built).unwrap(), to_value(&expected).unwrap());
    let wire = to_value(&built).unwrap();
    assert_eq!(wire["pages"][1]["id"], "detail-7-1");
    assert_eq!(wire["pages"][1]["page"]["title"], "Detail 1");
    assert_eq!(built.current().title, "Detail 1");

    let mut repeated = Navigation::new(NavRoute::Home);
    repeated.push(NavRoute::Detail(7));
    repeated.push(NavRoute::Home);
    repeated.push(NavRoute::Detail(9));
    let repeated_stack: Stack<NavAction> = crate::ui::navigation_stack! {
        path: &repeated,
        back: NavAction::Back,
        depth: depth,
        NavRoute::Home => (
            format!("home-{depth}"),
            Page::new(format!("Home {depth}"), View::text("List")),
        ),
        NavRoute::Detail(id) => (
            format!("detail-{id}-{depth}"),
            Page::new(format!("Detail {depth}"), View::text(format!("Item {id}"))),
        ),
        NavRoute::Other(_) => ("other", Page::new("Other", View::text("Other"))),
    };
    let wire = to_value(&repeated_stack).unwrap();
    let pages = wire["pages"].as_array().unwrap();
    let ids: Vec<_> = pages
        .iter()
        .map(|page| page["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["home-0", "detail-7-1", "home-2", "detail-9-3"]);
    let titles: Vec<_> = pages
        .iter()
        .map(|page| page["page"]["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Home 0", "Detail 1", "Home 2", "Detail 3"]);
}

#[test]
fn navigation_stack_evaluates_once_and_keeps_hygiene() {
    let path_evals = std::cell::Cell::new(0);
    let back_evals = std::cell::Cell::new(0);
    let key_evals = std::cell::Cell::new(0);
    let page_evals = std::cell::Cell::new(0);
    let other_key_evals = std::cell::Cell::new(0);
    let other_page_evals = std::cell::Cell::new(0);
    let route = "outer";
    let mut path = Navigation::new(NavRoute::Home);
    path.push(NavRoute::Detail(7));
    let built: Stack<NavAction> = navigation_stack! {
        path: { path_evals.set(path_evals.get() + 1); &path },
        back: { back_evals.set(back_evals.get() + 1); NavAction::Back },
        NavRoute::Home => (
            { key_evals.set(key_evals.get() + 1); "home" },
            {
                page_evals.set(page_evals.get() + 1);
                Page::new("Home", View::text("List"))
            },
        ),
        NavRoute::Detail(id) => (
            { key_evals.set(key_evals.get() + 1); format!("d{id}") },
            {
                page_evals.set(page_evals.get() + 1);
                Page::new(route, View::text(route))
            },
        ),
        NavRoute::Other(_) => (
            { other_key_evals.set(other_key_evals.get() + 1); "other" },
            {
                other_page_evals.set(other_page_evals.get() + 1);
                Page::new("Other", View::text("Other"))
            },
        ),
    };
    assert_eq!(path_evals.get(), 1);
    assert_eq!(back_evals.get(), 1);
    assert_eq!(key_evals.get(), 2);
    assert_eq!(page_evals.get(), 2);
    assert_eq!(other_key_evals.get(), 0);
    assert_eq!(other_page_evals.get(), 0);
    let wire = to_value(&built).unwrap();
    assert_eq!(wire["pages"][0]["id"], "home");
    assert_eq!(wire["pages"][0]["page"]["title"], "Home");
    assert_eq!(wire["pages"][1]["id"], "d7");
    assert_eq!(wire["pages"][1]["page"]["title"], "outer");

    let unused_depth: Stack<NavAction> = navigation_stack! {
        path: &path,
        back: NavAction::Back,
        depth: depth,
        NavRoute::Home => ("home", Page::new("Home", View::text("x"))),
        NavRoute::Detail(_) => ("detail", Page::new("Detail", View::text("x"))),
        NavRoute::Other(_) => ("other", Page::new("Other", View::text("x"))),
    };
    assert_eq!(unused_depth.current().title, "Detail");
}

#[test]
fn navigation_link_matches_view_and_keeps_selected_form() {
    let shortcut: View<Msg> = navigation_link("Открыть", Msg::Open(3));
    let expected: View<Msg> = View::navigation_link("Открыть", false, Msg::Open(3));
    assert_eq!(to_value(&shortcut).unwrap(), to_value(&expected).unwrap());
    let selected: View<Msg> = View::navigation_link("Открыть", true, Msg::Open(3));
    assert_ne!(to_value(&shortcut).unwrap(), to_value(&selected).unwrap());
}

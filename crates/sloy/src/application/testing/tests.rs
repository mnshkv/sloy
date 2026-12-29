use super::{Target, TestApp};
use crate::prelude::*;

#[cfg(feature = "extended-ui")]
#[test]
fn invalid_commands_reject_both_inventory_and_activation() {
    let action = || ActionItem::new("pin", "Pin", "pin");
    let row = || View::button("Item", "open");
    for (page, message) in [
        (
            Page::new("Rows", row().context_menu(" ", [action()])),
            "requires a label",
        ),
        (
            Page::new("Rows", row()).keyboard_bar(AccessoryBar::toolbar(" ", [action()])),
            "accessible name",
        ),
        (
            Page::new("Rows", row())
                .keyboard_bar(AccessoryBar::toolbar("Edit", [action(), action()])),
            "Duplicate action ID: pin",
        ),
        (
            Page::new(
                "Rows",
                row().context_menu("More", [ActionItem::new(" ", "Pin", "pin")]),
            ),
            "requires an ID",
        ),
        (
            Page::new("Rows", row().context_menu("More", [action(), action()])),
            "Duplicate action ID: pin",
        ),
        (
            Page::new(
                "Rows",
                View::menu("More", [action().menu_item(), action().menu_item()]),
            ),
            "Duplicate action ID: pin",
        ),
        (
            Page::new("Rows", row()).toolbar([
                action().toolbar(Placement::Primary),
                action().toolbar(Placement::Secondary),
            ]),
            "Duplicate action ID: pin",
        ),
        (
            Page::new("Rows", row()).toolbar([action()
                .shortcut(Shortcut::primary('!'))
                .toolbar(Placement::Primary)]),
            "letter or digit",
        ),
    ] {
        let scene = Scene::from(page);
        let error = super::controls::list(&scene).unwrap_err();
        assert!(error.contains(message), "{error}");
        let binding = super::controls::find(&scene, None, Target::action("pin"));
        assert!(matches!(binding, Err(e) if e == error));
    }
}

#[derive(Default)]
struct Demo {
    saved: String,
    name: String,
    events: Vec<String>,
    selected: bool,
    page: String,
}
impl Application for Demo {
    type Action = String;
    type Record = String;

    fn start(&mut self, rows: Records<String>, _: &mut Context<Self>) -> AppResult {
        self.saved = rows
            .into_iter()
            .find(|(k, _)| k == "name")
            .map(|(_, v)| v)
            .unwrap_or_default();
        Ok(())
    }
    fn update(&mut self, event: UiEvent<String>, cx: &mut Context<Self>) -> AppResult {
        match event {
            UiEvent::Action(action) => {
                if action == "save" {
                    self.saved.clone_from(&self.name);
                    cx.records.put("name", self.name.clone());
                }
                self.page.clone_from(&action);
                self.events.push(action);
            }
            UiEvent::Input(action, value) => {
                self.events.push(action);
                self.name = value;
            }
            UiEvent::Toggle(action, value) => {
                self.events.push(action);
                self.selected = value;
            }
        }
        Ok(())
    }
    fn view(&self) -> Scene<String> {
        if self.page == "numbers" {
            let n = self.name.parse().unwrap_or(-2);
            return Page::new(
                "Controls",
                View::column([
                    View::slider("Volume", n, -5..=10, "volume".into())
                        .step(6)
                        .slider_ticks(true)
                        .slider_symbols("−", "+")
                        .labels_hidden(true)
                        .test_id("level"),
                    View::stepper("Quantity", n, -5..=10, "quantity".into())
                        .key("count")
                        .padding(4)
                        .step(6),
                    View::stepper("Single", 1, 1..=4, "one".into()).step(5),
                    #[cfg(feature = "extended-ui")]
                    View::page_control("Slides", n.max(0) as u16, 8, "volume".into()),
                    #[cfg(feature = "extended-ui")]
                    View::page_control("Cover", 2, 1, "volume".into()),
                    #[cfg(feature = "extended-ui")]
                    View::page_control("Empty", 0, 0, "volume".into()),
                    View::slider("Blocked", 0, 0..=10, "blocked".into()).disabled(true),
                    View::stepper(
                        "Extreme",
                        self.name.parse().unwrap_or(i32::MIN),
                        i32::MIN..=i32::MAX,
                        "extreme".into(),
                    )
                    .step(u32::MAX),
                ]),
            )
            .into();
        }
        if self.page == "ids" {
            let name = if self.selected {
                "Название"
            } else {
                "Name"
            };
            return Page::new(
                "Test hooks",
                View::adaptive_stack(
                    480,
                    [
                        View::submit_field(name, "sensitive text", "edit", "save")
                            .key("reconcile")
                            .padding(8)
                            .overlay(Anchor::End, View::button("Help", "help").test_id("help"))
                            .test_id("profile.name"),
                        View::toggle("Русский", self.selected, "locale").test_id("lang"),
                        View::button("Go", "go").test_id("duplicate"),
                        View::field("Filter", "sensitive filter", "filter").test_id("duplicate"),
                        View::card([View::button("Go", "other").test_id("other")])
                            .test_id("container")
                            .disabled(true),
                        View::button("Blank", "empty").test_id("   "),
                    ],
                )
                .map(str::to_owned),
            )
            .into();
        }
        if self.page == "saving" {
            return Page::new(
                "Save",
                View::column([
                    View::card([
                        View::submit_field("Name", "", "edit".into(), "send".into()),
                        View::toggle("Draft", false, "draft".into()),
                        View::picker("Option", "a", [("a", "A"), ("b", "B")], "pick".into()),
                        View::button("Send", "send".into())
                            .disabled(false)
                            .key("submit"),
                        View::button("Delete", "delete".into()).disabled(true),
                    ])
                    .disabled(!self.selected),
                    View::switch("Ready", self.selected, "ready".into()),
                    View::toggle_button("Pin", self.selected, "pin".into())
                        .key("settings")
                        .overlay(
                            Anchor::TopEnd,
                            self.selected.then(|| View::button("Clear", "clear".into())),
                        ),
                ]),
            )
            .into();
        }
        if self.page == "choices" {
            let mut content = vec![
                View::picker(
                    "Size",
                    &self.name,
                    [("s", "Small"), ("l", "Large")],
                    "size".to_owned(),
                ),
                View::picker("Broken", "", [("a", "A"), ("a", "B")], "dup".to_owned()),
            ];
            #[cfg(feature = "extended-ui")]
            content.extend([
                View::segmented(
                    "Plan",
                    &self.name,
                    [("day", "Today"), ("week", "Weekly")],
                    "plan".to_owned(),
                ),
                View::radio_group(
                    "Size",
                    &self.name,
                    [
                        RadioOption::new("sm", "Small").detail("One box"),
                        RadioOption::new("xl", "Extra large").disabled(true),
                    ],
                    "boxes",
                )
                .key("boxes")
                .map(str::to_owned),
                View::icon_button("Share", Icon::Share, "share".to_owned()),
                View::color_picker("Color", 0x442211, "color".to_owned()),
                View::color_well("Tint", None, "tint").map(str::to_owned),
                View::color_well("Locked", 0xffffff, "blocked".to_owned()).disabled(true),
                View::toggle_icon_button("Star", Icon::Star, true, "star".to_owned()),
            ]);
            content.push(View::divider());
            return Page::new(
                "Edit",
                View::card([View::scroll("Options", Axis::Vertical, content).max_height(180)]),
            )
            .into();
        }
        let row = |key: &str| {
            View::column([View::button("Open", key.to_owned()).style("primary")])
                .padding(4)
                .key(key)
        };
        let home = Page::new(
            "Home",
            View::list([
                row("first"),
                row("second"),
                View::submit_field("Name", &self.name, "edit".to_owned(), "save".to_owned()),
                View::toggle("Visible", self.selected, "toggle".to_owned()),
                View::text_editor("Description", "", "body".to_owned()),
            ]),
        )
        .searchable(
            Search::new("Query", &self.name, "query".to_owned())
                .submit("search".to_owned())
                .leading_action("Folders", Icon::Sidebar, "folders".to_owned())
                .accessory("Filters", Icon::Filter, "filters".to_owned()),
        )
        .overlay(View::button("Help", "help".to_owned()));
        #[cfg(feature = "extended-ui")]
        if self.page == "tabs" {
            return Tabs::new(
                "home",
                [
                    Tab::new("home", "Home", Icon::Star, "tabs".to_owned()),
                    Tab::new("split", "Browse", Icon::Star, "split".to_owned()),
                ],
                Stack::new("home", home, "back".to_owned()),
            )
            .sidebar_button("Show folders", "toggle folders".to_owned())
            .into();
        }
        #[cfg(feature = "extended-ui")]
        if self.page == "split" {
            return Scene::Split(Box::new(Split {
                sidebar: home,
                content: Page::new("Results", View::button("Open", "result".to_owned())),
                detail: Page::new("Item", View::button("Open", "detail".to_owned())),
                current: Column::Content,
                show_sidebar: false,
                back: "tabs".to_owned(),
                dismiss: "dismiss".to_owned(),
            }));
        }
        #[cfg(feature = "stack")]
        if self.page == "first" {
            return Stack::new("home", home, "back".to_owned())
                .push(
                    "first",
                    Page::new("First", View::button("Open", "details".to_owned())).toolbar([
                        ToolbarItem::new(
                            Placement::Primary,
                            "Lock",
                            Icon::Star,
                            "locked".to_owned(),
                        )
                        .disabled(true),
                    ]),
                )
                .into();
        }
        #[cfg(feature = "extended-ui")]
        if matches!(self.page.as_str(), "help" | "alert" | "picker") {
            let sheet = Sheet::new(
                "help",
                "Help",
                View::column([
                    FormField::new("Name", &self.name, "draft".to_owned())
                        .hint("As it appears on your ticket")
                        .error(if self.name.is_empty() { "Required" } else { "" })
                        .submit("save".to_owned())
                        .into(),
                    FormField::new("Blocked", "private", "no".to_owned())
                        .disabled(true)
                        .into(),
                    FormField::new("Alias", &self.name, "nickname".to_owned())
                        .max_length(3)
                        .into(),
                    FormField::new("Reference", "private", "no".to_owned())
                        .read_only(true)
                        .submit("open".to_owned())
                        .into(),
                    View::button("Ask", "alert".to_owned()),
                    View::disclosure(
                        "More",
                        self.selected,
                        "expand".to_owned(),
                        [View::button("Nested", "nested".to_owned())],
                    ),
                ]),
                "cancel".to_owned(),
                "save".to_owned(),
            )
            .labels("Close", "Save")
            .disabled(self.name.is_empty());
            let sheet = if self.page == "picker" {
                sheet.sheet(
                    Sheet::new(
                        "choose",
                        "Choose",
                        View::text("City"),
                        "help".into(),
                        "confirm".into(),
                    )
                    .labels("Back", "Apply")
                    .subtitle("Current selection")
                    .title_display_mode(TitleDisplayMode::InlineLeading)
                    .symbols(Icon::Back, Icon::Done)
                    .presentation_side(WindowSide::Right)
                    .accessory("Share", Icon::Share, "share".into()),
                )
            } else {
                sheet
            };
            let scene = Scene::from(home).sheet(sheet);
            return if self.page == "alert" {
                scene
                    .alert(
                        Alert::new("ask", "Ask", "Sure?", "help".to_owned())
                            .field(
                                FormField::new("Reason", &self.name, "reason".into())
                                    .max_length(12)
                                    .submit("answer".into()),
                            )
                            .primary(
                                AlertAction::new("Continue", "confirm".into())
                                    .disabled(self.name.is_empty()),
                            )
                            .actions([
                                AlertAction::new("Erase", "erase".into()).destructive(),
                                AlertAction::new("Other", "other".into()).disabled(true),
                            ]),
                    )
                    .theme("hig")
            } else {
                scene
            };
        }
        Scene::from(home).theme("material3")
    }
}

#[test]
#[cfg(feature = "extended-ui")]
fn child_sheet_exposes_only_its_own_controls() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("picker".into())?;
    assert!(app.tap("Save").is_err());
    assert!(app.fill("Name", "behind").is_err());
    app.tap("Back")?;
    assert!(app.tap("Apply").is_err());
    app.fill("Name", "draft")?;
    app.action("picker".into())?;
    app.tap("Share")?;
    assert_eq!(
        app.model().events,
        ["picker", "help", "draft", "picker", "share"]
    );
    Ok(())
}

#[test]
#[cfg(feature = "extended-ui")]
fn prompt_exposes_only_its_own_fields_and_enabled_actions() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("alert".into())?;
    assert!(app.tap("Continue").is_err());
    assert!(app.tap("Other").is_err());
    assert!(app.control("Name").is_err());
    assert!(app.fill("Reason", "1234567890123").is_err());
    app.fill("Reason", "Changed")?;
    assert!(app.control("Continue")?.enabled);
    app.submit("Reason")?;
    assert_eq!(app.model().events, ["alert", "reason", "answer"]);
    app.action("alert".into())?;
    app.tap("Erase")?;
    assert_eq!(app.model().page, "erase");
    Ok(())
}

#[test]
#[cfg(feature = "extended-ui")]
fn page_controls_are_adjustable_by_index() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("numbers".into())?;
    assert!(app.control("Empty").is_err());
    assert!(!app.control("Cover")?.enabled);
    assert_eq!(app.control("Slides")?.number, Some(0));
    assert!(app.set_slider("Slides", 8).is_err());
    app.set_slider("Slides", 7)?;
    assert_eq!(app.control("Slides")?.number, Some(7));
    Ok(())
}

#[test]
fn numeric_controls_share_limits_and_dispatch_one_decimal_input_per_change() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("numbers".into())?;
    let slider = Target::id("level");
    let stepper = Target::within("count", "Quantity");
    let items = app.controls()?;
    assert_eq!(items[0].kind, super::ControlKind::Slider);
    assert_eq!(items[1].kind, super::ControlKind::Stepper);
    let range = items[0].range.unwrap();
    assert_eq!((range.min, range.max, range.step), (-5, 7, 6));
    assert!(!serde_json::to_string(&items).unwrap().contains("number"));
    assert_eq!(app.control(slider)?.number, Some(1));
    assert_eq!(app.control(stepper)?.range, Some(range));
    assert!(!app.control("Single")?.enabled);
    assert!(app.increment("Single").is_err());
    assert!(app.increment(slider).is_err());
    assert!(app.set_slider("Blocked", 1).is_err());
    assert!(app.set_slider(slider, 4).unwrap_err().contains("step 6"));
    assert!(app.set_slider(slider, 10).is_err());
    app.set_slider(slider, 1)?;
    assert_eq!(app.model().events, ["numbers"]);
    app.increment(stepper)?;
    assert_eq!(app.model().name, "7");
    assert!(app.increment(stepper).is_err());
    app.decrement(stepper)?;
    app.set_slider(slider, -5)?;
    assert_eq!(app.model().name, "-5");
    assert!(app.decrement(stepper).is_err());
    assert_eq!(
        app.model().events,
        ["numbers", "quantity", "quantity", "volume"]
    );
    app.increment("Extreme")?;
    assert_eq!(app.control("Extreme")?.number, Some(i32::MAX));
    assert!(app.increment("Extreme").is_err());
    app.decrement("Extreme")?;
    assert_eq!(app.control("Extreme")?.number, Some(i32::MIN));
    assert!(app.decrement("Extreme").is_err());
    Ok(())
}

#[test]
fn test_ids_are_language_independent_and_inventory_omits_values_and_actions() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("ids".into())?;
    let info = app.controls()?;
    assert_eq!(info.len(), 7);
    assert_eq!(info[0].kind, super::ControlKind::Field);
    assert_eq!(info[0].label, "Name");
    assert!(info[0].can_submit);
    assert_eq!(info[0].test_id, Some("profile.name"));
    assert_eq!(info[1].test_id, Some("help"));
    assert!(!info[5].enabled);
    assert_eq!(info[6].test_id, None);
    let json = serde_json::to_string(&info).unwrap();
    for secret in ["sensitive", "reconcile", "save", "locale"] {
        assert!(!json.contains(secret));
    }
    assert!(
        app.tap(Target::id("duplicate"))
            .unwrap_err()
            .contains("Ambiguous")
    );
    assert!(
        app.tap(Target::id("other"))
            .unwrap_err()
            .contains("Disabled")
    );
    assert!(app.tap(Target::id("container")).is_err());
    assert!(app.fill(Target::id("reconcile"), "ignored").is_err());
    assert!(app.fill(Target::id("Name"), "ignored").is_err());
    assert!(app.tap(Target::id("   ")).is_err());
    assert_eq!(app.model().events, ["ids"]);
    app.set_checked(Target::id("lang"), true)?;
    assert_eq!(app.controls()?[0].label, "Название");
    assert!(app.fill("Name", "stale").is_err());
    let target = Target::id("profile.name");
    app.fill(target, "Tea")?;
    app.submit(target)?;
    assert_eq!(app.model().saved, "Tea");
    assert!(app.control(target).is_err());
    assert!(!app.controls()?.iter().any(|entry| entry.test_id.is_some()));
    Ok(())
}

#[test]
fn inspection_reads_disabled_and_active_controls_without_dispatching() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    let at = line!() + 1;
    let err = app.control("Open").unwrap_err();
    assert!(err.starts_with(&format!("{}:{at}:", file!())));
    assert!(err.contains("Ambiguous control"));
    assert!(app.control(Target::within("first", "Open"))?.enabled);
    app.action("saving".into())?;
    assert!(!app.control("Name")?.enabled);
    assert!(!app.control("Send")?.enabled);
    assert_eq!(app.control("Ready")?.checked, Some(false));
    assert_eq!(app.control("Pin")?.pressed, Some(false));
    assert_eq!(app.control("Option")?.selection, Some("a"));
    let clear = Target::within("settings", "Clear");
    assert!(app.control(clear).is_err());
    assert_eq!(app.model().events, ["saving"]);
    app.set_checked("Ready", true)?;
    assert!(app.control("Send")?.enabled);
    assert!(!app.control("Delete")?.enabled);
    assert_eq!(app.control("Ready")?.checked, Some(true));
    assert_eq!(app.control("Pin")?.pressed, Some(true));
    assert!(app.control(clear)?.enabled);
    app.tap(clear)?;
    assert_eq!(app.model().events, ["saving", "ready", "clear"]);
    Ok(())
}

#[test]
fn inherited_availability_applies_to_only_the_current_subtree() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("saving".into())?;
    for result in [
        app.fill("Name", "changed"),
        app.submit("Name"),
        app.tap(Target::within("submit", "Send")),
        app.set_checked("Draft", true),
        app.choose("Option", "b"),
    ] {
        assert!(result.unwrap_err().contains("Disabled"));
    }
    assert_eq!(app.model().events, ["saving"]);
    app.set_checked("Ready", true)?;
    assert!(app.tap("Delete").unwrap_err().contains("Disabled"));
    app.fill("Name", "text")?;
    app.choose("Option", "b")?;
    app.tap("Send")?;
    assert_eq!(
        app.model().events,
        ["saving", "ready", "edit", "pick", "send"]
    );
    Ok(())
}

#[cfg(feature = "extended-ui")]
#[test]
fn a_color_input_distinguishes_an_empty_well_from_black() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("choices".to_owned())?;
    assert_eq!(app.control("Tint")?.color, None);
    assert_eq!(app.control("Color")?.color, Some(0x442211));
    app.set_color("Tint", 0)?;
    assert_eq!(app.model().name, "#000000");
    app.set_color("Color", 0x442211)?;
    assert!(app.set_color("Locked", 0).is_err());
    app.set_color("Color", 0xab0088ff)?;
    assert_eq!(app.model().name, "#0088ff");
    assert_eq!(app.model().events, ["choices", "tint", "color"]);
    Ok(())
}

#[test]
fn choices_use_bound_keys_and_validate_before_dispatch() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("choices".to_owned())?;
    assert!(
        app.choose("Broken", "a")
            .unwrap_err()
            .contains("Duplicate option")
    );
    #[cfg(not(feature = "extended-ui"))]
    {
        assert!(
            app.choose("Size", "Small")
                .unwrap_err()
                .contains("Unknown option")
        );
        app.choose("Size", "s")?;
        app.choose("Size", "s")?;
        assert_eq!(app.model().events, ["choices", "size"]);
    }
    #[cfg(feature = "extended-ui")]
    {
        assert!(app.choose("Size", "sm").unwrap_err().contains("Ambiguous"));
        let boxes = Target::within("boxes", "Size");
        assert!(
            app.choose(boxes, "xl")
                .unwrap_err()
                .contains("Disabled option")
        );
        assert!(
            app.choose(boxes, "Small")
                .unwrap_err()
                .contains("Unknown option")
        );
        app.choose(boxes, "sm")?;
        app.choose(boxes, "sm")?;
        assert_eq!(app.control(boxes)?.selection, Some("sm"));
        app.choose("Plan", "week")?;
        assert_eq!(app.control("Plan")?.selection, Some("week"));
        assert_eq!(app.control("Star")?.pressed, Some(true));
        assert_eq!(app.control("Share")?.pressed, None);
        assert_eq!(app.model().name, "week");
        app.tap("Share")?;
        assert_eq!(app.model().events, ["choices", "boxes", "plan", "share"]);
    }
    Ok(())
}

#[test]
fn search_leading_action_survives_typing_and_the_empty_query_restores_the_accessory() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.tap("Folders")?;
    app.tap("Filters")?;
    app.fill("Query", "apple")?;
    assert!(app.tap("Filters").is_err());
    app.tap("Folders")?;
    app.fill("Query", "")?;
    app.tap("Filters")?;
    assert_eq!(
        app.model().events,
        ["folders", "filters", "query", "folders", "query", "filters"]
    );
    Ok(())
}

#[test]
fn interactions_require_a_unique_active_binding_and_never_guess() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    let call_line = line!() + 1;
    let error = app.tap("Open").unwrap_err();
    assert!(error.contains("Ambiguous"));
    assert!(error.starts_with(&format!("{}:{call_line}:", file!())));
    assert!(app.tap("Name").unwrap_err().contains("Open"));
    assert!(app.fill("Open", "ignored").is_err());
    assert!(app.submit("Description").is_err());
    assert!(app.tap(Target::within("third", "Open")).is_err());
    assert!(app.model().events.is_empty());
    app.tap(Target::within("second", "Open"))?;
    app.fill("Query", "text")?;
    app.submit("Query")?;
    app.fill("Description", "detail")?;
    app.set_checked("Visible", true)?;
    app.set_checked("Visible", true)?;
    app.set_checked("Visible", false)?;
    assert_eq!(
        app.model().events,
        ["second", "query", "search", "body", "toggle", "toggle"]
    );
    Ok(())
}

#[test]
fn bound_input_and_submit_are_restored_after_restart() -> AppResult {
    let mut app = TestApp::<Demo>::with_storage(vec![], Environment::default())?;
    app.fill("Name", "Вера")?;
    app.submit("Name")?;
    app.restart()?;
    assert_eq!(app.model().saved, "Вера");
    Ok(())
}

#[cfg(feature = "stack")]
#[test]
fn only_the_top_page_receives_events_and_back_needs_a_parent() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    assert!(app.tap("Назад").is_err());
    app.tap(Target::within("first", "Open"))?;
    assert!(app.tap("Help").is_err());
    assert!(app.fill("Name", "hidden").is_err());
    assert!(app.tap("Lock").unwrap_err().contains("Disabled"));
    app.tap("Назад")?;
    app.fill("Name", "visible")?;
    assert_eq!(app.model().events, ["first", "back", "edit"]);
    Ok(())
}

#[cfg(feature = "extended-ui")]
#[test]
fn tabs_allow_switching_and_only_the_current_split_column_is_active() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("tabs".to_owned())?;
    app.fill("Name", "Visible")?;
    app.tap("Browse")?;
    assert!(app.tap("Browse").is_err());
    assert!(app.fill("Name", "Hidden").is_err());
    app.tap("Open")?;
    assert_eq!(app.model().name, "Visible");
    assert_eq!(app.model().events, ["tabs", "edit", "split", "result"]);
    Ok(())
}

#[cfg(feature = "extended-ui")]
#[test]
fn wide_sidebar_button_sends_its_own_action() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.action("tabs".to_owned())?;
    app.tap("Show folders")?;
    assert_eq!(app.model().events, ["tabs", "toggle folders"]);
    Ok(())
}

#[cfg(feature = "extended-ui")]
#[test]
fn field_limits_match_native_utf16_and_read_only_keeps_return() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.tap("Help")?;
    let alias = app.control("Alias")?;
    assert_eq!(alias.max_length, Some(3));
    assert!(!alias.read_only);
    let info = app.controls()?;
    let reference = info.iter().find(|item| item.label == "Reference").unwrap();
    assert!(reference.enabled && reference.read_only && reference.can_submit);
    assert!(!serde_json::to_string(&info).unwrap().contains("private"));
    app.fill("Alias", "A😀")?;
    let failure = app.fill("Alias", "A😀B").unwrap_err();
    assert!(failure.contains("3 UTF-16") && failure.contains("tests.rs:"));
    assert!(!failure.contains("A😀B"));
    let failure = app.fill("Reference", "private edit").unwrap_err();
    assert!(failure.contains("Read-only") && !failure.contains("private"));
    assert_eq!(app.model().name, "A😀");
    app.submit("Reference")?;
    assert_eq!(app.model().events, ["help", "nickname", "open"]);
    Ok(())
}

#[cfg(feature = "extended-ui")]
#[test]
fn dialogs_mask_lower_layers_and_form_state_is_observable() -> AppResult {
    let mut app = TestApp::<Demo>::start()?;
    app.tap("Help")?;
    assert_eq!(app.field_error("Name")?, Some("Required"));
    assert!(!app.control("Save")?.enabled);
    assert!(!format!("{:?}", app.control("Blocked")?).contains("private"));
    assert!(app.tap("Save").unwrap_err().contains("Disabled"));
    assert!(
        !app.fill("Blocked", "ignored")
            .unwrap_err()
            .contains("private")
    );
    assert!(app.tap("Nested").is_err());
    app.set_checked("More", true)?;
    app.tap("Ask")?;
    assert!(app.control("Name").is_err());
    assert!(app.fill("Name", "hidden").is_err());
    assert!(app.tap("Close").is_err());
    app.tap("Отмена")?;
    app.fill("Name", "Анна")?;
    assert!(app.control("Save")?.enabled);
    assert_eq!(app.field_error("Name")?, None);
    app.tap("Save")?;
    assert_eq!(app.model().saved, "Анна");
    assert_eq!(
        app.model().events,
        ["help", "expand", "alert", "help", "draft", "save"]
    );
    Ok(())
}

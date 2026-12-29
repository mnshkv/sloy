//! An action describes one model event, regardless of how a user invokes it.
use crate::{MenuAction, Placement, Symbol, ToolbarItem, View};
use serde::Serialize;

wire_enum! {
    /// The logical edge exposed by the gesture, mirrored in right-to-left layouts.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SwipeEdge {
        Leading,
        Trailing,
    }
}

/// A letter or digit with Command on Apple platforms or Control elsewhere.
/// Add Shift or Alt explicitly. Shortcuts never consume text editor input.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Shortcut {
    pub key: char,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub shift: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub alt: bool,
}

impl Shortcut {
    pub fn primary(key: char) -> Self {
        Self {
            key,
            shift: false,
            alt: false,
        }
    }

    pub fn shift(mut self) -> Self {
        self.shift = true;
        self
    }

    pub fn alt(mut self) -> Self {
        self.alt = true;
        self
    }
}

/// A stable ID within an action group, a localized label and one event.
/// Marking an action destructive changes its appearance only. Model explicit
/// confirmation with an alert when the operation is irreversible.
///
/// ```
/// use sloy::prelude::*;
/// let row = View::button("Open", "open").key(42).context_menu("Message actions", [
///     ActionItem::new("pin", "Pin", "pin").symbol(Icon::Pin)
///         .swipe(SwipeEdge::Leading).shortcut(Shortcut::primary('p').shift()),
///     ActionItem::new("delete", "Delete", "delete").destructive()
///         .symbol(Icon::Trash).swipe(SwipeEdge::Trailing),
/// ]);
/// ```
#[derive(Clone, Debug, Serialize)]
pub struct ActionItem<M> {
    pub id: String,
    pub label: String,
    pub on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<Symbol>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected: Option<bool>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub destructive: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub swipe: Option<SwipeEdge>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<Shortcut>,
}

impl<M> ActionItem<M> {
    pub fn new(id: impl Into<String>, label: impl Into<String>, on: M) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            on,
            symbol: None,
            selected: None,
            disabled: false,
            destructive: false,
            swipe: None,
            shortcut: None,
        }
    }

    pub fn symbol(mut self, symbol: impl Into<Symbol>) -> Self {
        self.symbol = Some(symbol.into());
        self
    }

    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = Some(selected);
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }

    /// Reveal a button on this edge. A swipe alone never submits the event.
    pub fn swipe(mut self, edge: SwipeEdge) -> Self {
        self.swipe = Some(edge);
        self
    }

    pub fn shortcut(mut self, shortcut: Shortcut) -> Self {
        self.shortcut = Some(shortcut);
        self
    }

    /// A visible, labelled button. Its shortcut is active while it has focus.
    pub fn button(self) -> View<M> {
        View::ActionButton {
            item: self.direct(),
        }
    }

    fn direct(mut self) -> Box<Self> {
        self.swipe = None;
        Box::new(self)
    }

    /// Reuse this command in a standalone View::menu. Keep the binding,
    /// ID, shortcut and state. Swipe edges only apply to decorated rows.
    pub fn menu_item(self) -> MenuAction<M> {
        MenuAction {
            id: Some(self.id),
            label: self.label,
            on: self.on,
            shortcut: self.shortcut,
            symbol: self.symbol,
            selected: self.selected,
            disabled: self.disabled,
            destructive: self.destructive,
        }
    }

    /// Use the same command in the adaptive page toolbar. A command without
    /// a symbol goes into the overflow menu so it never creates a blank button.
    pub fn toolbar(self, placement: Placement) -> ToolbarItem<M> {
        let menu_only = self.symbol.is_none();
        let symbol = self.symbol.unwrap_or_else(|| Symbol::Text(String::new()));
        let mut tool = ToolbarItem::new(placement, self.label, symbol, self.on);
        tool.id = Some(self.id);
        tool.shortcut = self.shortcut;
        tool.selected = self.selected;
        tool.disabled = self.disabled;
        tool.destructive = self.destructive;
        tool.menu_only = menu_only;
        tool
    }

    pub(crate) fn map<N>(self, f: impl FnOnce(M) -> N) -> ActionItem<N> {
        ActionItem {
            id: self.id,
            label: self.label,
            on: f(self.on),
            symbol: self.symbol,
            selected: self.selected,
            disabled: self.disabled,
            destructive: self.destructive,
            swipe: self.swipe,
            shortcut: self.shortcut,
        }
    }
}

/// Optional slots in a menu anchored to a stable row. The preview is
/// presentation only. Controls inside the accessory use normal UI events.
#[derive(Debug, Serialize)]
pub struct MenuPanel<M> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<View<M>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessory: Option<View<M>>,
}

impl<M> Default for MenuPanel<M> {
    fn default() -> Self {
        Self {
            preview: None,
            accessory: None,
        }
    }
}

impl<M> MenuPanel<M> {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn preview(mut self, content: View<M>) -> Self {
        self.preview = Some(content);
        self
    }

    pub fn accessory(mut self, content: View<M>) -> Self {
        self.accessory = Some(content);
        self
    }
}

impl<M> View<M> {
    /// Pull down at the top of the content, or activate the accessible refresh
    /// button. Set refreshing while work is in flight to block duplicate requests.
    /// The content stays interactive, including during a refresh.
    pub fn refreshable(self, refreshing: bool, action: ActionItem<M>) -> Self {
        self.wrap_layout(|body| Self::Refreshable {
            refreshing,
            item: action.direct(),
            body: Box::new(body),
        })
    }

    /// Show non-modal feedback with one action. Use Page::overlay for a
    /// stationary message. The model owns dismissal, including any timeout.
    pub fn snackbar(message: impl Into<String>, action: ActionItem<M>) -> Self {
        Self::Snackbar {
            message: message.into(),
            item: action.direct(),
        }
    }

    /// Attach a named menu to a view. The menu is available via the More
    /// button, secondary click, long press and the keyboard. Adjacent groups
    /// merge in order. Their outermost label names the combined menu.
    pub fn context_menu(
        self,
        label: impl Into<String>,
        items: impl IntoIterator<Item = ActionItem<M>>,
    ) -> Self {
        self.attach_menu(label, items, None)
    }

    /// Set the sibling key and keep the menu attached to this record across
    /// reordering. The SDK mounts the optional panel only while the menu is
    /// open and dismisses it when the corresponding row leaves the tree.
    pub fn anchored_menu(
        self,
        key: impl ToString,
        label: impl Into<String>,
        items: impl IntoIterator<Item = ActionItem<M>>,
        panel: MenuPanel<M>,
    ) -> Self {
        self.attach_menu(label, items, Some(Box::new(panel)))
            .key(key)
    }

    fn attach_menu(
        self,
        label: impl Into<String>,
        items: impl IntoIterator<Item = ActionItem<M>>,
        panel: Option<Box<MenuPanel<M>>>,
    ) -> Self {
        self.wrap_layout(|view| match view {
            Self::Actions {
                items: mut previous,
                panel: current,
                body,
                ..
            } => {
                previous.extend(items);
                Self::Actions {
                    label: label.into(),
                    items: previous,
                    panel: panel.or(current),
                    body,
                }
            }
            body => Self::Actions {
                label: label.into(),
                items: items.into_iter().collect(),
                panel,
                body: Box::new(body),
            },
        })
    }

    /// Put a group of commands on one logical edge. All commands are also
    /// available from the same accessible menu, without requiring a swipe.
    pub fn swipe_actions(
        self,
        label: impl Into<String>,
        edge: SwipeEdge,
        items: impl IntoIterator<Item = ActionItem<M>>,
    ) -> Self {
        self.context_menu(label, items.into_iter().map(|action| action.swipe(edge)))
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;
    use crate::testing::{Target, TestApp};
    use serde_json::{json, to_value};

    #[test]
    fn anchored_preview_and_accessory_follow_the_row_and_map_once() {
        let row = View::button("Read", 1)
            .anchored_menu(
                "post-8",
                "Post",
                [ActionItem::new("pin", "Pin", 2)],
                MenuPanel::new()
                    .preview(View::text("Excerpt"))
                    .accessory(View::button("Like", 3)),
            )
            .swipe_actions(
                "Post",
                SwipeEdge::Trailing,
                [ActionItem::new("archive", "Archive", 4)],
            )
            .map(|value| value * 10);
        let wire = to_value(row).unwrap();
        assert_eq!(wire["key"], "post-8");
        assert_eq!(wire["body"]["body"]["on"], 10);
        assert_eq!(wire["body"]["panel"]["preview"]["text"], "Excerpt");
        assert_eq!(wire["body"]["panel"]["accessory"]["on"], 30);
        assert_eq!(wire["body"]["items"][0]["on"], 20);
        assert_eq!(wire["body"]["items"][1]["on"], 40);
    }

    #[test]
    fn refresh_is_one_action_and_busy_content_remains_interactive() -> AppResult {
        #[derive(Default)]
        struct Feed {
            busy: bool,
            opens: usize,
        }
        impl Application for Feed {
            type Record = ();
            type Action = String;
            fn update(&mut self, event: UiEvent<String>, cx: &mut Context<Self>) -> AppResult {
                if let UiEvent::Action(action) = event {
                    match action.as_str() {
                        "refresh" => {
                            self.busy = true;
                            cx.after("update", std::time::Duration::from_secs(1), "done".into());
                        }
                        "done" => self.busy = false,
                        "open" => self.opens += 1,
                        _ => unreachable!(),
                    }
                }
                Ok(())
            }
            fn view(&self) -> Scene<String> {
                let body = View::button("Open", "open")
                    .key("inbox")
                    .test_id("open")
                    .refreshable(self.busy, ActionItem::new("reload", "Refresh", "refresh"))
                    .map(String::from);
                Page::new("Feed", body).into()
            }
        }
        let mut app = TestApp::<Feed>::start()?;
        let refresh = Target::action_in("inbox", "reload");
        app.tap(refresh)?;
        assert!(!app.control(refresh)?.enabled);
        assert!(app.tap(refresh).is_err());
        app.tap(Target::id("open"))?;
        assert_eq!(app.model().opens, 1);
        app.fire("update")?;
        assert!(app.control(refresh)?.enabled);
        Ok(())
    }

    #[test]
    fn standalone_commands_map_once_and_expose_the_current_undo_action() -> AppResult {
        struct Payload(u8);
        let command = || {
            ActionItem::new("save", "Save", Payload(7))
                .symbol(Icon::Pin)
                .swipe(SwipeEdge::Leading)
                .shortcut(Shortcut::primary('s'))
                .selected(true)
        };
        let mut calls = 0;
        let body =
            View::column([command().button(), View::snackbar("Saved", command())]).map(|p| {
                calls += 1;
                p.0
            });
        assert_eq!(calls, 2);
        let children = &to_value(body).unwrap()["children"];
        assert_eq!(children[0]["kind"], "actionButton");
        assert_eq!(children[1]["kind"], "snackbar");
        assert_eq!(children[1]["message"], "Saved");
        for index in 0..2 {
            assert_eq!(
                children[index]["item"],
                json!({
                    "id":"save","label":"Save","symbol":{"icon":"pin"},
                    "shortcut":{"key":"s"},"on":7,"selected":true
                })
            );
        }

        #[derive(Default)]
        struct Archive(bool);
        impl Application for Archive {
            type Record = ();
            type Action = bool;
            fn update(&mut self, event: UiEvent<bool>, _: &mut Context<Self>) -> AppResult {
                if let UiEvent::Action(value) = event {
                    self.0 = value
                }
                Ok(())
            }
            fn view(&self) -> Scene<bool> {
                let page = Page::new(
                    "Archive",
                    ActionItem::new("archive", "Archive", true)
                        .disabled(self.0)
                        .button()
                        .test_id("save"),
                );
                if self.0 {
                    page.overlay(
                        View::snackbar("Archived", ActionItem::new("undo", "Undo", false))
                            .key("notice"),
                    )
                    .into()
                } else {
                    page.into()
                }
            }
        }
        let mut app = TestApp::<Archive>::start()?;
        app.tap(Target::id("save"))?;
        assert!(app.model().0);
        assert!(app.tap(Target::action("archive")).is_err());
        app.tap(Target::action_in("notice", "undo"))?;
        assert!(!app.model().0);
        assert!(app.tap(Target::action("undo")).is_err());
        Ok(())
    }

    #[test]
    fn groups_preserve_sibling_keys_and_map_every_binding_once() {
        // Non-Clone messages must work with both modifiers and with Page::map.
        struct Msg(u8);
        let pin = || {
            ActionItem::new("pin", "Pin", Msg(3))
                .symbol(Icon::Pin)
                .shortcut(Shortcut::primary('p').shift())
                .selected(false)
        };
        let row = View::field("Name", "", Msg(1))
            .key("a")
            .swipe_actions("Leading", SwipeEdge::Leading, [pin()])
            .swipe_actions(
                "Trailing",
                SwipeEdge::Trailing,
                [ActionItem::new("delete", "Remove", Msg(4))
                    .disabled(true)
                    .destructive()],
            )
            .context_menu("More", [ActionItem::new("copy", "Copy", Msg(5))])
            .on_submit(Msg(2));
        let mut seen = vec![];
        let page = Page::new("Inbox", row)
            .toolbar([
                pin().toolbar(Placement::Primary),
                ActionItem::new("more", "Details", Msg(6)).toolbar(Placement::Secondary),
            ])
            .map(|Msg(n)| {
                seen.push(n);
                n
            });
        seen.sort();
        assert_eq!(seen, [1, 2, 3, 3, 4, 5, 6]);
        let frame = to_value(page).unwrap();
        assert_eq!(
            frame["body"],
            json!({
                "kind":"keyed","key":"a","body":{
                    "kind":"actions","label":"More","body":{
                        "kind":"field","label":"Name","value":"","on":1,"submit":2
                    },
                    "items":[
                        {"id":"pin","label":"Pin","symbol":{"icon":"pin"},"on":3,"selected":false,
                          "shortcut":{"key":"p","shift":true},"swipe":"leading"},
                        {"id":"delete","label":"Remove","disabled":true,"destructive":true,
                          "on":4,"swipe":"trailing"},
                        {"id":"copy","label":"Copy","on":5}
                    ]
                }
            })
        );
        assert_eq!(
            frame["toolbar"][0],
            json!({
                "id":"pin","label":"Pin","symbol":{"icon":"pin"},"on":3,"placement":"primary",
                "selected":false,"shortcut":{"key":"p","shift":true}
            })
        );
        assert_eq!(frame["toolbar"][1]["menuOnly"], true);
        let menu = View::menu(
            "Menu",
            [
                pin().swipe(SwipeEdge::Leading).menu_item(),
                MenuAction::new("Legacy", Msg(8)),
            ],
        )
        .map(|Msg(n)| n);
        let frame = to_value(menu).unwrap();
        assert_eq!(
            frame["items"][0],
            json!({
                "id":"pin","label":"Pin","symbol":{"icon":"pin"},"on":3,"selected":false,
                "shortcut":{"key":"p","shift":true}
            })
        );
        assert_eq!(frame["items"][1], json!({"label":"Legacy","on":8}));
    }

    #[derive(Default)]
    struct Inbox(Vec<String>);
    impl Application for Inbox {
        type Record = ();
        type Action = String;

        fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
            if let UiEvent::Action(value) = event {
                self.0.push(value);
            }
            Ok(())
        }

        fn view(&self) -> Scene<String> {
            let active = !self.0.is_empty();
            let rows = ["a", "b", "c"].map(|key| {
                View::button(key, format!("open-{key}"))
                    .key(key)
                    .disabled(key == "b")
                    .context_menu(
                        "Actions",
                        [
                            ActionItem::new(
                                "pin",
                                if active { "Открепить" } else { "Pin" },
                                format!("secret-{key}"),
                            )
                            .shortcut(Shortcut::primary('p').alt())
                            .selected(active)
                            .swipe(SwipeEdge::Leading),
                            ActionItem::new("delete", "Remove", "danger".into())
                                .destructive()
                                .disabled(true),
                        ],
                    )
                    .test_id(format!("item.{key}"))
                    .disabled(key == "c")
            });
            let menu = View::menu(
                "Options",
                [
                    ActionItem::new("sort", "Sort", "menu-sort".into()).menu_item(),
                    MenuAction::new("Legacy", "legacy".into()),
                ],
            )
            .key("options");
            let scene: Scene<_> = Page::new("Inbox", View::list(rows.into_iter().chain([menu])))
                .toolbar([
                    ActionItem::new("sort", "Sort", "sort".into()).toolbar(Placement::Primary)
                ])
                .into();
            if self.0.last().is_some_and(|a| a == "sort") {
                scene.sheet(Sheet::new(
                    "order",
                    "Sort",
                    View::text("Options").context_menu(
                        "Sort by",
                        [ActionItem::new("title", "Title", "title".into())],
                    ),
                    "close".into(),
                    "done".into(),
                ))
            } else {
                scene
            }
        }
    }

    #[test]
    fn tests_use_the_current_action_id_in_the_visible_scope() -> AppResult {
        let mut app = TestApp::<Inbox>::start()?;
        let items = app.controls()?;
        let actions = items.iter().filter_map(|c| c.action).collect::<Vec<_>>();
        assert_eq!(actions.len(), 8);
        assert_eq!(actions[0].placement, Some(Placement::Primary));
        assert_eq!(actions[1].swipe, Some(SwipeEdge::Leading));
        assert_eq!(actions[1].shortcut, Some(Shortcut::primary('p').alt()));
        assert!(actions[2].destructive);
        let pin = Target::action_in("a", "pin");
        assert_eq!(app.control(pin)?.action, Some(actions[1]));
        assert!(app.control(Target::id("item.a"))?.action.is_none());
        assert!(!serde_json::to_string(&items).unwrap().contains("secret"));
        assert!(
            app.tap(Target::action("pin"))
                .unwrap_err()
                .contains("action_in")
        );
        for key in ["b", "c"] {
            let target = Target::action_in(key, "pin");
            assert!(!app.control(target)?.enabled);
            assert!(app.tap(target).unwrap_err().contains("Disabled"));
        }
        assert!(app.tap(Target::action_in("a", "delete")).is_err());
        assert!(
            app.tap(Target::action_in("a", "unknown"))
                .unwrap_err()
                .contains("pin")
        );
        assert!(app.model().0.is_empty());
        assert_eq!(app.control(pin)?.pressed, Some(false));
        app.tap(pin)?;
        assert_eq!(app.control(pin)?.pressed, Some(true));
        app.tap(pin)?;
        app.tap(Target::id("item.a"))?;
        assert!(app.tap(Target::action("sort")).is_err());
        assert!(app.tap(Target::toolbar_action("pin")).is_err());
        app.tap(Target::action_in("options", "sort"))?;
        app.tap(Target::toolbar_action("sort"))?;
        assert!(app.tap(pin).is_err());
        app.tap(Target::action("title"))?;
        assert_eq!(
            app.model().0,
            [
                "secret-a",
                "secret-a",
                "open-a",
                "menu-sort",
                "sort",
                "title"
            ]
        );
        Ok(())
    }
}

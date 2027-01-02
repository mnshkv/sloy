//! An action describes one model event, regardless of how a user invokes it.
use crate::{MenuAction, Placement, RowLabel, Symbol, ToolbarItem, View};
use serde::Serialize;

/// How one command appears in a menu. A command still has one action ID
/// and one event across the menu, swipe tray and keyboard.
///
/// ```
/// use sloy::prelude::*;
/// let order = MenuStyle::new().submenu(RowLabel::new("Sort").symbol(Icon::Sort));
/// let menu = View::menu("More", [
///     MenuAction::new("Title", 1).selected(true).menu_style(order.clone()),
///     MenuAction::new("Date", 2).selected(false).menu_style(order),
/// ]);
/// ```
#[derive(Clone, Debug, Default, Serialize)]
pub struct MenuStyle {
    #[serde(skip_serializing_if = "String::is_empty")]
    pub subtitle: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub path: Vec<RowLabel>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub expanded: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub control: bool,
}
impl MenuStyle {
    pub fn new() -> Self {
        Self::default()
    }
    /// Secondary description below this command's primary label.
    pub fn subtitle(mut self, text: impl Into<String>) -> Self {
        self.subtitle = text.into();
        self
    }
    /// Begin a new group before this command, with a localized heading.
    pub fn section(mut self, title: impl Into<String>) -> Self {
        self.section = Some(title.into());
        self
    }
    /// Begin a new group without a heading.
    pub fn separator(self) -> Self {
        self.section("")
    }
    /// Adjacent commands with matching paths share their parent buttons.
    /// Repeat from the outermost to the innermost submenu. The row's
    /// title, subtitle and decorative symbol describe the parent.
    pub fn submenu(mut self, label: impl Into<RowLabel>) -> Self {
        self.path.push(label.into());
        self
    }
    /// Open the first marked path when presenting the menu. The user can
    /// still navigate back. Expansion never enables a disabled command.
    pub fn initially_expanded(mut self, expanded: bool) -> Self {
        self.expanded = expanded;
        self
    }
    /// Group consecutive commands in a horizontal row of controls.
    pub fn control_group(mut self) -> Self {
        self.control = true;
        self
    }
}

/// The menu aligns with the leading or trailing edge of its preview. It
/// moves beside the preview when both fit in a wide window.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MenuAlignment {
    Leading,
    Trailing,
}

wire_enum! {
    /// The logical edge exposed by the gesture, mirrored in right-to-left layouts.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SwipeEdge {
        Leading,
        Trailing,
    }
}

wire_enum! {
    /// Semantic color for a swipe button. The destructive role always takes
    /// precedence. Changing a tint never changes selection or the event.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SwipeTint {
        Neutral,
        Accent,
        Success,
        Warning,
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
    #[serde(rename = "menuStyle", skip_serializing_if = "Option::is_none")]
    pub menu_style: Option<Box<MenuStyle>>,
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
    #[serde(rename = "swipeTint", skip_serializing_if = "Option::is_none")]
    pub swipe_tint: Option<SwipeTint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<Shortcut>,
}

impl<M> ActionItem<M> {
    pub fn new(id: impl Into<String>, label: impl Into<String>, on: M) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            on,
            menu_style: None,
            symbol: None,
            selected: None,
            disabled: false,
            destructive: false,
            swipe: None,
            swipe_tint: None,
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

    /// Choose an appearance for the revealed button independently of its
    /// selected state. The same action in a context menu keeps its menu style.
    pub fn swipe_tint(mut self, tint: SwipeTint) -> Self {
        self.swipe_tint = Some(tint);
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

    /// Show a quick action with a symbol above its caption. Use `View::flow`
    /// for a group that can wrap. The action identity, shortcut and states
    /// are shared with the button and menu presentations.
    pub fn quick_action(self) -> View<M> {
        View::QuickAction {
            item: self.direct(),
        }
    }

    fn direct(mut self) -> Box<Self> {
        self.swipe = None;
        Box::new(self)
    }

    /// Apply the same presentation in context menus and `menu_item`.
    pub fn menu_style(mut self, style: MenuStyle) -> Self {
        self.menu_style = Some(Box::new(style));
        self
    }

    /// Reuse this command in a standalone View::menu. Keep the binding,
    /// ID, shortcut and state. Swipe edges only apply to decorated rows.
    pub fn menu_item(self) -> MenuAction<M> {
        MenuAction {
            menu_style: self.menu_style,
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
            menu_style: self.menu_style,
            id: self.id,
            label: self.label,
            on: f(self.on),
            symbol: self.symbol,
            selected: self.selected,
            disabled: self.disabled,
            destructive: self.destructive,
            swipe: self.swipe,
            swipe_tint: self.swipe_tint,
            shortcut: self.shortcut,
        }
    }
}

/// Optional slots in a menu anchored to a stable row. The preview is
/// presentation only. Controls inside the accessory use normal UI events.
#[derive(Debug, Serialize)]
pub struct MenuPanel<M> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alignment: Option<MenuAlignment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<View<M>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessory: Option<View<M>>,
}

impl<M> Default for MenuPanel<M> {
    fn default() -> Self {
        Self {
            alignment: None,
            preview: None,
            accessory: None,
        }
    }
}

impl<M> MenuPanel<M> {
    pub fn new() -> Self {
        Self::default()
    }

    /// Use a detached preview and align the commands to a logical edge.
    /// Omit this setting for the original joined, scrolling panel.
    pub fn alignment(mut self, alignment: MenuAlignment) -> Self {
        self.alignment = Some(alignment);
        self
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
    /// A compact strip for editing the application's own selection.
    /// Up to three leading commands remain visible. The disclosure offers
    /// the full menu when space is limited, with the same IDs and shortcuts.
    /// This does not intercept system text selection or clipboard events.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let actions = View::edit_menu("Edit selection", [
    ///     ActionItem::new("move", "Move", 1),
    ///     ActionItem::new("hide", "Hide", 2),
    ///     ActionItem::new("remove", "Delete", 3).destructive(),
    /// ]);
    /// ```
    pub fn edit_menu(
        label: impl Into<String>,
        items: impl IntoIterator<Item = ActionItem<M>>,
    ) -> Self {
        Self::EditMenu {
            label: label.into(),
            items: items.into_iter().map(ActionItem::menu_item).collect(),
        }
    }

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

use crate::wire_out::{Wire, Writer, k, unit_enum_wire};

impl Wire for MenuStyle {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_nonempty_str(k!("subtitle"), &self.subtitle);
        w.field_opt_str(k!("section"), &self.section);
        if !self.path.is_empty() {
            w.field_val(k!("path"), &self.path);
        }
        w.field_true(k!("expanded"), self.expanded);
        w.field_true(k!("control"), self.control);
        w.byte(b'}');
    }
}

unit_enum_wire!(MenuAlignment {
    Leading => "leading",
    Trailing => "trailing",
});

impl Wire for Shortcut {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_char(k!("key"), self.key);
        w.field_true(k!("shift"), self.shift);
        w.field_true(k!("alt"), self.alt);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> Wire for ActionItem<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("label"), &self.label);
        w.field_serde(k!("on"), &self.on);
        w.field_opt_val(k!("menuStyle"), self.menu_style.as_deref());
        w.field_opt_val(k!("symbol"), self.symbol.as_ref());
        w.field_opt_bool(k!("selected"), &self.selected);
        w.field_true(k!("disabled"), self.disabled);
        w.field_true(k!("destructive"), self.destructive);
        w.field_opt_val(k!("swipe"), self.swipe.as_ref());
        w.field_opt_val(k!("swipeTint"), self.swipe_tint.as_ref());
        w.field_opt_val(k!("shortcut"), self.shortcut.as_ref());
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> Wire for MenuPanel<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_opt_val(k!("alignment"), self.alignment.as_ref());
        w.field_opt_val(k!("preview"), self.preview.as_ref());
        w.field_opt_val(k!("accessory"), self.accessory.as_ref());
        w.byte(b'}');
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
        let body = View::column([
            command().button(),
            View::snackbar("Saved", command()),
            command().quick_action(),
        ])
        .map(|p| {
            calls += 1;
            p.0
        });
        assert_eq!(calls, 3);
        let children = &to_value(body).unwrap()["children"];
        assert_eq!(children[0]["kind"], "actionButton");
        assert_eq!(children[1]["kind"], "snackbar");
        assert_eq!(children[1]["message"], "Saved");
        assert_eq!(children[2]["kind"], "quickAction");
        for index in 0..3 {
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
    fn menu_groups_are_presentation_only_and_preserve_action_ids() {
        let style = MenuStyle::new()
            .submenu(RowLabel::new("Sort").symbol(Icon::Sort))
            .submenu("Date")
            .section("Order")
            .subtitle("First");
        let item = ActionItem::new("new", "Newest", 4).menu_style(style);
        let menu = View::menu("Actions", [item.clone().menu_item()]);
        let wire = to_value(menu.map(|n| n * 2)).unwrap();
        let action = &wire["items"][0];
        assert_eq!(action["on"], 8);
        assert_eq!(action["id"], "new");
        assert_eq!(action["menuStyle"]["path"][1]["title"], "Date");
        let edit = View::edit_menu("Selection", [item.clone().swipe(SwipeEdge::Leading)]);
        let compact = to_value(edit.map(|n| n * 2)).unwrap();
        assert_eq!(compact["kind"], "editMenu");
        assert_eq!(compact["items"], wire["items"]);
        let row = View::text("Row").anchored_menu(
            "id",
            "Actions",
            [item],
            MenuPanel::new()
                .alignment(MenuAlignment::Trailing)
                .preview(View::text("Preview")),
        );
        let context = to_value(row.map(|n| n * 2)).unwrap();
        assert_eq!(context["body"]["items"][0], *action);
        assert_eq!(context["body"]["panel"]["alignment"], "trailing");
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

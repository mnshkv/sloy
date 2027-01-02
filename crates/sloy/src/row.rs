//! A reusable label for information, commands, navigation and selection.
//! The row has one native activation target. Supporting text is descriptive.
use crate::{Symbol, View};
use serde::Serialize;

wire_enum! {
    /// Hierarchy of a form section heading, independent of the body rows.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SectionHeaderStyle {
        Nested,
        Prominent,
        ExtraProminent,
    }
}

/// A group of rows with a separate header action and supporting text.
/// Neither the header nor the footer becomes a row in the scrolling window.
/// For a title alone use `View::section`.
///
/// ```
/// use sloy::prelude::*;
/// let group: View<_> = FormSection::new("Albums", [
///     View::navigation_row("Favorites", "favorites"),
/// ]).header_action("Edit", "edit").footer("Stored on this device").into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormSection<M> {
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub header_style: Option<SectionHeaderStyle>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub supertitle: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub subtitle: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub header_action: Option<(String, M)>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub footer: String,
    #[serde(flatten)]
    pub row_height: Option<crate::RowHeight>,
    pub children: Vec<View<M>>,
}

impl<M> FormSection<M> {
    pub fn new(title: impl Into<String>, rows: impl IntoIterator<Item = View<M>>) -> Self {
        Self {
            title: title.into(),
            header_style: None,
            supertitle: String::new(),
            subtitle: String::new(),
            header_action: None,
            footer: String::new(),
            row_height: None,
            children: rows.into_iter().collect(),
        }
    }
    pub fn header_style(mut self, style: SectionHeaderStyle) -> Self {
        self.header_style = Some(style);
        self
    }
    /// Supporting text above the heading, outside its accessible name.
    pub fn supertitle(mut self, text: impl Into<String>) -> Self {
        self.supertitle = text.into();
        self
    }
    /// Supporting text below the heading, before the first row.
    pub fn subtitle(mut self, text: impl Into<String>) -> Self {
        self.subtitle = text.into();
        self
    }
    /// Place a distinct button beside the heading, outside its accessible name.
    pub fn header_action(mut self, label: impl Into<String>, on: M) -> Self {
        self.header_action = Some((label.into(), on));
        self
    }
    pub fn footer(mut self, text: impl Into<String>) -> Self {
        self.footer = text.into();
        self
    }
    /// Mount only the visible rows and a small overscan, as in `View::windowed_list`.
    pub fn row_height(mut self, height: impl Into<crate::RowHeight>) -> Self {
        self.row_height = Some(height.into());
        self
    }
}

impl<M> From<FormSection<M>> for View<M> {
    fn from(section: FormSection<M>) -> Self {
        Self::FormSection(Box::new(section))
    }
}

/// A destination with an optional **separate** disclosure target. The main
/// button sends `Action`. The disclosure sends `Toggle` and never selects
/// the row. Keep expanded branches and the current path in the model.
///
/// ```
/// use sloy::prelude::*;
/// let row: View<_> = SidebarRow::new(RowLabel::new("Photos").value(12), "photos")
///     .selected(true).indent_level(1)
///     .disclosure("Photo albums", false, "expand").into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarRow<M> {
    #[serde(flatten)]
    pub label: RowLabel,
    pub on: M,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub selected: bool,
    pub indent_level: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disclosure: Option<(String, bool, M)>,
}

impl<M> SidebarRow<M> {
    pub fn new(label: impl Into<RowLabel>, on: M) -> Self {
        Self {
            label: label.into(),
            on,
            selected: false,
            indent_level: 0,
            disclosure: None,
        }
    }

    /// Expose the current destination to assistive technology.
    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = selected;
        self
    }

    /// Sidebar Row has three levels. Deeper trees keep the last inset.
    pub fn indent_level(mut self, level: u8) -> Self {
        self.indent_level = level.min(2);
        self
    }

    /// Provide an accessible name distinct from the destination title.
    pub fn disclosure(mut self, label: impl Into<String>, expanded: bool, on: M) -> Self {
        self.disclosure = Some((label.into(), expanded, on));
        self
    }
}

impl<M> From<SidebarRow<M>> for View<M> {
    fn from(row: SidebarRow<M>) -> Self {
        Self::SidebarRow(Box::new(row))
    }
}

/// Visual content for one native control. The three slots are decorative:
/// use the accessible label to describe the item once, including relevant
/// state such as unread counts. Put independent actions outside the slots.
#[derive(Debug, Serialize)]
pub struct ControlLabel<M> {
    pub label: String,
    pub body: View<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leading: Option<Box<View<M>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trailing: Option<Box<View<M>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selected: Option<bool>,
}

impl<M> ControlLabel<M> {
    pub fn new(label: impl Into<String>, body: View<M>) -> Self {
        Self {
            label: label.into(),
            body,
            leading: None,
            trailing: None,
            selected: None,
        }
    }
    pub fn leading(mut self, view: View<M>) -> Self {
        self.leading = Some(Box::new(view));
        self
    }
    pub fn trailing(mut self, view: View<M>) -> Self {
        self.trailing = Some(Box::new(view));
        self
    }
    /// The current destination for a row, or a pressed state for a button.
    pub fn selected(mut self, value: bool) -> Self {
        self.selected = Some(value);
        self
    }
}

/// A row title with optional leading and trailing symbols, a second line and a value.
/// Use plain text in a row constructor when only the title is needed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RowLabel {
    pub title: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub subtitle: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<Symbol>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessory: Option<Symbol>,
}

impl RowLabel {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            subtitle: String::new(),
            value: String::new(),
            symbol: None,
            accessory: None,
        }
    }
    pub fn subtitle(mut self, text: impl Into<String>) -> Self {
        self.subtitle = text.into();
        self
    }
    pub fn value(mut self, value: impl ToString) -> Self {
        self.value = value.to_string();
        self
    }
    pub fn symbol(mut self, symbol: impl Into<Symbol>) -> Self {
        self.symbol = Some(symbol.into());
        self
    }
    /// Add a decorative symbol after the value, before a switch or disclosure.
    /// Use the value or subtitle for information that needs to be announced.
    pub fn accessory(mut self, symbol: impl Into<Symbol>) -> Self {
        self.accessory = Some(symbol.into());
        self
    }
}

impl From<String> for RowLabel {
    fn from(title: String) -> Self {
        Self::new(title)
    }
}
impl From<&str> for RowLabel {
    fn from(title: &str) -> Self {
        Self::new(title)
    }
}
impl From<&String> for RowLabel {
    fn from(title: &String) -> Self {
        Self::new(title)
    }
}

impl<M> View<M> {
    /// A single button with custom leading, body and trailing views.
    pub fn content_button(content: ControlLabel<M>, on: M) -> Self {
        Self::ContentButton {
            content: Box::new(content),
            row: false,
            on,
        }
    }
    /// A full-width row with one action, optional current destination and
    /// arbitrary visual slots. The host owns focus and keyboard activation.
    pub fn content_row(content: ControlLabel<M>, on: M) -> Self {
        Self::ContentButton {
            content: Box::new(content),
            row: true,
            on,
        }
    }
    /// Noninteractive information. The value can wrap below the title.
    pub fn info_row(label: impl Into<RowLabel>) -> Self {
        Self::InfoRow(Box::new(label.into()))
    }
    /// One button spanning the entire row. Sends UiEvent::Action.
    pub fn action_row(label: impl Into<RowLabel>, on: M) -> Self {
        Self::ActionRow {
            label: Box::new(label.into()),
            navigation: false,
            on,
        }
    }
    /// A button with a direction-aware chevron. The model owns navigation.
    pub fn navigation_row(label: impl Into<RowLabel>, on: M) -> Self {
        Self::ActionRow {
            label: Box::new(label.into()),
            navigation: true,
            on,
        }
    }
    /// One labeled switch. The title and supporting text share its hit target.
    pub fn switch_row(label: impl Into<RowLabel>, checked: bool, on: M) -> Self {
        Self::SwitchRow {
            label: Box::new(label.into()),
            checked,
            on,
        }
    }
    /// One native checkbox for the whole row. Accepts a bool or a CheckState.
    /// Sends UiEvent::Toggle(on, true) when a mixed parent is activated.
    pub fn check_row(
        label: impl Into<RowLabel>,
        state: impl Into<crate::CheckState>,
        on: M,
    ) -> Self {
        Self::CheckRow {
            label: Box::new(label.into()),
            state: state.into(),
            on,
        }
    }
}

use crate::wire_out::{Wire, Writer, k};

impl<M: serde::Serialize> Wire for FormSection<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> FormSection<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("title"), &self.title);
        w.field_opt_val(k!("headerStyle"), self.header_style.as_ref());
        w.field_nonempty_str(k!("supertitle"), &self.supertitle);
        w.field_nonempty_str(k!("subtitle"), &self.subtitle);
        w.field_opt_str_action(k!("headerAction"), &self.header_action);
        w.field_nonempty_str(k!("footer"), &self.footer);
        if let Some(row_height) = &self.row_height {
            row_height.write_fields(w);
        }
        w.field_val(k!("children"), &self.children);
    }
}

impl<M: serde::Serialize> Wire for SidebarRow<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> SidebarRow<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        self.label.write_fields(w);
        w.field_serde(k!("on"), &self.on);
        w.field_true(k!("selected"), self.selected);
        w.field_u64(k!("indentLevel"), u64::from(self.indent_level));
        w.field_opt_str_bool_action(k!("disclosure"), &self.disclosure);
    }
}

impl<M: serde::Serialize> Wire for ControlLabel<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> ControlLabel<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        w.field_val(k!("body"), &self.body);
        w.field_opt_val(k!("leading"), self.leading.as_deref());
        w.field_opt_val(k!("trailing"), self.trailing.as_deref());
        w.field_opt_bool(k!("selected"), &self.selected);
    }
}

impl Wire for RowLabel {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl RowLabel {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("title"), &self.title);
        w.field_nonempty_str(k!("subtitle"), &self.subtitle);
        w.field_nonempty_str(k!("value"), &self.value);
        w.field_opt_val(k!("symbol"), self.symbol.as_ref());
        w.field_opt_val(k!("accessory"), self.accessory.as_ref());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Icon;
    use serde_json::{json, to_value};

    #[test]
    fn sidebar_maps_selection_and_expansion_independently() {
        let child: View<_> = SidebarRow::new(RowLabel::new("Albums").value(12), 2)
            .indent_level(200)
            .selected(true)
            .disclosure("Contents", false, 3)
            .into();
        let section = View::sidebar_section("Library", 6, true, 1, [child]);
        let wire = to_value(section.map(|n| n + 10)).unwrap();
        assert_eq!(
            wire,
            json!({
                "kind":"disclosure","label":"Library","sidebarDetail":"6","on":11,"expanded":true,
                "children":[{"kind":"sidebarRow","title":"Albums","value":"12","on":12,
                    "selected":true,"indentLevel":2,"disclosure":["Contents",false,13]}]
            })
        );
        assert!(
            to_value(View::disclosure("Library", false, 1, []))
                .unwrap()
                .get("sidebarDetail")
                .is_none()
        );
    }

    #[test]
    fn form_section_maps_its_header_and_rows_without_changing_window_indexes() {
        let plain: View<()> = FormSection::new("A", []).into();
        assert_eq!(
            to_value(plain).unwrap(),
            to_value(View::<()>::section("A", [])).unwrap()
        );
        let group: View<i32> = FormSection::new("Albums", [View::button("Open", 2).key("id")])
            .header_style(SectionHeaderStyle::ExtraProminent)
            .supertitle("Photos")
            .subtitle("Recently updated")
            .header_action("Edit", 1)
            .footer("On this device")
            .row_height(crate::RowHeight::estimated(52))
            .into();
        let wire = to_value(group.map(|id| id + 10)).unwrap();
        assert_eq!(wire["kind"], "section");
        assert_eq!(wire["headerStyle"], "extraProminent");
        assert_eq!(wire["supertitle"], "Photos");
        assert_eq!(wire["subtitle"], "Recently updated");
        assert_eq!(wire["headerAction"], json!(["Edit", 11]));
        assert_eq!(wire["footer"], "On this device");
        assert_eq!(wire["rowHeight"], 52);
        assert_eq!(wire["measureRows"], true);
        assert_eq!(wire["children"][0]["body"]["on"], 12);
    }

    #[test]
    fn composed_labels_have_one_action_and_directional_slots() {
        let label = ControlLabel::new("Team, muted", View::text("Team"))
            .leading(View::avatar("Team", 34))
            .trailing(View::flow([
                View::icon(Symbol::asset("mute")),
                View::badge("99+").push_to_end(),
            ]))
            .selected(true);
        let row = to_value(View::content_row(label, 1).map(|n| n + 7)).unwrap();
        assert_eq!(row["kind"], "contentButton");
        assert_eq!(row["label"], "Team, muted");
        assert_eq!(row["leading"]["kind"], "avatar");
        assert_eq!(
            row["trailing"]["body"]["children"][0]["symbol"],
            json!({"asset":"mute"})
        );
        assert_eq!(
            row["trailing"]["body"]["children"][1]["style"]["layout"]["pushToEnd"],
            true
        );
        assert_eq!(row["selected"], true);
        assert_eq!(row["on"], 8);
        let button = View::content_button(ControlLabel::new("Add", View::icon(Icon::Plus)), 42);
        assert_eq!(
            to_value(button).unwrap(),
            json!({
                "kind":"contentButton","label":"Add","body":{"kind":"icon","symbol":{"icon":"plus"}},"on":42
            })
        );
    }

    #[test]
    fn row_metadata_survives_action_mapping_and_empty_slots_are_omitted() {
        let appearance = RowLabel::new("Theme")
            .symbol(Icon::Palette)
            .value("Auto")
            .accessory(Icon::Star);
        let rows = View::list([
            View::info_row(RowLabel::new("Files").value(5)),
            View::action_row("Refresh", 0),
            View::navigation_row(appearance, 1),
            View::switch_row(RowLabel::new("Send").subtitle("Over Wi-Fi"), false, 2),
            View::check_row(
                RowLabel::new("All").value("2/3"),
                crate::CheckState::Mixed,
                3,
            ),
            View::check_row("One", true, 4),
        ])
        .map(|id| id + 40);
        assert_eq!(
            to_value(rows).unwrap()["children"],
            json!([
                {"kind":"infoRow","title":"Files","value":"5"},
                {"kind":"actionRow","title":"Refresh","on":40},
                {"kind":"actionRow","title":"Theme","symbol":{"icon":"palette"},"value":"Auto","accessory":{"icon":"star"},"navigation":true,"on":41},
                {"kind":"switchRow","title":"Send","subtitle":"Over Wi-Fi","checked":false,"on":42},
                {"kind":"checkRow","title":"All","value":"2/3","state":"mixed","on":43},
                {"kind":"checkRow","title":"One","state":"checked","on":44}
            ])
        );
    }
}

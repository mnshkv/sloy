//! Appearance is data. A style identifies an existing element, never a new
//! container, an HTML class list, or a string of arbitrary CSS declarations.
use crate::{Scene, View};
use serde::Serialize;

wire_enum! {
    /// Optional color overrides. Each role has a light and a dark value.
    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    pub enum ColorRole {
        Accent,
        OnAccent,
        Background,
        Panel,
        Text,
        Muted,
        Divider,
        Danger,
        OnDanger,
        Outline,
        SecondaryContainer,
        OnSecondaryContainer,
    }
}

fn serialize_colors<S: serde::Serializer>(
    colors: &[(ColorRole, [u32; 2])],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(colors.iter().copied())
}

/// A named palette from the app's stylesheet, with optional local metrics.
/// Values are CSS pixels. Use the same theme on a scene or just one subtree.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    #[serde(skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    kit_colors: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    radius: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spacing: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    control_height: Option<u8>,
    // There are only twelve color roles. A sorted vector preserves deterministic
    // JSON and equality, and keeps tree machinery out of the Wasm serializer.
    #[serde(
        skip_serializing_if = "Vec::is_empty",
        serialize_with = "serialize_colors"
    )]
    colors: Vec<(ColorRole, [u32; 2])>,
}
impl Theme {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            ..Self::default()
        }
    }
    pub fn hig() -> Self {
        Self::new("hig")
    }
    /// Use the original foreground and fill pairs of the Apple kit.
    /// Some small labels have less contrast than the HIG preset's default.
    /// Increased contrast, forced colors and custom color pairs take priority.
    pub fn kit_colors(mut self) -> Self {
        self.kit_colors = self.name == "hig";
        self
    }
    pub fn material3() -> Self {
        Self::new("material3")
    }
    /// Set two 24-bit 0xRRGGBB colors. The host automatically chooses
    /// contrasting button text unless OnAccent is provided separately.
    pub fn accent(self, light: u32, dark: u32) -> Self {
        self.color(ColorRole::Accent, light, dark)
    }
    /// Assign a light/dark pair, for example `colors::hig::ORANGE`.
    pub fn color_pair(self, role: ColorRole, [light, dark]: [u32; 2]) -> Self {
        self.color(role, light, dark)
    }
    /// Only the low 24 bits of each color are used.
    pub fn color(mut self, role: ColorRole, light: u32, dark: u32) -> Self {
        let pair = [light & 0xffffff, dark & 0xffffff];
        match self.colors.binary_search_by_key(&role, |&(key, _)| key) {
            Ok(i) => self.colors[i].1 = pair,
            Err(i) => self.colors.insert(i, (role, pair)),
        }
        self
    }
    pub fn radius(mut self, px: u8) -> Self {
        self.radius = Some(px.min(48));
        self
    }
    pub fn spacing(mut self, px: u8) -> Self {
        self.spacing = Some(px.min(64));
        self
    }
    pub fn control_height(mut self, px: u8) -> Self {
        self.control_height = Some(px.clamp(44, 88));
        self
    }
}
impl From<&str> for Theme {
    fn from(name: &str) -> Self {
        Self::new(name)
    }
}
impl From<String> for Theme {
    fn from(name: String) -> Self {
        Self::new(name)
    }
}

wire_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ListStyle {
        Grouped,
        Plain,
        /// A detached table with room for its section headings.
        InsetGrouped,
        /// Contiguous rows and separators reaching the safe area of a page.
        FullWidth,
    }
}

wire_enum! {
    /// Material 3 card backgrounds. Other themes keep their native surface.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum CardStyle {
        Outlined,
        Elevated,
        Filled,
    }
}

wire_enum! {
    /// Visual size of a control within the active theme. A smaller face
    /// keeps the theme's minimum touch target.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ControlSize {
        Small,
        Medium,
        Large,
        /// Material 3 extra-small button or slider, Small where unsupported.
        ExtraSmall,
        /// Material 3 extra-large button or slider, Large where unsupported.
        ExtraLarge,
    }
}

#[cfg(feature = "extended-ui")]
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EmptyStateStyle {
    LargeSymbol,
    SymbolInCircle,
    TitleAndSubtitle,
}

wire_enum! {
    /// The intent of a button is independent from its fill and border.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ButtonRole {
        Normal,
        Destructive,
    }
}

wire_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum ButtonStyle {
        Prominent,
        Tinted,
        Bordered,
        Plain,
        Destructive,
        /// Raised surface in Material 3. Other themes use their default button.
        Elevated,
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub test_id: Option<String>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popover_anchor: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_focus: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<Theme>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub button_style: Option<ButtonStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub button_role: Option<ButtonRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub control_size: Option<ControlSize>,
    #[cfg(feature = "extended-ui")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub empty_state_style: Option<EmptyStateStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub labels_hidden: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value_label_hidden: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub list_style: Option<ListStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub card_style: Option<CardStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<Box<crate::Layout>>,
}

/// Reuse a transformation in any view tree. A modifier receives the original
/// view by value. Only the transformations in its body reach the renderer.
///
/// ```
/// use sloy::prelude::*;
/// struct Subtitle;
/// impl<M> ViewModifier<M> for Subtitle {
///     fn body(self, content: View<M>) -> View<M> {
///         content.text_style(TextStyle::Caption).foreground(ColorRole::Muted)
///     }
/// }
/// let view = View::<()>::text("Updated").modifier(Subtitle).line_limit(2);
/// ```
pub trait ViewModifier<M> {
    fn body(self, content: View<M>) -> View<M>;
}

impl<M, F: FnOnce(View<M>) -> View<M>> ViewModifier<M> for F {
    fn body(self, content: View<M>) -> View<M> {
        self(content)
    }
}

impl<M> View<M> {
    /// Apply a reusable ViewModifier or a function from View to View.
    pub fn modifier(self, modifier: impl ViewModifier<M>) -> Self {
        modifier.body(self)
    }

    /// Apply a change only when the condition holds, with no wrapper node.
    pub fn when(self, condition: bool, transform: impl FnOnce(Self) -> Self) -> Self {
        if condition { transform(self) } else { self }
    }

    /// Apply a change only for Some(value). The value can be borrowed.
    pub fn when_some<T>(self, value: Option<T>, transform: impl FnOnce(Self, T) -> Self) -> Self {
        match value {
            Some(value) => transform(self, value),
            None => self,
        }
    }

    pub(crate) fn styled(mut self, edit: impl FnOnce(&mut ViewStyle)) -> Self {
        // Keep the outer key and its allocation. Literal views can contain
        // adjacent keys even though .key() already normalizes them.
        let target = match &mut self {
            Self::Keyed { body, .. } => {
                while let Self::Keyed { body: inner, .. } = body.as_mut() {
                    **body = std::mem::replace(inner, Self::Spacer);
                }
                body.as_mut()
            }
            view => view,
        };
        if let Self::Styled { style, .. } = target {
            edit(style);
        } else {
            let mut style = Box::<ViewStyle>::default();
            edit(&mut style);
            let body = Box::new(std::mem::replace(target, Self::Spacer));
            *target = Self::Styled { style, body };
        }
        self
    }

    /// Set a stable hook selected by [data-sl-style="name"] in app CSS.
    pub fn style(self, name: impl Into<String>) -> Self {
        self.styled(|style| style.name = Some(name.into()))
    }

    /// Stable identifier for TestApp and the browser's data-testid attribute.
    /// Use a unique, non-sensitive value. This does not change the view key,
    /// the visible title or the accessible name. Blank IDs clear the hook.
    pub fn test_id(self, id: impl Into<String>) -> Self {
        let id = id.into();
        self.styled(|style| style.test_id = (!id.trim().is_empty()).then_some(id))
    }

    /// Focus a mounted control once per request. Change the token to repeat
    /// the request, for example after a failed submission. Removing the
    /// modifier or passing an empty token never blurs the user's selection.
    pub fn request_focus(self, token: impl ToString) -> Self {
        let token = token.to_string();
        self.styled(|style| style.request_focus = (!token.trim().is_empty()).then_some(token))
    }

    /// Apply design tokens to this element and its descendants.
    pub fn theme(self, theme: impl Into<Theme>) -> Self {
        self.styled(|style| style.theme = Some(theme.into()))
    }

    /// Change a button's presentation without changing its action or key.
    pub fn button_style(self, value: ButtonStyle) -> Self {
        self.styled(|style| style.button_style = Some(value))
    }
    /// Style an operation consistently across plain, bordered, prominent and
    /// glass buttons. The role never confirms or executes the operation.
    pub fn button_role(self, role: ButtonRole) -> Self {
        self.styled(|style| style.button_role = Some(role))
    }

    /// Select a preset for a button, segmented control, activity indicator,
    /// color picker or slider. Each theme uses its available variants.
    /// The control keeps its action, focus, key and minimum hit area.
    pub fn control_size(self, size: ControlSize) -> Self {
        self.styled(|style| style.control_size = Some(size))
    }

    /// Select a full-page empty state. Omit this for a compact message in
    /// a stack. The illustration and primary action share the local accent.
    #[cfg(feature = "extended-ui")]
    pub fn empty_state_style(self, value: EmptyStateStyle) -> Self {
        self.styled(|style| style.empty_state_style = Some(value))
    }

    /// Show controls without captions, retaining their accessible names.
    /// Applies to a control or a group. A child can restore its label with
    /// `labels_hidden(false)`. Error messages and hints stay visible.
    pub fn labels_hidden(self, hidden: bool) -> Self {
        self.styled(|style| style.labels_hidden = Some(hidden))
    }

    /// Hide only the displayed number on steppers, sliders and progress views.
    /// Use when the label or another view already describes the current value.
    /// The control still exposes its value to assistive technology.
    pub fn value_label_hidden(self, hidden: bool) -> Self {
        self.styled(|style| style.value_label_hidden = Some(hidden))
    }

    /// Plain lists let rows draw their own surfaces, separators and insets.
    /// Grouped restores the active theme's normal list appearance.
    pub fn list_style(self, value: ListStyle) -> Self {
        self.styled(|style| style.list_style = Some(value))
    }

    /// Choose the background and elevation of a [card](View::card).
    /// Material 3 defaults to outlined. Explicit surfaces and shadows win.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let card = View::card([View::row([View::text("Trip"), View::button("Open", 1)])])
    ///     .card_style(CardStyle::Elevated);
    /// ```
    pub fn card_style(self, value: CardStyle) -> Self {
        self.styled(|style| style.card_style = Some(value))
    }

    /// Disable controls in this view and its descendants without hiding them.
    /// An enabled child cannot override a disabled ancestor. Local restrictions
    /// such as a disabled option or the limit of a stepper still apply.
    pub fn disabled(self, disabled: bool) -> Self {
        self.styled(|style| style.disabled = Some(disabled))
    }
}

impl<M> Scene<M> {
    /// Apply an appearance to the entire mounted scene, including sheets.
    /// Reapplying this modifier replaces the previous theme.
    pub fn theme(self, theme: impl Into<Theme>) -> Self {
        let base = match self {
            Self::Themed { base, .. } => base,
            other => Box::new(other),
        };
        Self::Themed {
            theme: theme.into(),
            base,
        }
    }
}

use crate::wire_out::{Wire, Writer, k};

impl Wire for Theme {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_nonempty_str(k!("name"), &self.name);
        w.field_true(k!("kitColors"), self.kit_colors);
        w.field_opt_u64(k!("radius"), self.radius.map(u64::from));
        w.field_opt_u64(k!("spacing"), self.spacing.map(u64::from));
        w.field_opt_u64(k!("controlHeight"), self.control_height.map(u64::from));
        if !self.colors.is_empty() {
            w.key(k!("colors"));
            w.byte(b'{');
            for (role, pair) in &self.colors {
                w.sep();
                w.str_val(role.wire_label());
                w.byte(b':');
                pair.write_wire(w);
            }
            w.byte(b'}');
        }
        w.byte(b'}');
    }
}

#[cfg(feature = "extended-ui")]
crate::wire_out::unit_enum_wire!(EmptyStateStyle {
    LargeSymbol => "largeSymbol",
    SymbolInCircle => "symbolInCircle",
    TitleAndSubtitle => "titleAndSubtitle",
});

impl Wire for ViewStyle {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_opt_str(k!("name"), &self.name);
        w.field_opt_str(k!("testId"), &self.test_id);
        #[cfg(feature = "extended-ui")]
        w.field_opt_str(k!("popoverAnchor"), &self.popover_anchor);
        w.field_opt_str(k!("requestFocus"), &self.request_focus);
        w.field_opt_val(k!("theme"), self.theme.as_ref());
        w.field_opt_val(k!("buttonStyle"), self.button_style.as_ref());
        w.field_opt_val(k!("buttonRole"), self.button_role.as_ref());
        w.field_opt_val(k!("controlSize"), self.control_size.as_ref());
        #[cfg(feature = "extended-ui")]
        w.field_opt_val(k!("emptyStateStyle"), self.empty_state_style.as_ref());
        w.field_opt_bool(k!("labelsHidden"), &self.labels_hidden);
        w.field_opt_bool(k!("valueLabelHidden"), &self.value_label_hidden);
        w.field_opt_val(k!("listStyle"), self.list_style.as_ref());
        w.field_opt_val(k!("cardStyle"), self.card_style.as_ref());
        w.field_opt_bool(k!("disabled"), &self.disabled);
        w.field_opt_val(k!("layout"), self.layout.as_deref());
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(feature = "extended-ui")]
    use crate::{Page, Sheet};
    use serde_json::{json, to_value};

    #[test]
    fn card_styles_are_optional_and_keep_the_horizontal_slot_and_actions() {
        use crate::prelude::{CardStyle, Shadow};

        let card = || View::card([View::row([View::button("Open", 1)])]);
        assert_eq!(to_value(card()).unwrap()["kind"], "card");
        assert_eq!(
            to_value(card().gap(8)).unwrap()["style"],
            json!({"layout":{"gap":8}})
        );
        for (style, name) in [
            (CardStyle::Outlined, "outlined"),
            (CardStyle::Elevated, "elevated"),
            (CardStyle::Filled, "filled"),
        ] {
            let wire = to_value(
                card()
                    .card_style(CardStyle::Filled)
                    .shadow(Shadow::None)
                    .card_style(style)
                    .map(|n| n + 1),
            )
            .unwrap();
            assert_eq!(
                wire["style"],
                json!({"cardStyle":name,"layout":{"shadow":"none"}})
            );
            assert_eq!(wire["body"]["kind"], "card");
            let row = &wire["body"]["children"][0];
            assert_eq!(row["kind"], "row");
            assert_eq!(row["children"][0]["on"], 2);
        }
    }

    #[test]
    fn extra_control_sizes_and_elevation_are_stable_in_both_profiles() {
        for (size, name) in [
            (ControlSize::ExtraSmall, "extraSmall"),
            (ControlSize::ExtraLarge, "extraLarge"),
        ] {
            let view = View::button("Go", 1)
                .button_style(ButtonStyle::Elevated)
                .control_size(size)
                .map(|action| action + 1);
            let wire = to_value(view).unwrap();
            assert_eq!(wire["style"]["controlSize"], name);
            assert_eq!(wire["style"]["buttonStyle"], "elevated");
            assert_eq!(wire["body"]["on"], 2);
        }
    }

    #[test]
    fn hiding_the_value_keeps_the_control_name_and_event() {
        let wire = to_value(
            View::stepper("2 guests", 2, 1..=8, 1)
                .value_label_hidden(true)
                .map(|n| n + 1),
        )
        .unwrap();
        assert_eq!(wire["style"], json!({"valueLabelHidden":true}));
        assert_eq!(wire["body"]["label"], "2 guests");
        assert_eq!(wire["body"]["value"], 2);
        assert_eq!(wire["body"]["on"], 2);
    }

    #[test]
    fn compact_controls_keep_their_labels_and_reachable_values() {
        let control = View::slider("Level", 25, 0..=100, 1)
            .labels_hidden(true)
            .step(25)
            .slider_symbols("−", crate::Icon::Plus)
            .slider_ticks(true)
            .map(|n| n + 2);
        let wire = to_value(control).unwrap();
        assert_eq!(wire["style"], json!({"labelsHidden":true}));
        assert_eq!(
            wire["body"],
            json!({
                "kind":"slider", "label":"Level", "min":0, "max":100, "step":25, "value":25,
                "symbols":["−", {"icon":"plus"}], "ticks":true, "on":3
            })
        );
        let plain = View::slider("Zoom", 1, 0..=2, 1).slider_ticks(false);
        assert_eq!(
            to_value(plain).unwrap(),
            json!({
                "kind":"slider", "label":"Zoom", "min":0, "max":2, "value":1, "on":1
            })
        );
    }

    #[test]
    fn button_intent_and_kit_palette_are_independent_of_presentation() {
        let button = View::button("Remove", 1)
            .button_role(ButtonRole::Destructive)
            .button_style(ButtonStyle::Plain)
            .theme(Theme::hig().kit_colors())
            .map(|n| n + 1);
        let wire = to_value(button).unwrap();
        assert_eq!(wire["style"]["buttonRole"], "destructive");
        assert_eq!(wire["style"]["buttonStyle"], "plain");
        assert_eq!(
            wire["style"]["theme"],
            json!({"name":"hig","kitColors":true})
        );
        assert_eq!(wire["body"]["on"], 2);
        assert_eq!(
            to_value(Theme::material3().kit_colors()).unwrap(),
            json!({"name":"material3"})
        );
    }

    #[test]
    fn modifiers_preserve_keys_actions_and_do_not_nest() {
        let button = View::button("OK", 1)
            .control_size(ControlSize::Large)
            .style("old")
            .key("confirm")
            .theme(Theme::material3().control_height(35).spacing(100))
            .button_style(ButtonStyle::Prominent)
            .control_size(ControlSize::Small)
            .style("save")
            .map(|a| a + 1);
        assert_eq!(
            to_value(button).unwrap(),
            json!({
                "kind":"keyed","key":"confirm","body":{
                    "kind":"styled",
                    "style":{"theme":{"name":"material3","controlHeight":44,"spacing":64},"buttonStyle":"prominent","controlSize":"small","name":"save"},
                    "body":{"kind":"button","on":2,"text":"OK"}
                }
            })
        );
    }

    #[test]
    fn colors_are_optional_24_bit_role_pairs() {
        assert_eq!(to_value(Theme::hig()).unwrap(), json!({"name":"hig"}));
        let theme =
            Theme::material3()
                .accent(0x102030, 0x345678)
                .color(ColorRole::OnAccent, 0xffffffff, 0);
        assert_eq!(
            to_value(theme).unwrap(),
            json!({"name":"material3","colors":{"accent":[0x102030,0x345678],"onAccent":[0xffffff,0]}})
        );
    }

    #[test]
    fn color_order_and_replacement_keep_the_same_wire_map() {
        let theme = Theme::default()
            .color(ColorRole::Text, 1, 2)
            .accent(3, 4)
            .color(ColorRole::Text, 5, 6);
        assert_eq!(
            theme,
            Theme::default().accent(3, 4).color(ColorRole::Text, 5, 6)
        );
        assert_eq!(
            serde_json::to_string(&theme).unwrap(),
            r#"{"colors":{"accent":[3,4],"text":[5,6]}}"#,
        );
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn theme_and_sheet_commute_and_replace_in_place() {
        let page = || Scene::from(Page::new("Test", View::text("Body")));
        let sheet = |name: &str| Sheet::new(name, "Sheet", View::text("Body"), 0, 1);
        let first = page()
            .theme("material3")
            .sheet(sheet("first"))
            .theme("hig")
            .sheet(sheet("last"));
        let second = page().sheet(sheet("last")).theme("hig");
        assert_eq!(to_value(first).unwrap(), to_value(second).unwrap());
    }

    #[test]
    fn compound_modifiers_normalize_only_adjacent_keys() {
        let nested = View::Keyed {
            key: "outer".into(),
            body: Box::new(View::button("One", 1u8).key("inner")),
        };
        let styled = serde_json::to_value(nested.style("warn").padding(8).fill_width()).unwrap();
        assert_eq!(styled["key"], "outer");
        let padded = &styled["body"]["body"];
        assert_eq!(padded["kind"], "padding");
        let child = &padded["body"];
        assert_eq!(child["style"]["name"], "warn");
        assert_eq!(child["body"]["on"], 1);
        assert!(child["body"].get("key").is_none());
    }
}

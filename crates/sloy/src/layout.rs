//! Layout is local to the parent. Rows and columns distribute their available
//! space. Grids use the width of their container, including in a split pane.
//! Padding and frames are real boundaries, so modifier order is observable.
use crate::{ColorRole, View};
use serde::Serialize;

wire_enum! {
    /// Direction of a scroll region or a separator.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Axis {
        Horizontal,
        Vertical,
    }
}

wire_enum! {
    /// Cross-axis alignment of children in a row or column.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Align {
        Start,
        Center,
        End,
        Stretch,
        Baseline,
    }
}

wire_enum! {
    /// Distribution of free space along the main axis.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Justify {
        Start,
        Center,
        End,
        SpaceBetween,
        SpaceAround,
        SpaceEvenly,
    }
}

wire_enum! {
    /// Placement within a shared rectangle. Start and end follow text direction.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Anchor {
        TopStart,
        Top,
        TopEnd,
        Start,
        Center,
        End,
        BottomStart,
        Bottom,
        BottomEnd,
    }
}

wire_enum! {
    /// Colors are semantic roles, resolved by the nearest theme.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Surface {
        Panel,
        Soft,
        Tint,
        Accent,
    }
}

wire_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum TextStyle {
        Title,
        Headline,
        Body,
        Label,
        Caption,
    }
}

wire_enum! {
    /// Inline alignment. Start and end mirror automatically in RTL.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum TextAlign {
        Start,
        Center,
        End,
        Justify,
    }
}

wire_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum FontWeight {
        Light,
        Regular,
        Medium,
        Semibold,
        Bold,
        Heavy,
    }
}

wire_enum! {
    /// The host draws the shadow in the current color scheme.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Shadow {
        None,
        Small,
        Medium,
        Large,
    }
}

/// An outline drawn inside the layout box. Width is in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Border {
    pub width: u16,
    pub color: ColorRole,
}

/// A normalized alpha channel. Invalid numbers fall back to fully opaque.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(transparent)]
pub struct Opacity(f32);

impl Opacity {
    pub fn new(value: f32) -> Self {
        Self(if value.is_finite() {
            value.clamp(0.0, 1.0)
        } else {
            1.0
        })
    }
}

// Only finite values can be constructed.
impl Eq for Opacity {}

/// Logical edge insets in CSS pixels, clockwise from the block start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Insets([u16; 4]);
impl Insets {
    pub const fn new(top: u16, end: u16, bottom: u16, start: u16) -> Self {
        Self([top, end, bottom, start])
    }
    pub const fn symmetric(horizontal: u16, vertical: u16) -> Self {
        Self::new(vertical, horizontal, vertical, horizontal)
    }
}
impl From<u16> for Insets {
    fn from(all: u16) -> Self {
        Self([all; 4])
    }
}

/// A requested extent. Widths are constrained by the containing block.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Length {
    Fill,
    #[serde(untagged)]
    Px(u16),
}

/// Inline modifiers that share a single element. Missing values defer to CSS.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gap: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub list_row_insets: Option<[u16; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align: Option<Align>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align_self: Option<Align>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub push_to_end: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub justify: Option<Justify>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weight: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<Length>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<Length>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_height: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_height: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aspect_ratio: Option<[u16; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub corner_radius: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub surface: Option<Surface>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_style: Option<TextStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_align: Option<TextAlign>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_weight: Option<FontWeight>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monospaced_digits: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strikethrough: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_limit: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub foreground: Option<ColorRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<ColorRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border: Option<Border>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadow: Option<Shadow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opacity: Option<Opacity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clipped: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub isolation: Option<bool>,
}

impl<M> View<M> {
    /// Arrange the same children in one row at or above the local width in
    /// CSS pixels, or one per line below it. The host keeps their DOM identity.
    /// Positive weights share the width on the wide side of the breakpoint.
    pub fn adaptive_stack(breakpoint: u16, children: impl IntoIterator<Item = Self>) -> Self {
        Self::AdaptiveStack {
            breakpoint,
            children: children.into_iter().collect(),
        }
    }

    /// A vertical group with theme-provided insets, corners and background.
    /// Override individual defaults with gap, corner_radius or surface.
    pub fn card(children: impl IntoIterator<Item = Self>) -> Self {
        Self::Card {
            children: children.into_iter().collect(),
        }
    }

    /// Wrap a row onto additional lines whenever its container narrows.
    pub fn flow(children: impl IntoIterator<Item = Self>) -> Self {
        Self::row(children).wrap(true)
    }

    /// Separate adjacent items in a column or card.
    pub fn divider() -> Self {
        Self::Divider {
            axis: Axis::Horizontal,
        }
    }

    /// Separate adjacent items in a row. Stretches to the row's height.
    pub fn vertical_divider() -> Self {
        Self::Divider {
            axis: Axis::Vertical,
        }
    }

    /// A named, keyboard-focusable scrolling region. Give a vertical region
    /// a height or max_height. Horizontal children keep their natural width.
    pub fn scroll(
        label: impl Into<String>,
        axis: Axis,
        children: impl IntoIterator<Item = Self>,
    ) -> Self {
        Self::Scroll {
            label: label.into(),
            axis,
            children: children.into_iter().collect(),
        }
    }

    /// Stack children in source order, with the last child on top.
    pub fn zstack(anchor: Anchor, children: impl IntoIterator<Item = Self>) -> Self {
        Self::ZStack {
            anchor,
            children: children.into_iter().collect(),
        }
    }

    /// Fit as many columns as the parent allows, always keeping at least one.
    pub fn grid(min_cell_width: u16, children: impl IntoIterator<Item = Self>) -> Self {
        Self::Grid {
            min_cell_width: min_cell_width.max(1),
            children: children.into_iter().collect(),
        }
    }

    /// Absorb unused space on the main axis of a row or a bounded column.
    pub fn spacer() -> Self {
        Self::Spacer
    }

    /// Keep a keyed child's identity at the sibling boundary when wrapping it.
    pub(crate) fn wrap_layout(self, wrap: impl FnOnce(Self) -> Self) -> Self {
        match self {
            Self::Keyed { key, body } => wrap(*body).keyed(key),
            view => wrap(view),
        }
    }

    /// Add space around the current view, preserving the control's own padding.
    pub fn padding(self, insets: impl Into<Insets>) -> Self {
        self.wrap_layout(|view| Self::Padding {
            insets: insets.into(),
            body: Box::new(view),
        })
    }

    /// Inset only the leading and trailing edges.
    pub fn padding_horizontal(self, px: u16) -> Self {
        self.padding(Insets::symmetric(px, 0))
    }

    /// Inset only the top and bottom edges.
    pub fn padding_vertical(self, px: u16) -> Self {
        self.padding(Insets::symmetric(0, px))
    }

    /// Place a view above this content without affecting its measured size.
    /// Pass None to hide the layer while keeping the base mounted. Logical
    /// Start and End mirror automatically in right-to-left layouts.
    pub fn overlay(self, anchor: Anchor, layer: impl Into<Option<Self>>) -> Self {
        self.wrap_layout(|body| Self::Overlay {
            anchor,
            body: Box::new(body),
            layer: layer.into().map(Box::new),
        })
    }

    /// Center a child inside a fixed frame. Use zstack for another anchor.
    pub fn frame(self, width: u16, height: u16) -> Self {
        self.wrap_layout(|view| {
            Self::zstack(Anchor::Center, [view])
                .width(width)
                .height(height)
        })
    }

    /// Reuse a set of inline modifiers. Replaces the previous inline layout
    /// at this boundary, leaving keys, theme, button style and actions intact.
    pub fn layout(self, layout: Layout) -> Self {
        self.styled(|style| style.layout = Some(Box::new(layout)))
    }
    fn modify(self, edit: impl FnOnce(&mut Layout)) -> Self {
        self.styled(|style| edit(style.layout.get_or_insert_with(Box::default)))
    }
    /// Leading and trailing distances from the list edge, including the
    /// separator. The renderer limits the indent in narrow columns.
    pub fn list_row_insets(self, leading: u16, trailing: u16) -> Self {
        self.modify(|layout| layout.list_row_insets = Some([leading, trailing]))
    }
    pub fn gap(self, px: u16) -> Self {
        self.modify(|layout| layout.gap = Some(px))
    }
    pub fn align(self, value: Align) -> Self {
        self.modify(|layout| layout.align = Some(value))
    }
    /// Override this child's cross-axis placement without changing its siblings.
    pub fn align_self(self, value: Align) -> Self {
        self.modify(|layout| layout.align_self = Some(value))
    }
    /// Use the remaining space before this item in its current row or flow
    /// line. Honors the reading direction without a separate spacer item.
    pub fn push_to_end(self) -> Self {
        self.modify(|layout| layout.push_to_end = true)
    }
    pub fn justify(self, value: Justify) -> Self {
        self.modify(|layout| layout.justify = Some(value))
    }
    pub fn wrap(self, enabled: bool) -> Self {
        self.modify(|layout| layout.wrap = Some(enabled))
    }
    /// Positive weights divide remaining space proportionally. Zero requests
    /// the child's intrinsic extent instead.
    pub fn weight(self, units: u16) -> Self {
        self.modify(|layout| layout.weight = Some(units))
    }
    pub fn width(self, px: u16) -> Self {
        self.modify(|layout| layout.width = Some(Length::Px(px)))
    }
    pub fn height(self, px: u16) -> Self {
        self.modify(|layout| layout.height = Some(Length::Px(px)))
    }
    pub fn fill_width(self) -> Self {
        self.modify(|layout| layout.width = Some(Length::Fill))
    }
    pub fn fill_height(self) -> Self {
        self.modify(|layout| layout.height = Some(Length::Fill))
    }
    /// Request a minimum width, still bounded by the containing pane.
    pub fn min_width(self, px: u16) -> Self {
        self.modify(|layout| layout.min_width = Some(px))
    }
    pub fn max_width(self, px: u16) -> Self {
        self.modify(|layout| layout.max_width = Some(px))
    }
    pub fn min_height(self, px: u16) -> Self {
        self.modify(|layout| layout.min_height = Some(px))
    }
    /// Bound a region such as a vertical Scroll without forcing a fixed height.
    pub fn max_height(self, px: u16) -> Self {
        self.modify(|layout| layout.max_height = Some(px))
    }
    /// Prefer width:height when at least one dimension is automatic.
    /// A zero on either axis clears the ratio.
    pub fn aspect_ratio(self, width: u16, height: u16) -> Self {
        self.modify(|layout| {
            layout.aspect_ratio = (width > 0 && height > 0).then_some([width, height])
        })
    }
    pub fn corner_radius(self, px: u16) -> Self {
        self.modify(|layout| layout.corner_radius = Some(px))
    }
    pub fn surface(self, role: Surface) -> Self {
        self.modify(|layout| layout.surface = Some(role))
    }
    /// Give this view a local stacking context for its children.
    /// Use this on a group that should paint as a unit under adjacent overlays.
    /// It does not clip content or force a separate GPU layer.
    pub fn isolation(self, enabled: bool) -> Self {
        self.modify(|layout| layout.isolation = Some(enabled))
    }
    pub fn text_style(self, role: TextStyle) -> Self {
        self.modify(|layout| layout.text_style = Some(role))
    }
    /// Align text inside the current box, respecting reading direction.
    pub fn text_align(self, alignment: TextAlign) -> Self {
        self.modify(|layout| layout.text_align = Some(alignment))
    }
    /// Override the weight of the selected text style.
    pub fn font_weight(self, weight: FontWeight) -> Self {
        self.modify(|layout| layout.font_weight = Some(weight))
    }
    pub fn italic(self, enabled: bool) -> Self {
        self.modify(|layout| layout.italic = Some(enabled))
    }
    /// Keep numeric columns and counters steady with a supporting font.
    pub fn monospaced_digits(self, enabled: bool) -> Self {
        self.modify(|layout| layout.monospaced_digits = Some(enabled))
    }
    pub fn underline(self, enabled: bool) -> Self {
        self.modify(|layout| layout.underline = Some(enabled))
    }
    pub fn strikethrough(self, enabled: bool) -> Self {
        self.modify(|layout| layout.strikethrough = Some(enabled))
    }
    /// Limit a text or heading to this many visible lines. Zero removes the
    /// limit. The full text stays in the accessibility tree.
    pub fn line_limit(self, lines: u16) -> Self {
        self.modify(|layout| layout.line_limit = Some(lines))
    }
    /// Resolve a semantic text or icon color against the nearest theme.
    pub fn foreground(self, color: ColorRole) -> Self {
        self.modify(|layout| layout.foreground = Some(color))
    }
    /// Set only the background color. Use surface for a coordinated pair
    /// of fill and text colors, or foreground to choose the text explicitly.
    pub fn background(self, color: ColorRole) -> Self {
        self.modify(|layout| layout.background = Some(color))
    }
    /// Draw a solid border using a color from the local theme.
    pub fn border(self, width: u16, color: ColorRole) -> Self {
        self.modify(|layout| layout.border = Some(Border { width, color }))
    }
    /// Apply a preset shadow. Shadow::None removes the default shadow.
    pub fn shadow(self, preset: Shadow) -> Self {
        self.modify(|layout| layout.shadow = Some(preset))
    }
    /// Set opacity from 0.0 to 1.0. This does not disable interaction.
    pub fn opacity(self, value: f32) -> Self {
        self.modify(|layout| layout.opacity = Some(Opacity::new(value)))
    }
    /// Clip overflowing content to the view's bounds and corner radius.
    pub fn clipped(self, enabled: bool) -> Self {
        self.modify(|layout| layout.clipped = Some(enabled))
    }
}

use crate::wire_out::{Wire, Writer, k};

impl Wire for Border {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_u64(k!("width"), u64::from(self.width));
        w.field_val(k!("color"), &self.color);
        w.byte(b'}');
    }
}

impl Wire for Opacity {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.serde_val(&self.0);
    }
}

impl Wire for Insets {
    fn write_wire(&self, w: &mut Writer<'_>) {
        self.0.write_wire(w);
    }
}

impl Wire for Length {
    fn write_wire(&self, w: &mut Writer<'_>) {
        match self {
            Self::Fill => w.str_val("fill"),
            Self::Px(n) => w.u64_val(u64::from(*n)),
        }
    }
}

impl Wire for Layout {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_opt_u16(k!("gap"), &self.gap);
        w.field_opt_val(k!("listRowInsets"), self.list_row_insets.as_ref());
        w.field_opt_val(k!("align"), self.align.as_ref());
        w.field_opt_val(k!("alignSelf"), self.align_self.as_ref());
        w.field_true(k!("pushToEnd"), self.push_to_end);
        w.field_opt_val(k!("justify"), self.justify.as_ref());
        w.field_opt_bool(k!("wrap"), &self.wrap);
        w.field_opt_u16(k!("weight"), &self.weight);
        w.field_opt_val(k!("width"), self.width.as_ref());
        w.field_opt_val(k!("height"), self.height.as_ref());
        w.field_opt_u16(k!("minWidth"), &self.min_width);
        w.field_opt_u16(k!("maxWidth"), &self.max_width);
        w.field_opt_u16(k!("minHeight"), &self.min_height);
        w.field_opt_u16(k!("maxHeight"), &self.max_height);
        w.field_opt_val(k!("aspectRatio"), self.aspect_ratio.as_ref());
        w.field_opt_u16(k!("cornerRadius"), &self.corner_radius);
        w.field_opt_val(k!("surface"), self.surface.as_ref());
        w.field_opt_val(k!("textStyle"), self.text_style.as_ref());
        w.field_opt_val(k!("textAlign"), self.text_align.as_ref());
        w.field_opt_val(k!("fontWeight"), self.font_weight.as_ref());
        w.field_opt_bool(k!("italic"), &self.italic);
        w.field_opt_bool(k!("monospacedDigits"), &self.monospaced_digits);
        w.field_opt_bool(k!("underline"), &self.underline);
        w.field_opt_bool(k!("strikethrough"), &self.strikethrough);
        w.field_opt_u16(k!("lineLimit"), &self.line_limit);
        w.field_opt_val(k!("foreground"), self.foreground.as_ref());
        w.field_opt_val(k!("background"), self.background.as_ref());
        w.field_opt_val(k!("border"), self.border.as_ref());
        w.field_opt_val(k!("shadow"), self.shadow.as_ref());
        w.field_opt_val(k!("opacity"), self.opacity.as_ref());
        w.field_opt_bool(k!("clipped"), &self.clipped);
        w.field_opt_bool(k!("isolation"), &self.isolation);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn list_edges_and_individual_insets_are_a_single_mappable_view() {
        use crate::ListStyle;
        let row = View::button("Details", 1).list_row_insets(92, 16);
        let list = View::list([row])
            .list_style(ListStyle::InsetGrouped)
            .map(|value| value + 1);
        let wire = to_value(list).unwrap();
        assert_eq!(wire["style"]["listStyle"], "insetGrouped");
        let row = &wire["body"]["children"][0];
        assert_eq!(row["style"]["layout"]["listRowInsets"], json!([92, 16]));
        assert_eq!(row["body"]["on"], 2);
        assert_eq!(to_value(ListStyle::FullWidth).unwrap(), "fullWidth");
    }

    #[test]
    fn custom_and_conditional_modifiers_keep_one_boundary_and_key() {
        fn tile<M>(view: View<M>) -> View<M> {
            view.min_width(120)
                .max_height(240)
                .shadow(Shadow::Medium)
                .border(1, ColorRole::Outline)
                .clipped(true)
        }
        let enabled = View::button("Send", 3)
            .key("action")
            .modifier(tile)
            .when(false, |_| panic!("inactive modifier must be lazy"))
            .when_some(None::<u8>, |_, _| panic!("missing value must be lazy"))
            .when(true, |v| v.font_weight(FontWeight::Semibold))
            .when_some(Some(ColorRole::Accent), View::foreground)
            .opacity(0.5)
            .text_align(TextAlign::End)
            .line_limit(2)
            .map(|i| i * 2);
        let v = to_value(enabled).unwrap();
        assert_eq!(v["key"], "action");
        assert_eq!(v["body"]["body"]["on"], 6);
        assert_eq!(
            v["body"]["style"]["layout"],
            json!({
                "minWidth":120,"maxHeight":240,"shadow":"medium","clipped":true,
                "border":{"width":1,"color":"outline"},"textAlign":"end",
                "lineLimit":2,"fontWeight":"semibold","foreground":"accent","opacity":0.5
            })
        );
        let unchanged = View::<()>::text("Title").when(false, |v| v.padding(8));
        assert_eq!(
            to_value(unchanged).unwrap(),
            json!({"kind":"text","text":"Title"})
        );
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn input_modifiers_apply_to_the_base_only_after_decoration() {
        let date = || View::date_picker("Start", "2027-01-05", 1);
        let banner = date()
            .key("start")
            .padding(8)
            .frame(280, 72)
            .overlay(Anchor::TopEnd, date())
            .date_range("2027-01-01", "2027-12-31");
        let value = to_value(banner).unwrap();
        let overlay = &value["body"];
        let base = &overlay["body"]["body"]["children"][0]["body"];
        assert_eq!(base["min"], "2027-01-01");
        assert_eq!(base["max"], "2027-12-31");
        assert!(overlay["layer"].get("min").is_none());

        let editor = View::document_editor("note", "Text", &crate::Document::default(), 1)
            .padding(4)
            .overlay(Anchor::TopEnd, View::text("Editing"))
            .read_only_editor(true)
            .focus_editor();
        let value = to_value(editor).unwrap();
        assert_eq!(value["body"]["body"]["readOnly"], true);
        assert_eq!(value["body"]["body"]["autofocus"], true);
    }

    #[test]
    fn invalid_alpha_never_reaches_the_wire() {
        for (value, expected) in [
            (1.5, 1.0),
            (-0.1, 0.0),
            (f32::NAN, 1.0),
            (f32::INFINITY, 1.0),
        ] {
            assert_eq!(to_value(Opacity::new(value)).unwrap(), expected);
        }
    }

    #[test]
    fn a_local_overlay_keeps_the_outer_key_and_both_bindings() {
        let banner = View::button("Open", 4)
            .key("A")
            .aspect_ratio(2, 1)
            .background(ColorRole::Panel)
            .overlay(Anchor::TopEnd, View::button("Clear", 5).key("clear"))
            .map(|i| i + 1);
        let banner = to_value(banner).unwrap();
        assert_eq!(banner["key"], "A");
        let overlay = &banner["body"];
        assert_eq!(overlay["kind"], "overlay");
        assert_eq!(overlay["anchor"], "topEnd");
        assert_eq!(
            overlay["body"]["style"]["layout"],
            json!({"aspectRatio":[2,1],"background":"panel"})
        );
        assert_eq!(overlay["body"]["body"]["on"], 5);
        assert_eq!(overlay["layer"]["body"]["on"], 6);
        assert_eq!(overlay["layer"]["key"], "clear");

        let empty = View::<()>::text("Title")
            .aspect_ratio(2, 1)
            .aspect_ratio(0, 2)
            .overlay(Anchor::Center, None);
        let empty = to_value(empty).unwrap();
        assert!(empty.get("layer").is_none());
        assert_eq!(empty["body"]["style"]["layout"], json!({}));
    }

    #[test]
    fn adaptive_groups_keep_keys_and_actions_through_directional_insets() {
        let view = View::adaptive_stack(
            456,
            [
                View::button("Pay", 2)
                    .key("pay")
                    .padding_horizontal(10)
                    .padding_vertical(4),
                View::text("12.34")
                    .align_self(Align::End)
                    .monospaced_digits(true)
                    .italic(true)
                    .underline(false)
                    .strikethrough(true),
            ],
        )
        .map(|action| action + 1);
        let frame = to_value(view).unwrap();
        assert_eq!(frame["kind"], "adaptiveStack");
        assert_eq!(frame["breakpoint"], 456);
        let button = &frame["children"][0];
        assert_eq!(button["key"], "pay");
        assert_eq!(button["body"]["insets"], json!([4, 0, 4, 0]));
        assert_eq!(button["body"]["body"]["insets"], json!([0, 10, 0, 10]));
        assert_eq!(button["body"]["body"]["body"]["on"], 3);
        assert_eq!(
            frame["children"][1]["style"]["layout"],
            json!({"alignSelf":"end","monospacedDigits":true,"italic":true,
                   "underline":false,"strikethrough":true})
        );
    }

    #[test]
    fn cards_and_scroll_regions_compose_in_every_profile() {
        let body = View::card([
            View::flow([View::button("One", 1), View::vertical_divider()]),
            View::divider(),
            View::scroll("Recent", Axis::Horizontal, [View::button("Two", 2)]).key("recent"),
        ])
        .map(|a| a + 5);
        let body = to_value(body).unwrap();
        assert_eq!(body["kind"], "card");
        let items = &body["children"];
        assert_eq!(items[0]["style"]["layout"]["wrap"], true);
        assert_eq!(items[0]["body"]["children"][0]["on"], 6);
        assert_eq!(items[0]["body"]["children"][1]["axis"], "vertical");
        assert_eq!(items[1], json!({"kind":"divider", "axis":"horizontal"}));
        assert_eq!(items[2]["key"], "recent");
        assert_eq!(items[2]["body"]["kind"], "scroll");
        assert_eq!(items[2]["body"]["label"], "Recent");
        assert_eq!(items[2]["body"]["children"][0]["on"], 7);
    }

    #[test]
    fn boundaries_keep_keys_and_translate_nested_actions() {
        let body = View::row([
            View::button("Save", 1).weight(2),
            View::spacer(),
            View::grid(120, [View::button("Open", 2)]),
        ])
        .key("row")
        .align(Align::Center)
        .gap(9)
        .padding(Insets::symmetric(12, 8))
        .surface(Surface::Panel)
        .padding(4)
        .map(|value| value + 10);
        let v = to_value(body).unwrap();
        assert_eq!(v["key"], "row");
        let outer = &v["body"];
        assert_eq!(outer["insets"], json!([4, 4, 4, 4]));
        let inner = &outer["body"];
        assert_eq!(inner["style"]["layout"], json!({"surface":"panel"}));
        assert_eq!(inner["body"]["insets"], json!([8, 12, 8, 12]));
        let row = &inner["body"]["body"];
        assert_eq!(row["style"]["layout"], json!({"align":"center","gap":9}));
        let children = &row["body"]["children"];
        assert_eq!(children[0]["body"]["on"], 11);
        assert_eq!(children[1]["kind"], "spacer");
        assert_eq!(children[2]["minCellWidth"], 120);
        assert_eq!(children[2]["children"][0]["on"], 12);
    }

    #[test]
    fn isolation_is_optional_and_composes_with_existing_modifiers() {
        let rows = View::column([View::button("Item", 4u8)])
            .gap(8)
            .key("items")
            .isolation(true)
            .style("rows")
            .map(|on| on + 1);
        let v = to_value(&rows).unwrap();
        assert_eq!(v["key"], "items");
        let inner = &v["body"];
        assert_eq!(inner["style"]["layout"], json!({"gap":8,"isolation":true}));
        assert_eq!(inner["style"]["name"], "rows");
        assert_eq!(inner["body"]["children"][0]["on"], 5);
        let off = to_value(rows.isolation(false)).unwrap();
        assert_eq!(off["body"]["style"]["layout"]["isolation"], false);
    }

    #[test]
    fn sizes_and_stack_alignment_are_stable_wire_values() {
        let layer = View::<()>::text("A")
            .key(7)
            .frame(44, 44)
            .fill_width()
            .max_width(100);
        let v = to_value(layer).unwrap();
        assert_eq!(v["key"], "7");
        assert_eq!(
            v["body"]["style"]["layout"],
            json!({"width":"fill","height":44,"maxWidth":100})
        );
        assert_eq!(v["body"]["body"]["kind"], "zStack");
        assert_eq!(v["body"]["body"]["anchor"], "center");
    }
}

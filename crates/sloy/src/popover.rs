use crate::{Sheet, View};
use serde::Serialize;

/// Side of the popover that carries the arrow. Leading and trailing follow
/// the interface direction. The host may flip the edge to stay on screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PopoverEdge {
    Top,
    Bottom,
    Leading,
    Trailing,
}

/// Position of the arrow along an edge, measured from the top or start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PopoverAlignment {
    Start,
    Center,
    End,
}

/// Present an existing sheet next to an identified view in its parent.
/// Compact displays and missing or ambiguous anchors keep the sheet's
/// normal presentation and all of its dismissal rules.
///
/// ```
/// use sloy::prelude::*;
/// let screen: Scene<&str> = Page::new("Book",
///     View::button("Edit", "edit").popover_anchor("book")
/// ).into();
/// let edit = Sheet::new("editor", "Edit", View::field("Title", "", "title"), "cancel", "save")
///     .popover(Popover::new("book").arrow(PopoverEdge::Top, PopoverAlignment::Start));
/// let scene = screen.sheet(edit);
/// ```
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Popover {
    anchor: String,
    edge: PopoverEdge,
    alignment: PopoverAlignment,
    #[serde(skip_serializing_if = "Option::is_none")]
    width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height: Option<u16>,
}

impl Popover {
    pub fn new(anchor: impl Into<String>) -> Self {
        Self {
            anchor: anchor.into(),
            edge: PopoverEdge::Top,
            alignment: PopoverAlignment::Center,
            width: None,
            height: None,
        }
    }

    /// Give the preferred arrow edge and alignment. The point stays on
    /// the source when available room forces an offset or edge change.
    pub fn arrow(mut self, edge: PopoverEdge, alignment: PopoverAlignment) -> Self {
        self.edge = edge;
        self.alignment = alignment;
        self
    }

    /// Preferred width in logical points. Zero restores the default.
    pub fn width(mut self, width: u16) -> Self {
        self.width = (width > 0).then_some(width);
        self
    }

    /// Preferred height in logical points. Zero restores content sizing.
    pub fn height(mut self, height: u16) -> Self {
        self.height = (height > 0).then_some(height);
        self
    }
}

impl<M> View<M> {
    /// Identify the source of a popover in this page or parent sheet.
    /// Choose a stable name that is unique among the currently visible views.
    pub fn popover_anchor(self, name: impl Into<String>) -> Self {
        let name = name.into();
        self.styled(|style| style.popover_anchor = (!name.trim().is_empty()).then_some(name))
    }
}

impl<M> Sheet<M> {
    /// Anchor the same editor to a view on a wide display. Use
    /// `presentation_detent` to select its compact presentation.
    pub fn popover(mut self, placement: Popover) -> Self {
        self.popover = Some(placement);
        self
    }
}

use crate::wire_out::{Wire, Writer, k, unit_enum_wire};

unit_enum_wire!(PopoverEdge {
    Top => "top",
    Bottom => "bottom",
    Leading => "leading",
    Trailing => "trailing",
});

unit_enum_wire!(PopoverAlignment {
    Start => "start",
    Center => "center",
    End => "end",
});

impl Wire for Popover {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("anchor"), &self.anchor);
        w.field_val(k!("edge"), &self.edge);
        w.field_val(k!("alignment"), &self.alignment);
        w.field_opt_u16(k!("width"), &self.width);
        w.field_opt_u16(k!("height"), &self.height);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;
    use serde_json::{json, to_value};

    #[test]
    fn popover_data_survives_mapping_and_stays_optional() {
        let anchor = View::button("Tint", 1)
            .popover_anchor("color")
            .test_id("sample")
            .map(|i| i + 1);
        let value = to_value(anchor).unwrap();
        assert_eq!(value["style"]["popoverAnchor"], "color");
        assert_eq!(value["style"]["testId"], "sample");
        assert_eq!(value["body"]["on"], 2);
        let sheet = || Sheet::new("color", "Color", View::text("Tint"), 3, 4);
        assert!(to_value(sheet()).unwrap().get("popover").is_none());
        let value = to_value(
            sheet().popover(
                Popover::new("color")
                    .arrow(PopoverEdge::Trailing, PopoverAlignment::End)
                    .width(300)
                    .height(240)
                    .height(0),
            ),
        )
        .unwrap();
        assert_eq!(
            value["popover"],
            json!({
                "anchor":"color","edge":"trailing","alignment":"end","width":300
            })
        );
    }
}

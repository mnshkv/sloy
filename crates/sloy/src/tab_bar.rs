use crate::{ColorRole, Glass};
use serde::Serialize;

/// Optional bottom placement for [crate::Tabs]. Dimensions are CSS pixels.
/// The browser adds the safe area once and measures the resulting bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TabBar {
    button_size: u16,
    icon_size: u16,
    gap: u16,
    padding: u16,
    labels: bool,
    blur: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    selection_glass: Option<Glass>,
    background: ColorRole,
    selected: ColorRole,
    inactive: ColorRole,
}

impl Default for TabBar {
    fn default() -> Self {
        Self {
            button_size: 56,
            icon_size: 24,
            gap: 8,
            padding: 8,
            labels: false,
            blur: false,
            selection_glass: None,
            background: ColorRole::Panel,
            selected: ColorRole::Accent,
            inactive: ColorRole::Muted,
        }
    }
}

impl TabBar {
    pub fn new() -> Self {
        Self::default()
    }
    /// Preferred square hit target. The bar can shrink to 44 on a short
    /// screen, and scrolls horizontally before violating this minimum.
    pub fn button_size(mut self, px: u16) -> Self {
        self.button_size = px.clamp(44, 96);
        self
    }
    pub fn icon_size(mut self, px: u16) -> Self {
        self.icon_size = px.clamp(12, 40);
        self
    }
    pub fn gap(mut self, px: u16) -> Self {
        self.gap = px.min(48);
        self
    }
    pub fn padding(mut self, px: u16) -> Self {
        self.padding = px.min(48);
        self
    }
    pub fn labels(mut self, visible: bool) -> Self {
        self.labels = visible;
        self
    }
    /// Opt into a blurred background. The host respects reduced transparency.
    pub fn blur(mut self, enabled: bool) -> Self {
        self.blur = enabled;
        self
    }
    /// Move one decorative lens under the selected tab. The host keeps the
    /// buttons, keyboard navigation, safe area and measured bar height intact.
    pub fn selection_glass(mut self, material: impl Into<Option<Glass>>) -> Self {
        self.selection_glass = material.into();
        self
    }
    pub fn colors(
        mut self,
        background: ColorRole,
        selected: ColorRole,
        inactive: ColorRole,
    ) -> Self {
        self.background = background;
        self.selected = selected;
        self.inactive = inactive;
        self
    }
}

impl crate::wire_out::Wire for TabBar {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.byte(b'{');
        w.field_u64(k!("buttonSize"), u64::from(self.button_size));
        w.field_u64(k!("iconSize"), u64::from(self.icon_size));
        w.field_u64(k!("gap"), u64::from(self.gap));
        w.field_u64(k!("padding"), u64::from(self.padding));
        w.field_bool(k!("labels"), self.labels);
        w.field_bool(k!("blur"), self.blur);
        w.field_opt_val(k!("selectionGlass"), self.selection_glass.as_ref());
        w.field_val(k!("background"), &self.background);
        w.field_val(k!("selected"), &self.selected);
        w.field_val(k!("inactive"), &self.inactive);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use crate::prelude::*;

    #[test]
    fn a_tab_can_host_a_split_and_request_a_measured_bottom_bar() {
        let split = Split {
            sidebar: Page::new("Sidebar", View::text("Folders")),
            content: Page::new("List", View::text("Threads")),
            detail: Page::new("Read", View::text("Message")),
            current: Column::Detail,
            show_sidebar: false,
            back: 1,
            dismiss: 2,
        };
        let tabs = Tabs::new(
            "a",
            [Tab::new("a", "Inbox", Symbol::asset("messages"), 12).indicator("Unread")],
            split,
        )
        .bottom_bar(
            TabBar::new()
                .button_size(2)
                .icon_size(24)
                .padding(12)
                .gap(12)
                .selection_glass(Glass::regular().capsule().tint(ColorRole::Accent))
                .blur(true),
        );
        let wire = serde_json::to_value(tabs).unwrap();
        assert_eq!(wire["content"]["kind"], "split");
        assert_eq!(wire["content"]["current"], "detail");
        assert_eq!(wire["bottomBar"]["buttonSize"], 44);
        assert_eq!(wire["bottomBar"]["selectionGlass"]["tint"], "accent");
        let unstyled = TabBar::new()
            .selection_glass(Glass::clear())
            .selection_glass(None);
        assert!(
            serde_json::to_value(unstyled)
                .unwrap()
                .get("selectionGlass")
                .is_none()
        );
        assert_eq!(wire["items"][0]["badge"], "Unread");
        assert_eq!(wire["items"][0]["dot"], true);
        let plain = Tabs::new(
            "b",
            [Tab::new("b", "Label", "B", 0)],
            Page::new("", View::text("Hi")),
        );
        let plain = serde_json::to_value(plain).unwrap();
        assert!(plain.get("bottomBar").is_none());
        assert!(plain["items"][0].get("dot").is_none());
        assert!(plain["items"][0].get("role").is_none());
        assert!(plain.get("minimized").is_none());
        assert!(plain.get("minimizeBehavior").is_none());
    }

    #[test]
    fn adaptive_tabs_separate_destination_intent_from_bar_state() {
        let tabs = Tabs::new(
            "home",
            [
                Tab::new("home", "Home", Icon::Home, 1),
                Tab::new("find", "Search", Icon::Search, 2).role(TabRole::Search),
            ],
            Page::new("", View::text("Hello")),
        )
        .minimized(true)
        .minimize_behavior(TabBarMinimizeBehavior::OnScrollDown);
        let wire = serde_json::to_value(tabs).unwrap();
        assert_eq!(wire["items"][1]["role"], "search");
        assert_eq!(wire["minimized"], true);
        assert_eq!(wire["minimizeBehavior"], "onScrollDown");
        assert_eq!(
            serde_json::to_value(TabRole::Prominent).unwrap(),
            "prominent"
        );
    }
}

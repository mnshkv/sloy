use crate::ColorRole;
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
                .blur(true),
        );
        let wire = serde_json::to_value(tabs).unwrap();
        assert_eq!(wire["content"]["kind"], "split");
        assert_eq!(wire["content"]["current"], "detail");
        assert_eq!(wire["bottomBar"]["buttonSize"], 44);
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
    }
}

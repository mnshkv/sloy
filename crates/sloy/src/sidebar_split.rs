use crate::{Page, Scene, TabContent};
use serde::Serialize;

/// Sidebar plus detail. The model decides which page is current when the
/// available width only fits one. Both pages stay mounted on resize. Back
/// on a narrow detail page sends `back`. A wide pair has no hidden route.
///
/// ```
/// use sloy::prelude::*;
/// let scene: Scene<_> = SidebarSplit::new(
///     Page::new("Albums", View::button("Trips", "open")),
///     Page::new("Trips", View::text("Dolomites")),
///     "back",
/// ).show_detail(true).into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarSplit<M> {
    pub sidebar: Page<M>,
    pub detail: Page<M>,
    pub back: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub back_label: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub show_detail: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sidebar_width: Option<u16>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub windowed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active: Option<bool>,
}

impl<M> SidebarSplit<M> {
    /// The root of compact navigation is the sidebar.
    pub fn new(sidebar: Page<M>, detail: Page<M>, back: M) -> Self {
        Self {
            sidebar,
            detail,
            back,
            back_label: None,
            show_detail: false,
            sidebar_width: None,
            windowed: false,
            active: None,
        }
    }
    /// Accessible label for the compact Back button. A custom navigation
    /// command on the detail page takes precedence.
    pub fn back_label(mut self, label: impl Into<String>) -> Self {
        self.back_label = Some(label.into());
        self
    }
    /// Keep this flag in sync with your selection. Switching to a wide
    /// viewport does not reset it.
    pub fn show_detail(mut self, show: bool) -> Self {
        self.show_detail = show;
        self
    }
    /// Preferred width in points. The sidebar never exceeds half the window.
    pub fn sidebar_width(mut self, width: u16) -> Self {
        self.sidebar_width = (width != 0).then_some(width);
        self
    }
    /// Round the outside corners for a floating or embedded window.
    /// Full-screen hosts normally let the OS clip the outer edge.
    pub fn windowed(mut self, enabled: bool) -> Self {
        self.windowed = enabled;
        self
    }
    /// Override the window's focus material without disabling its controls.
    /// Omit to follow window focus.
    pub fn active(mut self, active: bool) -> Self {
        self.active = Some(active);
        self
    }
    /// Route used by compact navigation and headless application tests.
    pub fn current(&self) -> &Page<M> {
        if self.show_detail {
            &self.detail
        } else {
            &self.sidebar
        }
    }
    /// Lift both pages and the back action into the parent model.
    pub fn map<N>(self, mut f: impl FnMut(M) -> N) -> SidebarSplit<N> {
        SidebarSplit {
            sidebar: self.sidebar.map(&mut f),
            detail: self.detail.map(&mut f),
            back: f(self.back),
            back_label: self.back_label,
            show_detail: self.show_detail,
            sidebar_width: self.sidebar_width,
            windowed: self.windowed,
            active: self.active,
        }
    }
}
impl<M> From<SidebarSplit<M>> for Scene<M> {
    fn from(split: SidebarSplit<M>) -> Self {
        Self::SidebarSplit(Box::new(split))
    }
}
impl<M> From<SidebarSplit<M>> for TabContent<M> {
    fn from(split: SidebarSplit<M>) -> Self {
        Self::SidebarSplit(Box::new(split))
    }
}

impl<M: serde::Serialize> crate::wire_out::Wire for SidebarSplit<M> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> SidebarSplit<M> {
    pub(crate) fn write_fields(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.field_val(k!("sidebar"), &self.sidebar);
        w.field_val(k!("detail"), &self.detail);
        w.field_serde(k!("back"), &self.back);
        w.field_opt_str(k!("backLabel"), &self.back_label);
        w.field_true(k!("showDetail"), self.show_detail);
        w.field_opt_u16(k!("sidebarWidth"), &self.sidebar_width);
        w.field_true(k!("windowed"), self.windowed);
        w.field_opt_bool(k!("active"), &self.active);
    }
}

#[cfg(test)]
mod tests {
    use crate::{prelude::*, testing::TestApp};

    fn pair() -> SidebarSplit<&'static str> {
        SidebarSplit::new(
            Page::new("Albums", View::button("Trips", "open")),
            Page::new("Trips", View::button("Close", "back")),
            "back",
        )
    }

    #[test]
    fn maps_both_pages_and_navigation_without_inserting_a_drawer() {
        let frame: Scene<_> = pair()
            .show_detail(true)
            .sidebar_width(312)
            .windowed(true)
            .active(false)
            .map(|action| format!("photos:{action}"))
            .into();
        let json = serde_json::to_value(frame).unwrap();
        assert_eq!(json["kind"], "sidebarSplit");
        assert!(json.get("content").is_none());
        assert_eq!(json["back"], "photos:back");
        assert_eq!(json["detail"]["body"]["on"], "photos:back");
        assert_eq!(json["sidebar"]["body"]["on"], "photos:open");
        assert_eq!(json["sidebarWidth"], 312);
        assert_eq!(json["active"], false);
        assert_eq!(json["windowed"], true);
        assert_eq!(json["showDetail"], true);
    }

    #[test]
    fn compact_route_is_current_inside_a_tab_and_at_the_root() -> AppResult {
        #[derive(Default)]
        struct Photos(bool);
        impl Application for Photos {
            type Action = String;
            type Record = ();
            fn view(&self) -> Scene<String> {
                let route = pair().show_detail(self.0).map(String::from);
                if self.0 {
                    Tabs::new(
                        "photos",
                        [Tab::new("photos", "Photos", Icon::Star, "photos".into())],
                        route,
                    )
                    .into()
                } else {
                    route.into()
                }
            }
            fn update(&mut self, event: UiEvent<String>, _: &mut Context<Self>) -> AppResult {
                if let UiEvent::Action(action) = event {
                    self.0 = action == "open"
                }
                Ok(())
            }
        }
        let mut app = TestApp::<Photos>::start()?;
        assert!(app.tap("Close").is_err());
        app.tap("Trips")?;
        assert!(app.tap("Trips").is_err());
        app.tap("Close")?;
        assert!(!app.model().0);
        Ok(())
    }
}

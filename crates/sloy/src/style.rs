//! Appearance is data. A style identifies an existing element, never a new
//! container, an HTML class list, or a string of arbitrary CSS declarations.
use crate::{Scene, View};
use serde::Serialize;

/// A named palette from the app's stylesheet, with optional local metrics.
/// Values are CSS pixels. Use the same theme on a scene or just one subtree.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    #[serde(skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    radius: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spacing: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    control_height: Option<u8>,
}
impl Theme {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            ..Self::default()
        }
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ButtonStyle {
    Prominent,
    Tinted,
    Bordered,
    Plain,
    Destructive,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<Theme>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub button_style: Option<ButtonStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<Box<crate::Layout>>,
}

impl<M> View<M> {
    pub(crate) fn styled(self, edit: impl FnOnce(&mut ViewStyle)) -> Self {
        // Keep the key outermost for sibling matching and windowed lists.
        let (mut style, body) = match self {
            Self::Keyed { key, body } => return body.styled(edit).key(key),
            Self::Styled { style, body } => (style, body),
            view => (Box::<ViewStyle>::default(), Box::new(view)),
        };
        edit(&mut style);
        Self::Styled { style, body }
    }

    /// Set a stable hook selected by [data-sl-style="name"] in app CSS.
    pub fn style(self, name: impl Into<String>) -> Self {
        self.styled(|style| style.name = Some(name.into()))
    }

    /// Apply design tokens to this element and its descendants.
    pub fn theme(self, theme: impl Into<Theme>) -> Self {
        self.styled(|style| style.theme = Some(theme.into()))
    }

    /// Change a button's presentation without changing its action or key.
    pub fn button_style(self, value: ButtonStyle) -> Self {
        self.styled(|style| style.button_style = Some(value))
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Page, Sheet};
    use serde_json::{json, to_value};

    #[test]
    fn modifiers_preserve_keys_actions_and_do_not_nest() {
        let button = View::button("OK", 1)
            .style("old")
            .key("confirm")
            .theme(Theme::new("forest").control_height(35).spacing(100))
            .button_style(ButtonStyle::Prominent)
            .style("save")
            .map(|a| a + 1);
        assert_eq!(
            to_value(button).unwrap(),
            json!({
                "kind":"keyed","key":"confirm","body":{
                    "kind":"styled",
                    "style":{"theme":{"name":"forest","controlHeight":44,"spacing":64},"buttonStyle":"prominent","name":"save"},
                    "body":{"kind":"button","on":2,"text":"OK"}
                }
            })
        );
    }

    #[test]
    fn theme_and_sheet_commute_and_replace_in_place() {
        let page = || Scene::from(Page::new("Test", View::text("Body")));
        let sheet = |name: &str| Sheet::new(name, "Sheet", View::text("Body"), 0, 1);
        let first = page()
            .theme("forest")
            .sheet(sheet("first"))
            .theme("paper")
            .sheet(sheet("last"));
        let second = page().sheet(sheet("last")).theme("paper");
        assert_eq!(to_value(first).unwrap(), to_value(second).unwrap());
    }
}

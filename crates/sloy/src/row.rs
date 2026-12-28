//! A reusable label for information, commands, navigation and selection.
//! The row has one native activation target. Supporting text is descriptive.
use crate::{Symbol, View};
use serde::Serialize;

/// A row title with an optional leading symbol, second line and trailing value.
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
}

impl RowLabel {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            subtitle: String::new(),
            value: String::new(),
            symbol: None,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Icon;
    use serde_json::{json, to_value};

    #[test]
    fn row_metadata_survives_action_mapping_and_empty_slots_are_omitted() {
        let appearance = RowLabel::new("Theme").symbol(Icon::Palette).value("Auto");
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
                {"kind":"actionRow","title":"Theme","symbol":{"icon":"palette"},"value":"Auto","navigation":true,"on":41},
                {"kind":"switchRow","title":"Send","subtitle":"Over Wi-Fi","checked":false,"on":42},
                {"kind":"checkRow","title":"All","value":"2/3","state":"mixed","on":43},
                {"kind":"checkRow","title":"One","state":"checked","on":44}
            ])
        );
    }
}

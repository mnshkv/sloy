//! A labeled single-line field. The model owns validation and decides when
//! to show an error. The browser owns editing, focus and input method state.
use crate::View;
use serde::Serialize;

/// A stable value and a visible label for a choice in a radio group.
/// Use a plain (value, label) pair when no explanation or restriction is needed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RadioOption {
    pub value: String,
    pub label: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub detail: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}
impl RadioOption {
    pub fn new(value: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            value: value.into(),
            label: label.into(),
            detail: String::new(),
            disabled: false,
        }
    }
    /// A second line, announced as the description of this choice.
    pub fn detail(mut self, text: impl Into<String>) -> Self {
        self.detail = text.into();
        self
    }
    /// Prevent selection without hiding the option or its description.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
}
impl<K: Into<String>, L: Into<String>> From<(K, L)> for RadioOption {
    fn from((value, label): (K, L)) -> Self {
        Self::new(value, label)
    }
}

/// Hint for the editable control, virtual keyboard and autocomplete.
/// Number and Decimal keep strings (including leading zeros) intact.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FieldPurpose {
    #[default]
    Text,
    Name,
    Email,
    Phone,
    Url,
    Number,
    Decimal,
    Username,
    Password,
    NewPassword,
    OneTimeCode,
}

/// A persistent label, optional hint and inline validation message.
/// Use a stable key when fields can move. Hints and errors are plain text.
///
/// ```
/// use sloy::prelude::*;
/// let field: View<&str> = FormField::new("Email", "", "edit")
///     .purpose(FieldPurpose::Email)
///     .placeholder("name@example.org")
///     .required(true)
///     .hint("For the receipt")
///     .submit("send")
///     .into();
/// ```
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormField<M> {
    pub label: String,
    pub value: String,
    pub on: M,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submit: Option<M>,
    pub purpose: FieldPurpose,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub placeholder: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub hint: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub error: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub required: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub disabled: bool,
}

impl<M> FormField<M> {
    pub fn new(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
            on,
            submit: None,
            purpose: FieldPurpose::Text,
            placeholder: String::new(),
            hint: String::new(),
            error: String::new(),
            required: false,
            disabled: false,
        }
    }
    pub fn purpose(mut self, purpose: FieldPurpose) -> Self {
        self.purpose = purpose;
        self
    }
    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.placeholder = placeholder.into();
        self
    }
    pub fn hint(mut self, hint: impl Into<String>) -> Self {
        self.hint = hint.into();
        self
    }
    /// A nonempty message replaces the hint and marks the field invalid.
    /// Passing an empty string restores the hint.
    pub fn error(mut self, message: impl Into<String>) -> Self {
        self.error = message.into();
        self
    }
    /// Mark the field as required for assistive technology. Validate in Rust.
    pub fn required(mut self, required: bool) -> Self {
        self.required = required;
        self
    }
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
    /// Send an action on Enter after IME composition has finished.
    pub fn submit(mut self, action: M) -> Self {
        self.submit = Some(action);
        self
    }
    pub(crate) fn map<N>(self, f: &mut impl FnMut(M) -> N) -> FormField<N> {
        FormField {
            label: self.label,
            value: self.value,
            on: f(self.on),
            submit: self.submit.map(f),
            purpose: self.purpose,
            placeholder: self.placeholder,
            hint: self.hint,
            error: self.error,
            required: self.required,
            disabled: self.disabled,
        }
    }
}
impl<M> From<FormField<M>> for View<M> {
    fn from(field: FormField<M>) -> Self {
        Self::FormField(Box::new(field))
    }
}

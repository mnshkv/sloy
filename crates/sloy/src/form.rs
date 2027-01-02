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

wire_enum! {
    /// Material text field surface. The HIG theme keeps its own field layout.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum FieldStyle {
        Outlined,
        Filled,
    }
}

wire_enum! {
    /// Hint for the virtual Return key. Use submit to bind an action.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SubmitLabel {
        Enter,
        Done,
        Go,
        Next,
        Previous,
        Search,
        Send,
    }
}

wire_enum! {
    /// Soft-keyboard capitalization for Text and Name. Never rewrites a value.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum TextCapitalization {
        None,
        Sentences,
        Words,
        Characters,
    }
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submit_label: Option<SubmitLabel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capitalization: Option<TextCapitalization>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autocorrect: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_length: Option<u16>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    pub purpose: FieldPurpose,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field_style: Option<FieldStyle>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub placeholder: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub clear_button: String,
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
            submit_label: None,
            capitalization: None,
            autocorrect: None,
            max_length: None,
            read_only: false,
            purpose: FieldPurpose::Text,
            field_style: None,
            placeholder: String::new(),
            clear_button: String::new(),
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
    /// Material 3 defaults to an outline. Choose Filled for a tinted field
    /// with an underline. Both keep the same label and native input.
    pub fn field_style(mut self, style: FieldStyle) -> Self {
        self.field_style = Some(style);
        self
    }
    /// Suggest a Return key label. This does not add an action or move focus.
    pub fn submit_label(mut self, label: SubmitLabel) -> Self {
        self.submit_label = Some(label);
        self
    }
    /// Suggest capitalization for plain text and names only.
    pub fn capitalization(mut self, mode: TextCapitalization) -> Self {
        self.capitalization = Some(mode);
        self
    }
    /// Let the keyboard correct text or names. Other purposes always opt out.
    pub fn autocorrect(mut self, enabled: bool) -> Self {
        self.autocorrect = Some(enabled);
        self
    }
    /// Native input limit in UTF-16 code units, including zero. Does not
    /// truncate values supplied by the model. Validate incoming data in Rust.
    pub fn max_length(mut self, units: u16) -> Self {
        self.max_length = Some(units);
        self
    }
    /// Keep focus, selection and the Return action while preventing edits.
    pub fn read_only(mut self, read_only: bool) -> Self {
        self.read_only = read_only;
        self
    }
    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.placeholder = placeholder.into();
        self
    }
    /// Show a trailing clear action while editing a nonempty field.
    /// Supply its accessible name in the app's language. Clearing sends
    /// one ordinary Input with an empty string and keeps keyboard focus.
    pub fn clear_button(mut self, label: impl Into<String>) -> Self {
        self.clear_button = label.into();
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
            submit_label: self.submit_label,
            capitalization: self.capitalization,
            autocorrect: self.autocorrect,
            max_length: self.max_length,
            read_only: self.read_only,
            purpose: self.purpose,
            field_style: self.field_style,
            placeholder: self.placeholder,
            clear_button: self.clear_button,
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

use crate::wire_out::{Wire, Writer, k, unit_enum_wire};

impl Wire for RadioOption {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("value"), &self.value);
        w.field_str(k!("label"), &self.label);
        w.field_nonempty_str(k!("detail"), &self.detail);
        w.field_true(k!("disabled"), self.disabled);
        w.byte(b'}');
    }
}

unit_enum_wire!(FieldPurpose {
    Text => "text",
    Name => "name",
    Email => "email",
    Phone => "phone",
    Url => "url",
    Number => "number",
    Decimal => "decimal",
    Username => "username",
    Password => "password",
    NewPassword => "newPassword",
    OneTimeCode => "oneTimeCode",
});

impl<M: serde::Serialize> Wire for FormField<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> FormField<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        w.field_str(k!("value"), &self.value);
        w.field_serde(k!("on"), &self.on);
        w.field_opt_serde(k!("submit"), self.submit.as_ref());
        w.field_opt_val(k!("submitLabel"), self.submit_label.as_ref());
        w.field_opt_val(k!("capitalization"), self.capitalization.as_ref());
        w.field_opt_bool(k!("autocorrect"), &self.autocorrect);
        w.field_opt_u16(k!("maxLength"), &self.max_length);
        w.field_true(k!("readOnly"), self.read_only);
        w.field_val(k!("purpose"), &self.purpose);
        w.field_opt_val(k!("fieldStyle"), self.field_style.as_ref());
        w.field_nonempty_str(k!("placeholder"), &self.placeholder);
        w.field_nonempty_str(k!("clearButton"), &self.clear_button);
        w.field_nonempty_str(k!("hint"), &self.hint);
        w.field_nonempty_str(k!("error"), &self.error);
        w.field_true(k!("required"), self.required);
        w.field_true(k!("disabled"), self.disabled);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::to_value;

    #[test]
    fn field_styles_preserve_native_editing_options_when_mapped() {
        let ordinary: View<_> = FormField::new("Name", "", 1).into();
        assert!(to_value(ordinary).unwrap().get("fieldStyle").is_none());
        for (style, name) in [
            (FieldStyle::Filled, "filled"),
            (FieldStyle::Outlined, "outlined"),
        ] {
            let field: View<_> = FormField::new("Name", "Text", 1)
                .submit(2)
                .placeholder("Guest")
                .field_style(style)
                .into();
            let wire = to_value(field.map(|n| n + 10)).unwrap();
            assert_eq!(wire["fieldStyle"], name);
            assert_eq!(wire["on"], 11);
            assert_eq!(wire["submit"], 12);
            assert_eq!(wire["value"], "Text");
            assert_eq!(wire["placeholder"], "Guest");
        }
    }
}

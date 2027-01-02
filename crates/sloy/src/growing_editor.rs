//! Multiline input with native selection, composition and local file paste.
//! The plain value, replacement metadata and attachments have distinct bindings.
use crate::View;
use serde::{Deserialize, Serialize};

/// The old half-open selection uses DOM UTF-16 code units, not Rust byte
/// indices. `removed` and `inserted` can be used without slicing a string.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextReplacement {
    pub start: usize,
    pub end: usize,
    pub removed: String,
    pub inserted: String,
}

impl TextReplacement {
    pub fn parse(payload: &str) -> Result<Self, String> {
        let edit: Self = crate::from_json(payload)?;
        if edit.removed.is_empty()
            || edit.end.checked_sub(edit.start) != Some(edit.removed.encode_utf16().count())
        {
            return Err("Invalid text replacement".into());
        }
        Ok(edit)
    }
}

/// Metadata only. The local blob URL expires at the next file paste or
/// when this editor unmounts. Do not persist the URL or trust the MIME type.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PastedFile {
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub url: String,
}

impl PastedFile {
    /// Decode the list delivered to [GrowingEditor::on_paste_files].
    pub fn parse(payload: &str) -> Result<Vec<Self>, String> {
        let files: Vec<Self> = crate::from_json(payload)?;
        if files.is_empty() || files.iter().any(|f| !f.url.starts_with("blob:")) {
            return Err("Invalid pasted files".into());
        }
        Ok(files)
    }
}

/// An editor that wraps to its column, grows with text, then scrolls
/// internally. Use a stable key if inserting siblings before it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrowingEditor<M> {
    pub label: String,
    pub value: String,
    pub on: M,
    pub min_height: u16,
    pub max_height: u16,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub placeholder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submit: Option<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_replace: Option<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_paste_files: Option<M>,
}

impl<M> GrowingEditor<M> {
    pub fn new(label: impl Into<String>, value: impl Into<String>, on: M) -> Self {
        Self {
            label: label.into(),
            value: value.into(),
            on,
            min_height: 24,
            max_height: 128,
            placeholder: String::new(),
            submit: None,
            on_replace: None,
            on_paste_files: None,
        }
    }

    /// Outer height in CSS pixels. A line at the current text size always fits.
    pub fn height(mut self, min: u16, max: u16) -> Self {
        self.min_height = min.max(1);
        self.max_height = max.max(self.min_height);
        self
    }
    pub fn placeholder(mut self, text: impl Into<String>) -> Self {
        self.placeholder = text.into();
        self
    }
    /// Plain Return sends an action. Shift+Return still inserts a line break.
    /// Without a binding all line breaks use the browser's editing behavior.
    pub fn submit(mut self, on: M) -> Self {
        self.submit = Some(on);
        self
    }
    /// Receive [TextReplacement] as a separate input after a committed edit
    /// replaces or deletes selected text. Plain typing only sends the value.
    pub fn on_replace(mut self, on: M) -> Self {
        self.on_replace = Some(on);
        self
    }
    /// Accept files from a user paste as one [PastedFile] batch. This does
    /// not read the clipboard in the background or change the text value.
    pub fn on_paste_files(mut self, on: M) -> Self {
        self.on_paste_files = Some(on);
        self
    }
    pub(crate) fn map<N>(self, f: &mut impl FnMut(M) -> N) -> GrowingEditor<N> {
        GrowingEditor {
            label: self.label,
            value: self.value,
            on: f(self.on),
            min_height: self.min_height,
            max_height: self.max_height,
            placeholder: self.placeholder,
            submit: self.submit.map(&mut *f),
            on_replace: self.on_replace.map(&mut *f),
            on_paste_files: self.on_paste_files.map(f),
        }
    }
}

impl<M> From<GrowingEditor<M>> for View<M> {
    fn from(editor: GrowingEditor<M>) -> Self {
        Self::GrowingEditor(Box::new(editor))
    }
}

use crate::wire_out::{Wire, Writer, k};

impl<M: serde::Serialize> Wire for GrowingEditor<M> {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        self.write_fields(w);
        w.byte(b'}');
    }
}

impl<M: serde::Serialize> GrowingEditor<M> {
    pub(crate) fn write_fields(&self, w: &mut Writer<'_>) {
        w.field_str(k!("label"), &self.label);
        w.field_str(k!("value"), &self.value);
        w.field_serde(k!("on"), &self.on);
        w.field_u64(k!("minHeight"), u64::from(self.min_height));
        w.field_u64(k!("maxHeight"), u64::from(self.max_height));
        w.field_nonempty_str(k!("placeholder"), &self.placeholder);
        w.field_opt_serde(k!("submit"), self.submit.as_ref());
        w.field_opt_serde(k!("onReplace"), self.on_replace.as_ref());
        w.field_opt_serde(k!("onPasteFiles"), self.on_paste_files.as_ref());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Page;

    #[test]
    fn on_submit_rebinds_an_editor_inside_styled_content() {
        let field: View<_> = GrowingEditor::new("Message", "", 1).submit(2).into();
        let value = serde_json::to_value(field.weight(1).on_submit(3)).unwrap();
        assert_eq!(value["body"]["submit"], 3);
    }

    #[test]
    fn panel_maps_every_binding_and_decodes_utf16_edits_and_files() {
        let panel = GrowingEditor::new("Message", "", 1)
            .height(28, 12)
            .placeholder("Write")
            .submit(2)
            .on_replace(3)
            .on_paste_files(4);
        let page = Page::new("", View::text("Feed"))
            .bottom_bar(panel)
            .map(|n| n + 10);
        let wire = serde_json::to_value(page).unwrap();
        let panel = &wire["bottomBar"];
        assert_eq!(panel["kind"], "growingEditor");
        assert_eq!(panel["maxHeight"], 28);
        for (key, value) in [
            ("on", 11),
            ("submit", 12),
            ("onReplace", 13),
            ("onPasteFiles", 14),
        ] {
            assert_eq!(panel[key], value);
        }
        let edit = r#"{"start":2,"end":4,"removed":"🌱","inserted":"росток"}"#;
        assert_eq!(TextReplacement::parse(edit).unwrap().inserted, "росток");
        assert!(TextReplacement::parse(&edit.replace('4', "3")).is_err());
        assert!(PastedFile::parse("[]").is_err());
        let files = r#"[{"name":"art.png","mime":"image/png","size":5,"url":"blob:local"}]"#;
        assert_eq!(PastedFile::parse(files).unwrap()[0].size, 5);
        assert!(PastedFile::parse(&files.replace("blob:", "https:")).is_err());
    }
}

use crate::{Mark, View};
use serde::Serialize;

/// A noneditable text segment. Its action is a model message, never HTML.
/// Use [TextRun::link] for a normal web link, [TextRun::action] for an
/// app-owned destination. The last of these two bindings wins.
#[derive(Debug, Serialize)]
pub struct TextRun<M> {
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub marks: Vec<Mark>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on: Option<M>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub label: String,
}

impl<M> TextRun<M> {
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            marks: vec![],
            on: None,
            url: None,
            label: String::new(),
        }
    }

    /// Combine the document editor's bold, italic, underline, strike and
    /// highlight marks. A link requires a destination, supplied by `link`.
    pub fn mark(mut self, mark: Mark) -> Self {
        if mark != Mark::Link && !self.marks.contains(&mark) {
            self.marks.push(mark);
        }
        self
    }

    pub fn action(mut self, on: M) -> Self {
        self.url = None;
        self.on = Some(on);
        self
    }

    /// HTTP(S), mail and telephone links. Unsupported schemes stay plain text.
    pub fn link(mut self, url: impl Into<String>) -> Self {
        self.on = None;
        let url = url.into();
        self.url = crate::document::supported_link(&url).then_some(url);
        self
    }

    /// Optional accessible name for a link or action.
    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = label.into();
        self
    }

    pub(crate) fn map<N>(self, f: &mut impl FnMut(M) -> N) -> TextRun<N> {
        TextRun {
            text: self.text,
            marks: self.marks,
            on: self.on.map(f),
            url: self.url,
            label: self.label,
        }
    }
}

impl<M> View<M> {
    /// Inline formatting and independent actions, with an optional view at
    /// the trailing edge. A trailing view that cannot fit gets its own line.
    ///
    /// ```
    /// use sloy::prelude::*;
    /// let message = View::rich_text([
    ///     TextRun::new("Hello "),
    ///     TextRun::new("@Ada").mark(Mark::Bold).action("profile"),
    /// ], View::text("12:45").text_style(TextStyle::Caption));
    /// ```
    pub fn rich_text(
        runs: impl IntoIterator<Item = TextRun<M>>,
        trailing: impl Into<Option<Self>>,
    ) -> Self {
        Self::RichText {
            runs: runs.into_iter().collect(),
            trailing: trailing.into().map(Box::new),
        }
    }
}

impl<M: serde::Serialize> crate::wire_out::Wire for TextRun<M> {
    fn write_wire(&self, w: &mut crate::wire_out::Writer<'_>) {
        use crate::wire_out::k;
        w.byte(b'{');
        w.field_str(k!("text"), &self.text);
        if !self.marks.is_empty() {
            w.field_val(k!("marks"), &self.marks);
        }
        w.field_opt_serde(k!("on"), self.on.as_ref());
        w.field_opt_str(k!("url"), &self.url);
        w.field_nonempty_str(k!("label"), &self.label);
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mapping_preserves_markup_links_and_trailing_bindings() {
        let text = View::rich_text(
            [
                TextRun::new("A")
                    .mark(Mark::Bold)
                    .mark(Mark::Bold)
                    .mark(Mark::Italic),
                TextRun::new("B")
                    .link("https://example.com")
                    .action(1)
                    .label("Open"),
                TextRun::new("C").action(9).link("https://example.org"),
                TextRun::new("D").link("javascript:bad"),
            ],
            View::button("Details", 2),
        );
        let wire = serde_json::to_value(text.map(|x| x + 10)).unwrap();
        assert_eq!(
            wire["runs"][0]["marks"],
            serde_json::json!(["bold", "italic"])
        );
        assert_eq!(
            wire["runs"][1],
            serde_json::json!({"text":"B","on":11,"label":"Open"})
        );
        assert_eq!(
            wire["runs"][2],
            serde_json::json!({"text":"C","url":"https://example.org"})
        );
        assert_eq!(wire["runs"][3], serde_json::json!({"text":"D"}));
        assert_eq!(wire["trailing"]["on"], 12);
    }
}

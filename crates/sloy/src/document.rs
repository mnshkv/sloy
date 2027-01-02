//! A portable block document. The host owns native selection, composition
//! and undo. Rust owns accepted blocks and validates every replacement.
//! File bytes are addressed by ID and never encoded as JSON.
mod order;
#[cfg(feature = "extended-ui")]
use crate::View;
use crate::{Changes, Records};
use order::BlockOrder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(crate) fn supported_link(url: &str) -> bool {
    ["https://", "http://", "mailto:", "tel:"]
        .iter()
        .any(|prefix| url.starts_with(prefix))
}

wire_enum! {
    #[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub enum BlockStyle {
        Title,
        Heading,
        Subheading,
        #[default]
        Paragraph,
        Checklist,
        Bullet,
        Number,
        Quote,
        Code,
        Table,
        Attachment,
    }
}
wire_enum! {
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub enum Mark {
        Bold,
        Italic,
        Underline,
        Strike,
        Highlight,
        Link,
    }
}

/// Offsets are UTF-16 code units, matching the platform selection API.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
    pub mark: Mark,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Block {
    pub id: String,
    pub style: BlockStyle,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub spans: Vec<Span>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub checked: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub collapsed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<Attachment>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub cells: Vec<Vec<String>>,
}
impl Block {
    pub fn new(id: impl ToString, style: BlockStyle, text: impl Into<String>) -> Self {
        Self {
            id: id.to_string(),
            style,
            text: text.into(),
            ..Self::default()
        }
    }
    pub fn text(id: impl ToString, text: impl Into<String>) -> Self {
        Self::new(id, BlockStyle::Paragraph, text)
    }
    pub fn check(id: impl ToString, text: impl Into<String>, checked: bool) -> Self {
        Self {
            checked,
            ..Self::new(id, BlockStyle::Checklist, text)
        }
    }
    fn validate(&self) -> Result<(), String> {
        if self.id.is_empty() || self.id.len() > 256 {
            return Err("Invalid block ID".into());
        }
        if !self.spans.is_empty() {
            let units = self.text.encode_utf16().count();
            for span in &self.spans {
                if span.start >= span.end || span.end > units {
                    return Err("Invalid formatting range".into());
                }
                if span.mark == Mark::Link && !supported_link(&span.url) {
                    return Err("Unsupported link".into());
                }
            }
        }
        if (self.style == BlockStyle::Attachment) != self.file.is_some()
            || self.file.as_ref().is_some_and(|file| file.id.is_empty())
        {
            return Err("Invalid attachment".into());
        }
        if self.style == BlockStyle::Table {
            let width = self.cells.first().map_or(0, Vec::len);
            if width == 0 || self.cells.iter().any(|row| row.len() != width) {
                return Err("Invalid table".into());
            }
        } else if !self.cells.is_empty() {
            return Err("Unexpected table cells".into());
        }
        Ok(())
    }
}

wire_enum! {
    /// Commands run in the original button gesture, preserving text selection
    /// and browser permission to open a file picker or the native share sheet.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum EditorCommand {
        Format,
        Checklist,
        Attach,
        Draw,
        Table,
        Share,
        Find,
        Undo,
        Redo,
        Done,
        Bold,
        Italic,
        Underline,
        Strike,
        Highlight,
        Paragraph,
        Heading,
        Bullet,
        Number,
        Quote,
        Code,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DocumentRecord {
    Order(Vec<String>),
    Chunks(Vec<String>),
    Block(Block),
}

#[derive(Debug, Deserialize)]
struct Edit {
    at: usize,
    remove: Vec<String>,
    insert: Vec<Block>,
    time: u64,
}

/// Result of an accepted edit. The block order changes only for structural edits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DocumentChange {
    pub at: usize,
    pub inserted: usize,
    pub removed: usize,
    pub structural: bool,
    pub style_changed: bool,
    pub time: u64,
}

#[derive(Debug, Clone)]
pub struct Document {
    // Rendering takes an immutable snapshot without copying every string.
    // Once the frame is serialized the document is the sole owner again.
    blocks: Arc<Vec<Block>>,
    ids: HashSet<String>,
    order: BlockOrder,
}
impl Default for Document {
    fn default() -> Self {
        Self::new([Block::text(1, "")]).unwrap()
    }
}
impl Document {
    pub fn new(blocks: impl IntoIterator<Item = Block>) -> Result<Self, String> {
        let blocks: Vec<_> = blocks.into_iter().collect();
        let mut ids = HashSet::with_capacity(blocks.len());
        if blocks.is_empty() {
            return Err("A document needs at least one block".into());
        }
        for block in &blocks {
            block.validate()?;
            if !ids.insert(block.id.clone()) {
                return Err("Duplicate block ID".into());
            }
        }
        Ok(Self {
            order: BlockOrder::new(&blocks),
            blocks: Arc::new(blocks),
            ids,
        })
    }
    pub fn blocks(&self) -> &[Block] {
        &self.blocks
    }
    /// Empty text and formatting alone do not turn a draft into a document.
    /// An attachment or a table always counts as content.
    pub fn is_blank(&self) -> bool {
        self.blocks
            .iter()
            .all(|b| b.text.trim().is_empty() && b.file.is_none() && b.cells.is_empty())
    }
    pub fn text(&self) -> String {
        self.blocks
            .iter()
            .map(|block| match block.style {
                BlockStyle::Checklist => {
                    format!("[{}] {}", if block.checked { "x" } else { " " }, block.text)
                }
                BlockStyle::Attachment => block
                    .file
                    .as_ref()
                    .map(|f| f.name.clone())
                    .unwrap_or_default(),
                BlockStyle::Table => block
                    .cells
                    .iter()
                    .map(|row| row.join("\t"))
                    .collect::<Vec<_>>()
                    .join("\n"),
                _ => block.text.clone(),
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
    pub fn files(&self) -> Vec<String> {
        self.blocks
            .iter()
            .filter_map(|b| b.file.as_ref().map(|file| file.id.clone()))
            .collect()
    }
    pub fn restore(mut rows: Records<DocumentRecord>) -> Result<Self, String> {
        let (layout, order) = BlockOrder::read(&mut rows)?;
        if order.is_empty() || order.len() != rows.len() {
            return Err("Inconsistent block count".into());
        }
        // Borrow the IDs while placing each block in its final position.
        // A second hash table full of owned blocks would double peak memory.
        let mut positions: HashMap<_, _> = order
            .iter()
            .enumerate()
            .map(|(i, id)| (id.as_str(), i))
            .collect();
        let mut blocks = Vec::with_capacity(order.len());
        blocks.resize_with(order.len(), Block::default);
        for (key, record) in rows {
            let DocumentRecord::Block(block) = record else {
                return Err("Unexpected document row".into());
            };
            if key.strip_prefix("b/") != Some(block.id.as_str()) {
                return Err("Invalid block key".into());
            }
            block.validate()?;
            let index = positions
                .remove(block.id.as_str())
                .ok_or("Duplicate or unexpected block")?;
            blocks[index] = block;
        }
        // Removing one unique ID per row also rules out duplicate IDs in order.
        Ok(Self {
            blocks: Arc::new(blocks),
            ids: order.into_iter().collect(),
            order: layout,
        })
    }

    /// Write a new document to an empty collection once. Use apply_stored for edits.
    pub fn save<R>(
        &self,
        scope: &str,
        writes: &mut Changes<R>,
        wrap: impl Fn(DocumentRecord) -> R,
    ) {
        self.order.save(&self.blocks, scope, writes, &wrap);
        for block in self.blocks.iter() {
            writes.put_in(
                scope,
                format!("b/{}", block.id),
                wrap(DocumentRecord::Block(block.clone())),
            );
        }
    }
    fn replace(&mut self, payload: &str) -> Result<(DocumentChange, Vec<String>), String> {
        let Edit {
            at,
            remove,
            insert,
            time,
        } = crate::from_json(payload)?;
        let end = at.checked_add(remove.len()).ok_or("Invalid edit")?;
        let before = self.blocks.get(at..end).ok_or("Invalid edit range")?;
        if !before.iter().map(|b| &b.id).eq(remove.iter()) {
            return Err("Stale document edit".into());
        }
        if insert.is_empty() && remove.len() == self.blocks.len() {
            return Err("Cannot remove last block".into());
        }
        let structural = !insert.iter().map(|b| &b.id).eq(remove.iter());
        // Ordinary typing replaces a single block in place. No order traversal.
        for block in &insert {
            block.validate()?;
        }
        if structural {
            let old: HashSet<_> = remove.iter().collect();
            let mut seen = HashSet::new();
            for b in &insert {
                if !seen.insert(&b.id) || (self.ids.contains(&b.id) && !old.contains(&b.id)) {
                    return Err("Duplicate block ID".into());
                }
            }
            for id in &remove {
                self.ids.remove(id);
            }
            for block in &insert {
                self.ids.insert(block.id.clone());
            }
        }
        let receipt = DocumentChange {
            at,
            inserted: insert.len(),
            removed: remove.len(),
            structural,
            style_changed: !before
                .iter()
                .map(|b| b.style)
                .eq(insert.iter().map(|b| b.style)),
            time,
        };
        if !structural {
            for (place, block) in Arc::make_mut(&mut self.blocks)[at..end]
                .iter_mut()
                .zip(insert)
            {
                *place = block;
            }
        } else {
            Arc::make_mut(&mut self.blocks).splice(at..end, insert);
        }
        Ok((receipt, remove))
    }
    pub fn apply(&mut self, payload: &str) -> Result<DocumentChange, String> {
        let (receipt, _) = self.replace(payload)?;
        if receipt.structural {
            self.order = BlockOrder::new(&self.blocks);
        }
        Ok(receipt)
    }
    /// Apply a delta and enqueue only changed records. Validation completes
    /// before any state is modified. The enclosing transaction can also save
    /// a title, preview or other metadata alongside the content.
    pub fn apply_stored<R>(
        &mut self,
        payload: &str,
        scope: &str,
        writes: &mut Changes<R>,
        wrap: impl Fn(DocumentRecord) -> R,
    ) -> Result<DocumentChange, String> {
        let (change, remove) = self.replace(payload)?;
        if change.structural {
            self.order
                .splice(&self.blocks, change, scope, writes, &wrap);
            for id in remove {
                if !self.ids.contains(&id) {
                    writes.remove_in(scope, format!("b/{id}"));
                }
            }
        }
        for block in &self.blocks[change.at..change.at + change.inserted] {
            writes.put_in(
                scope,
                format!("b/{}", block.id),
                wrap(DocumentRecord::Block(block.clone())),
            );
        }
        Ok(change)
    }
}

#[cfg(feature = "extended-ui")]
impl<M> View<M> {
    /// Mount one editor per page. Keep it in a retained view keyed by the
    /// document session. Send a new session for external replacements.
    pub fn document_editor(
        collection: impl Into<String>,
        label: impl Into<String>,
        document: &Document,
        on: M,
    ) -> Self {
        Self::DocumentEditor {
            collection: collection.into(),
            label: label.into(),
            blocks: document.blocks.clone(),
            autofocus: false,
            read_only: false,
            on,
        }
    }
    /// Focus a newly mounted editor only, without stealing the caret on redraw.
    pub fn focus_editor(mut self) -> Self {
        if let Some(Self::DocumentEditor { autofocus, .. }) = self.control_mut() {
            *autofocus = true
        }
        self
    }
    /// Display the same document for selection, copying and sharing, with
    /// modification disabled. Also reject edits in your model's handler.
    pub fn read_only_editor(mut self, enabled: bool) -> Self {
        if let Some(Self::DocumentEditor { read_only, .. }) = self.control_mut() {
            *read_only = enabled
        }
        self
    }
}

use crate::wire_out::{Wire, Writer, k};

impl Wire for Span {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_u64(k!("start"), self.start as u64);
        w.field_u64(k!("end"), self.end as u64);
        w.field_val(k!("mark"), &self.mark);
        w.field_nonempty_str(k!("url"), &self.url);
        w.byte(b'}');
    }
}

impl Wire for Attachment {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_str(k!("name"), &self.name);
        w.field_str(k!("mime"), &self.mime);
        w.field_u64(k!("size"), self.size);
        w.byte(b'}');
    }
}

impl Wire for Block {
    fn write_wire(&self, w: &mut Writer<'_>) {
        w.byte(b'{');
        w.field_str(k!("id"), &self.id);
        w.field_val(k!("style"), &self.style);
        w.field_str(k!("text"), &self.text);
        if !self.spans.is_empty() {
            w.field_val(k!("spans"), &self.spans);
        }
        w.field_true(k!("checked"), self.checked);
        w.field_true(k!("collapsed"), self.collapsed);
        w.field_opt_val(k!("file"), self.file.as_ref());
        if !self.cells.is_empty() {
            w.field_val(k!("cells"), &self.cells);
        }
        w.byte(b'}');
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};
    use std::convert::identity;

    #[test]
    fn editing_one_paragraph_writes_one_record_even_in_a_long_document() {
        let mut doc = Document::new((0..100_000).map(|n| Block::text(n, "Hello"))).unwrap();
        let mut batch = Changes::default();
        let receipt=doc.apply_stored(r#"{"at":90000,"remove":["90000"],"insert":[{"id":"90000","text":"Hello 🙂","spans":[{"mark":"bold","start":6,"end":8}]}],"time":12}"#,"example",&mut batch,identity).unwrap();
        assert!(!receipt.structural);
        assert_eq!(doc.blocks()[90_000].text, "Hello 🙂");
        let writes = to_value(batch).unwrap();
        assert_eq!(writes["writes"].as_array().unwrap().len(), 1);
        assert_eq!(writes["writes"][0]["put"][1], "b/90000");
        assert!(writes.to_string().len() < 256);
    }

    #[test]
    fn structural_edits_and_out_of_order_records_round_trip() {
        let mut doc = Document::new([Block::text(1, "one"), Block::text(2, "two")]).unwrap();
        let mut batch = Changes::default();
        doc.apply_stored(r#"{"at":1,"remove":["2"],"insert":[{"id":"3","style":"checklist","checked":true,"text":"done"}],"time":10}"#,"d",&mut batch,identity).unwrap();
        let ops = to_value(batch).unwrap();
        assert_eq!(ops["writes"][1], json!({"remove":["d","b/2"]}));
        let rows = vec![
            ("b/3".into(), DocumentRecord::Block(doc.blocks()[1].clone())),
            (
                "order".into(),
                DocumentRecord::Order(vec!["1".into(), "3".into()]),
            ),
            ("b/1".into(), DocumentRecord::Block(doc.blocks()[0].clone())),
        ];
        let restored = Document::restore(rows).unwrap();
        assert_eq!(restored.text(), "one\n[x] done");
        #[cfg(feature = "extended-ui")]
        {
            let view = View::document_editor("d", "Body", &doc, 0)
                .focus_editor()
                .map(|v| v + 1);
            let value = to_value(view).unwrap();
            assert_eq!(value["autofocus"], true);
            assert_eq!(value["on"], 1);
        }
    }

    #[test]
    #[cfg(feature = "extended-ui")]
    fn rendering_shares_the_blocks_and_preserves_existing_frames_across_edits() {
        let mut doc = Document::new([Block::text(1, "original")]).unwrap();
        let view = View::document_editor("d", "Body", &doc, 0);
        let View::DocumentEditor { blocks, .. } = view else {
            panic!()
        };
        assert!(Arc::ptr_eq(&blocks, &doc.blocks));
        doc.apply(r#"{"at":0,"remove":["1"],"insert":[{"id":"1","text":"update"}],"time":20}"#)
            .unwrap();
        assert_eq!(doc.blocks()[0].text, "update");
        assert_eq!(blocks[0].text, "original");
    }

    #[test]
    fn restore_requires_a_bijection_of_valid_keys_and_ordered_blocks() {
        let row = |key: &str, id: &str| (key.into(), DocumentRecord::Block(Block::text(id, "ok")));
        let order = |second: &str| {
            (
                "order".into(),
                DocumentRecord::Order(vec!["1".into(), second.into()]),
            )
        };
        for rows in [
            vec![order("2"), row("b/1", "1"), row("b/1", "1")],
            vec![order("1"), row("b/1", "1"), row("b/2", "2")],
            vec![order("2"), row("b/1", "1"), row("b/1", "2")],
            vec![order("2"), row("b/1", "1"), order("2")],
            vec![
                order("2"),
                row("b/1", "1"),
                row("b/2", "2"),
                row("b/3", "3"),
            ],
        ] {
            assert!(Document::restore(rows).is_err());
        }
    }

    #[test]
    fn stale_edits_corrupt_references_and_script_urls_are_rejected_atomically() {
        let mut doc = Document::new([Block::text(1, "one"), Block::text(2, "two")]).unwrap();
        let mut writes = Changes::default();
        for edit in [
            json!({"at":1,"remove":["bad"],"insert":[],"time":1}),
            json!({"at":1,"remove":["2"],"insert":[{"id":"1"}],"time":1}),
            json!({"at":0,"remove":["1","2"],"insert":[],"time":1}),
            json!({"at":0,"remove":[],"insert":[{"id":"3","style":"table","cells":[["1"],[]]}],"time":1}),
            json!({"at":0,"remove":[],"insert":[{"id":"3","text":"text","spans":[{"mark":"link","start":0,"end":4,"url":"javascript:foo"}]}],"time":1}),
        ] {
            assert!(
                doc.apply_stored(&edit.to_string(), "d", &mut writes, identity)
                    .is_err()
            );
            assert_eq!(doc.text(), "one\ntwo");
            assert!(writes.is_empty());
        }
        assert!(
            Document::restore(vec![(
                "order".into(),
                DocumentRecord::Order(vec!["missing".into()])
            )])
            .is_err()
        );
    }
}

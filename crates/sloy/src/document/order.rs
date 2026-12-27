//! Short documents use a single order record. In long documents the first
//! block ID is the stable key of each variable-length run. Typing changes
//! no order records. A paragraph break usually changes just one run.
use super::{Block, Changes, DocumentChange, DocumentRecord, Records};
use std::collections::HashMap;

const RUN: usize = 128;
const MAX: usize = RUN * 2;

#[derive(Debug, Clone)]
struct Run {
    key: String,
    len: usize,
}

#[derive(Debug, Clone, Default)]
pub(super) struct BlockOrder(Vec<Run>);

fn runs(blocks: &[Block]) -> Vec<Run> {
    let count = if blocks.len() <= MAX {
        1
    } else {
        blocks.len().div_ceil(RUN)
    };
    // Balance the last run, leaving room for more typing in every run.
    blocks
        .chunks(blocks.len().div_ceil(count))
        .map(|part| Run {
            key: part[0].id.clone(),
            len: part.len(),
        })
        .collect()
}

fn ids(blocks: &[Block]) -> DocumentRecord {
    DocumentRecord::Order(blocks.iter().map(|block| block.id.clone()).collect())
}

impl BlockOrder {
    pub(super) fn new(blocks: &[Block]) -> Self {
        if blocks.len() <= MAX {
            Self::default()
        } else {
            Self(runs(blocks))
        }
    }

    /// Consume the order records, leaving only block rows for validation.
    /// A long document saved as a single list migrates on its first splice.
    pub(super) fn read(rows: &mut Records<DocumentRecord>) -> Result<(Self, Vec<String>), String> {
        let index = rows
            .iter()
            .position(|(key, _)| key == "order")
            .ok_or("Missing block order")?;
        let (_, root) = rows.swap_remove(index);
        let heads = match root {
            DocumentRecord::Order(flat) => return Ok((Self::default(), flat)),
            DocumentRecord::Chunks(keys) if !keys.is_empty() => keys,
            _ => return Err("Invalid block order".into()),
        };
        let mut segments = HashMap::new();
        let mut i = 0;
        while i < rows.len() {
            if !rows[i].0.starts_with("o/") {
                i += 1;
                continue;
            }
            let (key, DocumentRecord::Order(chunk)) = rows.swap_remove(i) else {
                return Err("Invalid order chunk".into());
            };
            if chunk.is_empty()
                || chunk.len() > MAX
                || key[2..] != chunk[0]
                || segments.insert(key, chunk).is_some()
            {
                return Err("Invalid order chunk".into());
            }
        }
        if segments.len() != heads.len() {
            return Err("Inconsistent order chunks".into());
        }
        let mut order = Vec::with_capacity(rows.len());
        let mut parts = Vec::with_capacity(heads.len());
        for key in heads {
            let chunk = segments
                .remove(&format!("o/{key}"))
                .ok_or("Missing order chunk")?;
            parts.push(Run {
                key,
                len: chunk.len(),
            });
            order.extend(chunk);
        }
        Ok((Self(parts), order))
    }

    fn header(&self) -> DocumentRecord {
        DocumentRecord::Chunks(self.0.iter().map(|r| r.key.clone()).collect())
    }

    pub(super) fn save<R>(
        &self,
        blocks: &[Block],
        scope: &str,
        writes: &mut Changes<R>,
        wrap: &impl Fn(DocumentRecord) -> R,
    ) {
        if self.0.is_empty() {
            writes.put_in(scope, "order", wrap(ids(blocks)));
            return;
        }
        writes.put_in(scope, "order", wrap(self.header()));
        let mut start = 0;
        for run in &self.0 {
            let end = start + run.len;
            writes.put_in(
                scope,
                format!("o/{}", run.key),
                wrap(ids(&blocks[start..end])),
            );
            start = end;
        }
    }

    pub(super) fn splice<R>(
        &mut self,
        blocks: &[Block],
        change: DocumentChange,
        scope: &str,
        writes: &mut Changes<R>,
        wrap: &impl Fn(DocumentRecord) -> R,
    ) {
        if self.0.is_empty() || blocks.len() <= RUN {
            for run in self.0.drain(..) {
                writes.remove_in(scope, format!("o/{}", run.key));
            }
            *self = Self::new(blocks);
            self.save(blocks, scope, writes, wrap);
            return;
        }
        // Locate the old range from run lengths, without traversing the blocks.
        let mut first = 0;
        let mut start = 0;
        while first + 1 < self.0.len() && start + self.0[first].len <= change.at {
            start += self.0[first].len;
            first += 1;
        }
        let mut last = first;
        let mut end = start + self.0[first].len;
        while end < change.at + change.removed {
            last += 1;
            end += self.0[last].len;
        }
        end = end - change.removed + change.inserted;
        if end - start < RUN / 2 {
            if last + 1 < self.0.len() {
                last += 1;
                end += self.0[last].len;
            } else if first > 0 {
                first -= 1;
                start -= self.0[first].len;
            }
        }
        let replacement = runs(&blocks[start..end]);
        let changed = !self.0[first..=last]
            .iter()
            .map(|r| &r.key)
            .eq(replacement.iter().map(|r| &r.key));
        let count = replacement.len();
        for run in self.0.splice(first..=last, replacement) {
            if changed {
                writes.remove_in(scope, format!("o/{}", run.key));
            }
        }
        if changed {
            writes.put_in(scope, "order", wrap(self.header()));
        }
        for run in &self.0[first..first + count] {
            let next = start + run.len;
            writes.put_in(
                scope,
                format!("o/{}", run.key),
                wrap(ids(&blocks[start..next])),
            );
            start = next;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Document;
    use serde_json::{from_value, json, to_value};
    use std::{collections::BTreeMap, convert::identity};

    type Db = BTreeMap<String, DocumentRecord>;
    fn commit(db: &mut Db, writes: Changes<DocumentRecord>) {
        for op in to_value(writes).unwrap()["writes"].as_array().unwrap() {
            if let Some(put) = op.get("put") {
                db.insert(
                    put[1].as_str().unwrap().into(),
                    from_value(put[2].clone()).unwrap(),
                );
            } else {
                db.remove(op["remove"][1].as_str().unwrap());
            }
        }
    }
    fn restore(db: &Db) -> Result<Document, String> {
        Document::restore(db.clone().into_iter().rev().collect())
    }

    #[test]
    fn edits_round_trip_across_run_boundaries_splits_and_joins() {
        let mut doc = Document::new((0..900).map(|id| Block::text(id, "paragraph"))).unwrap();
        let mut rows = Db::new();
        let mut writes = Changes::default();
        doc.save("test", &mut writes, identity);
        commit(&mut rows, writes);
        assert_eq!(doc.blocks(), restore(&rows).unwrap().blocks());
        let mut seed = 42_u32;
        let mut random = |limit| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed as usize % limit
        };
        for step in 0..200 {
            let count = doc.blocks().len();
            let (at, remove, add) = match step {
                0 => (0, 0, 1),
                1 => (count, 0, 1),
                2 => (127, 450, 500),
                3 => (1, count - 2, 0),
                4 => (0, 2, 800),
                _ => {
                    let at = random(count + 1);
                    (at, random(40).min(count - at), random(40) + 1)
                }
            };
            let input = json!({
                "at": at, "time": step,
                "remove": doc.blocks()[at..at+remove].iter().map(|b| &b.id).collect::<Vec<_>>(),
                "insert": (0..add).map(|i|Block::text(format!("{step}.{i}"), "new")).collect::<Vec<_>>(),
            });
            let mut writes = Changes::default();
            doc.apply_stored(&input.to_string(), "test", &mut writes, identity)
                .unwrap();
            commit(&mut rows, writes);
            let restored = restore(&rows).unwrap();
            assert_eq!(doc.blocks(), restored.blocks());
            if step % 13 == 0 {
                doc = restored;
            }
        }
    }

    #[test]
    fn old_flat_order_migrates_once_and_corrupt_runs_are_rejected() {
        let mut db = Db::new();
        let blocks = (0..1000)
            .map(|id| Block::text(id, "line"))
            .collect::<Vec<_>>();
        db.insert("order".into(), ids(&blocks));
        for block in blocks {
            db.insert(format!("b/{}", block.id), DocumentRecord::Block(block));
        }
        let mut doc = restore(&db).unwrap();
        for i in 0..2 {
            let mut writes = Changes::default();
            let input =
                json!({"at": 500,"remove":[],"insert":[Block::text(1000+i, "new")], "time": i});
            doc.apply_stored(&input.to_string(), "test", &mut writes, identity)
                .unwrap();
            if i == 1 {
                let patch = to_value(&writes).unwrap();
                assert_eq!(patch["writes"].as_array().unwrap().len(), 2);
                assert!(patch.to_string().len() < 1500);
            }
            commit(&mut db, writes);
            assert_eq!(doc.blocks(), restore(&db).unwrap().blocks());
        }
        let DocumentRecord::Chunks(keys) = db.get("order").unwrap() else {
            panic!()
        };
        let first = format!("o/{}", keys.first().unwrap());
        db.insert(first.clone(), DocumentRecord::Order(vec!["unknown".into()]));
        assert!(restore(&db).is_err());
        db.remove(&first);
        assert!(restore(&db).is_err());
    }
}

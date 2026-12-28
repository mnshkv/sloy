use super::*;
use std::fmt::Write;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Batch {
    pub total: usize,
    pub offset: usize,
    pub revision: u32,
    pub(super) items: Vec<Product>,
}

impl Batch {
    pub fn valid(&self, offset: usize, query: &str) -> bool {
        let query = query.to_lowercase();
        self.offset == offset
            && self.revision > 0
            && self.total <= MAX_ITEMS
            && self.items.len() == self.total.saturating_sub(offset).min(LIMIT)
            && self.items.windows(2).all(|pair| pair[0].id < pair[1].id)
            && self.items.iter().all(|item| {
                item.valid() && (query.is_empty() || item.title.to_lowercase().contains(&query))
            })
    }
}

// ListRange intentionally hides its indices. Decode the same already-validated
// event for page scheduling, including the host's optional distant focus row.
#[derive(Deserialize)]
struct Bounds {
    start: usize,
    end: usize,
    focus: Option<usize>,
}

impl Default for Bounds {
    fn default() -> Self {
        Self {
            start: 0,
            end: 32,
            focus: None,
        }
    }
}

#[derive(Copy, Clone, Debug)]
pub struct PageRequest {
    pub generation: u64,
    pub sequence: u64,
    pub offset: usize,
}

#[derive(Default)]
pub(super) struct Feed {
    pub query: String,
    pub generation: u64,
    pub row_version: u64,
    pub revision: u32,
    pub total: Option<usize>,
    pub range: ListRange,
    bounds: Bounds,
    // The one durable, unfiltered page survives a search or a distant scroll.
    pub first: Option<Batch>,
    pub pages: BTreeMap<usize, Batch>,
    pub pending: BTreeMap<usize, u64>,
    pub failed: BTreeMap<usize, HttpError>,
    sequence: u64,
}

fn encode(text: &str) -> String {
    let mut result = String::new();
    for byte in text.bytes() {
        match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                result.push(byte as char)
            }
            _ => write!(result, "%{byte:02X}").unwrap(),
        }
    }
    result
}

fn key(offset: usize) -> String {
    format!("page/{offset}")
}
fn page(index: usize) -> usize {
    index / LIMIT * LIMIT
}

impl Feed {
    pub fn set_window(&mut self, payload: &str) -> AppResult {
        let range = ListRange::parse(payload)?;
        self.bounds = serde_json::from_str(payload).map_err(|_| "Неверный диапазон списка")?;
        self.range = range;
        Ok(())
    }

    pub fn visible(&self) -> impl Iterator<Item = usize> {
        let total = self.total.unwrap_or_default();
        let size = self.bounds.end - self.bounds.start;
        let start = self.bounds.start.min(total.saturating_sub(size));
        let indices = start..(start + size).min(total);
        let focus = self
            .bounds
            .focus
            .filter(|index| *index < total && !indices.contains(index));
        indices.chain(focus)
    }

    fn offsets(&self) -> BTreeSet<usize> {
        if self.total.unwrap_or_default() == 0 {
            return BTreeSet::from([0]);
        }
        self.visible().map(page).collect()
    }

    pub fn batch(&self, offset: usize) -> Option<&Batch> {
        if offset == 0 && self.query.is_empty() {
            self.first
                .as_ref()
                .filter(|batch| batch.revision == self.revision)
        } else {
            self.pages.get(&offset)
        }
    }

    pub fn item(&self, index: usize) -> Option<&Product> {
        self.batch(page(index))?.items.get(index % LIMIT)
    }

    pub fn product(&self, id: u32) -> Option<&Product> {
        self.visible()
            .filter_map(|index| self.item(index))
            .find(|item| item.id == id)
    }

    pub fn cancel(&mut self, cx: &mut Context<Model>) {
        for offset in self.pending.keys() {
            cx.cancel(key(*offset));
        }
        self.pending.clear();
    }

    pub fn reset(&mut self, query: &str, cx: &mut Context<Model>) {
        self.cancel(cx);
        self.generation += 1;
        self.row_version += 1;
        self.query = query.to_owned();
        self.range = ListRange::default();
        self.bounds = Bounds::default();
        self.failed.clear();
        self.pages.clear();
        let saved = self.first.as_ref().filter(|_| query.is_empty());
        self.revision = saved.map_or(0, |batch| batch.revision);
        self.total = saved.map(|batch| batch.total);
    }

    fn request(&mut self, offset: usize, cx: &mut Context<Model>) {
        if !cx.environment().online || self.pending.contains_key(&offset) {
            return;
        }
        self.sequence += 1;
        let ticket = PageRequest {
            generation: self.generation,
            offset,
            sequence: self.sequence,
        };
        self.pending.insert(offset, ticket.sequence);
        let url = format!(
            "/api/items?q={}&offset={offset}&limit={LIMIT}",
            encode(&self.query)
        );
        cx.request_json(
            key(offset),
            Request::get(url).timeout(Duration::from_secs(8)),
            move |response| Action::Page(ticket, response),
        );
    }

    pub fn refresh(&mut self, cx: &mut Context<Model>) {
        self.failed.clear();
        for offset in self.offsets() {
            self.request(offset, cx);
        }
    }

    pub fn sync(&mut self, cx: &mut Context<Model>) {
        // ListRange already includes overscan. Keep one neighbor on either
        // side for reversals, but never fetch it until the host asks for it.
        let wanted = self.offsets();
        let keep = |offset: usize| {
            wanted
                .iter()
                .any(|source| offset.abs_diff(*source) <= LIMIT)
        };
        self.pages.retain(|offset, _| keep(*offset));
        self.failed.retain(|offset, _| wanted.contains(offset));
        self.pending.retain(|offset, _| {
            if keep(*offset) || (*offset == 0 && self.query.is_empty()) {
                return true;
            }
            cx.cancel(key(*offset));
            false
        });
        if self.total == Some(0) {
            return;
        }
        for offset in wanted {
            if self.batch(offset).is_none() && !self.failed.contains_key(&offset) {
                self.request(offset, cx);
            }
        }
    }

    fn valid(&self, batch: &Batch, offset: usize) -> bool {
        if !batch.valid(offset, &self.query) || batch.revision < self.revision {
            return false;
        }
        if batch.revision != self.revision {
            return true;
        }
        if self.total != Some(batch.total) {
            return false;
        }
        // Prevent duplicate row keys across pages, even for a gapped search.
        self.pages.values().chain(self.batch(0)).all(|other| {
            if other.offset == offset {
                return true;
            }
            let (before, after) = if other.offset < offset {
                (other, batch)
            } else {
                (batch, other)
            };
            before
                .items
                .last()
                .zip(after.items.first())
                .is_none_or(|(left, right)| left.id < right.id)
        })
    }

    pub fn receive(
        &mut self,
        ticket: PageRequest,
        result: Result<Batch, HttpError>,
        cx: &mut Context<Model>,
    ) {
        let offset = ticket.offset;
        if ticket.generation != self.generation
            || self.pending.get(&offset) != Some(&ticket.sequence)
        {
            cx.preserve_scene();
            return;
        }
        self.pending.remove(&offset);
        let batch = match result {
            Ok(batch) if self.valid(&batch, offset) => batch,
            result => {
                self.failed
                    .insert(offset, result.err().unwrap_or(HttpError::InvalidJson));
                return;
            }
        };
        // Repaint even a corrected local copy with the same server revision.
        if batch.revision != self.revision || self.batch(offset).is_some_and(|old| old != &batch) {
            self.row_version += 1;
        }
        if batch.revision != self.revision {
            // No frame combines offsets from two different server revisions.
            self.cancel(cx);
            self.pages.clear();
            self.failed.clear();
            self.revision = batch.revision;
            self.total = Some(batch.total);
        }
        self.failed.remove(&offset);
        if self.query.is_empty() && offset == 0 {
            if self.first.as_ref() != Some(&batch) {
                cx.records.put("first", Record::First(batch.clone()));
                self.first = Some(batch);
            }
        } else {
            self.pages.insert(offset, batch);
        }
        self.sync(cx);
    }
}

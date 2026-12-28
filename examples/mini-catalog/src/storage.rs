use super::*;

const RECENT: usize = 20;
const GROUP: u32 = 100;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Record {
    First(Batch),
    Recent(Vec<u32>),
    Favorite(u32),
    Detail(Detail),
}

#[derive(PartialEq, Eq)]
pub(super) enum ReadStage {
    Favorites,
    Detail,
    Complete,
}

enum Source {
    Favorites(u32),
    Detail(u32),
}

impl Source {
    fn name(&self) -> String {
        match self {
            Self::Favorites(group) => format!("favorites/{group}"),
            Self::Detail(id) => format!("details/{id}"),
        }
    }
}

fn group(id: u32) -> u32 {
    (id - 1) / GROUP
}

struct Reading {
    route: u64,
    generation: u64,
    source: Source,
}

#[derive(Default)]
pub(super) struct Cache {
    pub recent: Vec<u32>,
    pub groups: BTreeMap<u32, BTreeSet<u32>>,
    reading: Option<Reading>,
}

impl Cache {
    fn touch(&mut self, id: u32, cx: &mut Context<Model>) {
        if self.recent.first() == Some(&id) {
            return;
        }
        self.recent.retain(|old| *old != id);
        self.recent.insert(0, id);
        if self.recent.len() > RECENT
            && let Some(old) = self.recent.pop()
        {
            cx.records.remove_in(Source::Detail(old).name(), old);
        }
        cx.records
            .put("recent", Record::Recent(self.recent.clone()));
    }

    pub fn save(&mut self, detail: &Detail, cx: &mut Context<Model>) {
        let id = detail.product.id;
        cx.records.put_in(
            Source::Detail(id).name(),
            id,
            Record::Detail(detail.clone()),
        );
        self.touch(id, cx);
    }

    pub fn remove(&mut self, id: u32, cx: &mut Context<Model>) {
        if self.recent.contains(&id) {
            self.recent.retain(|old| *old != id);
            cx.records.remove_in(Source::Detail(id).name(), id);
            cx.records
                .put("recent", Record::Recent(self.recent.clone()));
        }
    }

    pub fn favorite(&self, id: u32) -> Option<bool> {
        self.groups.get(&group(id)).map(|ids| ids.contains(&id))
    }
}

impl Model {
    pub fn restore(&mut self, rows: Records<Record>) {
        for (key, value) in rows {
            match (key.as_str(), value) {
                ("first", Record::First(batch)) if batch.valid(0, "") => {
                    self.feed.revision = batch.revision;
                    self.feed.total = Some(batch.total);
                    self.feed.first = Some(batch);
                }
                ("recent", Record::Recent(ids))
                    if ids.len() <= RECENT
                        && ids.iter().all(|id| (1..=MAX_ITEMS as u32).contains(id))
                        && ids.iter().collect::<BTreeSet<_>>().len() == ids.len() =>
                {
                    self.cache.recent = ids
                }
                _ => (),
            }
        }
    }

    pub fn toggle(&mut self, id: u32, cx: &mut Context<Self>) {
        let allowed = match &self.card {
            Some(card) => {
                card.id == id
                    && card.stage != ReadStage::Favorites
                    && card.failure != Some(HttpError::Status(404))
            }
            None => self.feed.product(id).is_some(),
        };
        if !allowed {
            cx.preserve_scene();
            return;
        }
        let group = group(id);
        let Some(saved) = self.cache.groups.get_mut(&group) else {
            cx.preserve_scene();
            return;
        };
        let collection = Source::Favorites(group).name();
        if saved.remove(&id) {
            cx.records.remove_in(collection, id);
        } else {
            saved.insert(id);
            cx.records.put_in(collection, id, Record::Favorite(id));
        }
    }

    fn needed_groups(&self) -> BTreeSet<u32> {
        self.feed
            .visible()
            .filter_map(|index| self.feed.item(index))
            .map(|item| group(item.id))
            .collect()
    }

    pub fn read_next(&mut self, cx: &mut Context<Self>) {
        let visible = self.needed_groups();
        let card_group = self.card.as_ref().map(|card| group(card.id));
        self.cache
            .groups
            .retain(|id, _| visible.contains(id) || Some(*id) == card_group);
        // Changes::load holds a single collection and its callback has no ID.
        // Finish even an obsolete read before issuing another with the same
        // collection name (e.g. A -> B in a single favorites group).
        if self.cache.reading.is_some() {
            return;
        }
        let source = if let Some(card) = &self.card {
            match card.stage {
                ReadStage::Favorites => Source::Favorites(group(card.id)),
                ReadStage::Detail => Source::Detail(card.id),
                ReadStage::Complete => return,
            }
        } else {
            let Some(id) = visible
                .into_iter()
                .find(|id| !self.cache.groups.contains_key(id))
            else {
                return;
            };
            Source::Favorites(id)
        };
        cx.records.load(source.name());
        self.cache.reading = Some(Reading {
            route: self.route,
            generation: self.feed.generation,
            source,
        });
    }

    pub fn receive_records(&mut self, name: String, rows: Records<Record>, cx: &mut Context<Self>) {
        let Some(read) = self.cache.reading.as_ref() else {
            cx.preserve_scene();
            return;
        };
        if read.source.name() != name {
            cx.preserve_scene();
            return;
        }
        let read = self.cache.reading.take().unwrap();
        if read.route != self.route
            || (self.card.is_none() && read.generation != self.feed.generation)
        {
            cx.preserve_scene();
            self.read_next(cx);
            return;
        }

        match read.source {
            Source::Favorites(group_id) => {
                let valid_owner = match &self.card {
                    Some(card) => card.stage == ReadStage::Favorites && group(card.id) == group_id,
                    None => self.needed_groups().contains(&group_id),
                };
                if valid_owner {
                    let mut saved = BTreeSet::new();
                    for (key, value) in rows {
                        if let Record::Favorite(id) = value
                            && (1..=MAX_ITEMS as u32).contains(&id)
                            && group(id) == group_id
                            && key == id.to_string()
                        {
                            saved.insert(id);
                        }
                    }
                    self.cache.groups.insert(group_id, saved);
                    if let Some(card) = &mut self.card {
                        card.stage = ReadStage::Detail;
                    }
                }
            }
            Source::Detail(id) => {
                if let Some(card) = &mut self.card
                    && card.id == id
                    && card.stage == ReadStage::Detail
                {
                    card.stage = ReadStage::Complete;
                    // The parallel HTTP request may have already delivered
                    // fresh content or a definitive tombstone for this route.
                    if card.detail.is_none() && card.failure != Some(HttpError::Status(404)) {
                        for (key, value) in rows {
                            if let Record::Detail(detail) = value
                                && key == id.to_string()
                                && detail.valid(id)
                            {
                                card.detail = Some(detail);
                                self.cache.touch(id, cx);
                                break;
                            }
                        }
                    }
                }
            }
        }
        self.read_next(cx);
    }
}

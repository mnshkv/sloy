//! The authoritative library index. Large documents and blobs live in the host,
//! and never cross the bridge on a selection, a keystroke in search, or a swipe.
mod math;
use serde::{Deserialize, Serialize};
use sloy::{App, Navigation, Section};
use std::collections::{BTreeMap, BTreeSet};

const DAY: i64 = 86_400_000;
type Map<T> = BTreeMap<String, T>;

#[derive(Default, Clone, Deserialize, Serialize, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Note {
    id: String,
    folder: String,
    title: String,
    text: String,
    keywords: String,
    created: i64,
    updated: i64,
    deleted: Option<i64>,
    pinned: bool,
    locked: bool,
    kinds: Vec<String>,
    preview: Option<String>,
    todos: usize,
    pending: usize,
    revision: u32,
}

#[derive(Default, Clone, Deserialize, Serialize, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Rule {
    tags: Vec<String>,
    filters: Vec<String>,
    folder: String,
    any: bool,
    days: u16,
    created: bool,
}
#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    id: String,
    name: String,
    parent: Option<String>,
    rule: Option<Rule>,
    order: i32,
}

struct Entry {
    note: Note,
    search: String,
    // Byte boundary in the folded index, including expanding Unicode mappings.
    title_end: usize,
    attachments: String,
    tags: BTreeSet<String>,
}

fn folded(text: &str) -> String {
    let lower = text.to_lowercase();
    if lower.contains('ё') {
        lower.replace('ё', "е")
    } else {
        lower
    }
}

fn collect_tags(text: &str, found: &mut BTreeSet<String>) {
    // Only decode the character before a candidate and the tag itself.
    for (i, _) in text.match_indices('#') {
        let last = text[..i].chars().next_back().unwrap_or(' ');
        if last.is_whitespace() || "([{,;:".contains(last) {
            let tail = &text[i + 1..];
            let end = tail
                .find(|c: char| !c.is_alphanumeric() && !"-_".contains(c))
                .unwrap_or(tail.len());
            let tag = &tail[..end];
            if tag.chars().any(char::is_alphanumeric) {
                found.insert(tag.to_lowercase());
            }
        }
    }
}

// The response owns one copy per distinct key, regardless of how many
// notes use it. Reuse the same map for counting and serialization.
fn increment(counts: &mut Map<usize>, key: &str) {
    if let Some(existing) = counts.get_mut(key) {
        *existing += 1;
    } else {
        counts.insert(key.to_owned(), 1);
    }
}

impl Entry {
    fn new(mut note: Note) -> Self {
        if note.locked {
            note.text.clear();
            note.keywords.clear();
            note.kinds.clear();
            note.todos = 0;
            note.pending = 0;
            note.preview = None;
        }
        let mut search = folded(&note.title);
        let title_end = search.len();
        search.push('\n');
        search.push_str(&folded(&note.text));
        Self {
            search,
            title_end,
            attachments: folded(&note.keywords),
            tags: if note.locked {
                BTreeSet::new()
            } else {
                let mut all = BTreeSet::new();
                collect_tags(&note.title, &mut all);
                collect_tags(&note.text, &mut all);
                all
            },
            note,
        }
    }
    fn matches(&self, rule: &Rule, now: i64) -> bool {
        let n = &self.note;
        let mut checks = rule
            .tags
            .iter()
            .map(|t| self.tags.contains(t))
            .chain(rule.filters.iter().map(|f| match f.as_str() {
                "pinned" => n.pinned,
                "locked" => n.locked,
                "checklist" => n.todos > 0,
                "pending" => n.pending > 0,
                "completed" => n.todos > 0 && n.pending == 0,
                "untagged" => self.tags.is_empty(),
                "attachments" => n.kinds.iter().any(|s| {
                    matches!(
                        s.as_str(),
                        "image" | "scan" | "drawing" | "audio" | "video" | "file" | "pdf"
                    )
                }),
                _ => n.kinds.contains(f),
            }))
            .chain((!rule.folder.is_empty()).then(|| rule.folder == n.folder))
            .chain((rule.days > 0).then(|| {
                let time = if rule.created { n.created } else { n.updated };
                time >= now.saturating_sub(i64::from(rule.days) * DAY)
            }));
        if rule.any {
            checks.any(|x| x)
        } else {
            checks.all(|x| x)
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Query {
    folder: String,
    search: String,
    include_files: bool,
    rule: Rule,
    sort: String,
    ascending: bool,
    group: bool,
    now: i64,
    // Calendar boundaries are supplied by the device (local timezone, DST).
    dates: Vec<(i64, String)>,
}
#[derive(Serialize)]
pub struct Library {
    sections: Vec<Section<String>>,
    counts: Map<usize>,
    tags: Map<usize>,
    total: usize,
}
#[derive(Deserialize, Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Screen {
    Folders,
    List,
    Editor,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Message {
    Load {
        notes: Vec<Note>,
        folders: Vec<Folder>,
        now: i64,
    },
    Update {
        note: Note,
    },
    Batch {
        ids: Vec<String>,
        op: Operation,
        now: i64,
    },
    Folder {
        folder: Folder,
    },
    DeleteFolder {
        id: String,
        now: i64,
    },
    Query {
        query: Query,
    },
    Navigate {
        to: Option<Screen>,
    },
    Calculate {
        lines: Vec<String>,
    },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Operation {
    Pin(bool),
    Move(String),
    Delete,
    Restore,
    Purge,
}

#[derive(Default, Serialize)]
pub struct Patch {
    notes: Vec<Note>,
    removed: Vec<String>,
    folders: Option<Vec<Folder>>,
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Frame {
    Patch(Patch),
    List(Library),
    Route(Screen),
    Math(Vec<Option<f64>>),
}

pub struct Notes {
    data: Map<Entry>,
    folders: Map<Folder>,
    nav: Navigation<Screen>,
}

impl Default for Notes {
    fn default() -> Self {
        let mut nav = Navigation::new(Screen::Folders);
        nav.push(Screen::List);
        Self {
            data: Map::new(),
            folders: Map::new(),
            nav,
        }
    }
}

impl Notes {
    fn is_folder(&self, id: &str) -> bool {
        self.folders.get(id).is_some_and(|f| f.rule.is_none())
    }

    fn list(&self, query: Query) -> Library {
        let mut counts = Map::new();
        let mut tag_counts = Map::new();
        let mut picked = vec![];
        let mut sections = vec![];
        let terms = folded(&query.search);
        let terms: Vec<_> = terms.split_whitespace().collect();
        let smart: Vec<_> = self
            .folders
            .values()
            .filter_map(|f| f.rule.as_ref().map(|r| (&f.id, r)))
            .collect();
        for entry in self.data.values() {
            let n = &entry.note;
            let deleted = n.deleted.is_some();
            let key = if deleted { "trash" } else { "all" };
            increment(&mut counts, key);
            let mut in_folder = query.folder == key;
            if !deleted {
                increment(&mut counts, &n.folder);
                in_folder |= n.folder == query.folder;
                for tag in &entry.tags {
                    increment(&mut tag_counts, tag);
                }
                for (id, rule) in &smart {
                    if entry.matches(rule, query.now) {
                        increment(&mut counts, id);
                        in_folder |= **id == query.folder;
                    }
                }
            }
            if in_folder
                && entry.matches(&query.rule, query.now)
                && terms.iter().all(|t| {
                    entry.search.contains(t)
                        || (query.include_files && entry.attachments.contains(t))
                })
            {
                picked.push(entry);
            }
        }
        let time = |n: &Note| {
            n.deleted.unwrap_or(if query.sort == "created" {
                n.created
            } else {
                n.updated
            })
        };
        let by_title = query.sort == "title";
        picked.sort_unstable_by(|a, b| {
            b.note
                .pinned
                .cmp(&a.note.pinned)
                .then_with(|| {
                    let order = if by_title {
                        a.search[..a.title_end].cmp(&b.search[..b.title_end])
                    } else {
                        time(&a.note).cmp(&time(&b.note))
                    };
                    if query.ascending {
                        order
                    } else {
                        order.reverse()
                    }
                })
                .then_with(|| a.note.id.cmp(&b.note.id))
        });
        let total = picked.len();
        for entry in picked {
            let n = &entry.note;
            let title = if n.pinned {
                "Закреплённые"
            } else if !query.group || query.sort == "title" {
                ""
            } else {
                query
                    .dates
                    .iter()
                    .find(|(t, _)| time(n) >= *t)
                    .map(|(_, s)| s.as_str())
                    .unwrap_or("Ранее")
            };
            Section::push(&mut sections, title, n.id.clone());
        }
        Library {
            sections,
            counts,
            tags: tag_counts,
            total,
        }
    }

    fn validate_folder(&self, f: &Folder) -> Result<(), String> {
        if f.id.is_empty() || ["all", "trash"].contains(&f.id.as_str()) || f.name.trim().is_empty()
        {
            return Err("Введите название папки".into());
        }
        if self.folders.values().any(|a| {
            a.id != f.id && a.parent == f.parent && folded(a.name.trim()) == folded(f.name.trim())
        }) {
            return Err("Папка с таким названием уже есть".into());
        }
        if let Some(old) = self.folders.get(&f.id)
            && old.rule.is_some() != f.rule.is_some()
        {
            return Err("Нельзя изменить тип папки".into());
        }
        let mut parent = f.parent.as_deref();
        let mut visited = BTreeSet::new();
        while let Some(id) = parent {
            if id == f.id || !visited.insert(id) || !self.is_folder(id) {
                return Err("Недопустимая родительская папка".into());
            }
            parent = self.folders[id].parent.as_deref();
        }
        Ok(())
    }

    fn edit(&mut self, mut n: Note) -> Result<Patch, String> {
        if !self.is_folder(&n.folder) || n.id.is_empty() {
            return Err("Папка не найдена".into());
        }
        if let Some(old) = self.data.get(&n.id) {
            if old.note.revision != n.revision {
                return Err("Заметка изменилась в другом окне".into());
            }
            if old.note.deleted.is_some() {
                return Err("Восстановите заметку перед редактированием".into());
            }
        }
        n.revision = n.revision.wrapping_add(1);
        let e = Entry::new(n);
        let patch = Patch {
            notes: vec![e.note.clone()],
            ..Patch::default()
        };
        self.data.insert(e.note.id.clone(), e);
        Ok(patch)
    }

    fn batch(&mut self, ids: Vec<String>, op: Operation, now: i64) -> Result<Patch, String> {
        if let Operation::Move(ref dest) = op
            && !self.is_folder(dest)
        {
            return Err("Выберите обычную папку".into());
        }
        for id in &ids {
            let n = &self.data.get(id).ok_or("Заметка не найдена")?.note;
            if matches!(op, Operation::Purge | Operation::Restore) != n.deleted.is_some() {
                return Err("Недопустимое действие для этой заметки".into());
            }
        }
        let mut patch = Patch::default();
        for id in ids.into_iter().collect::<BTreeSet<_>>() {
            if matches!(op, Operation::Purge) {
                self.data.remove(&id);
                patch.removed.push(id);
                continue;
            }
            let n = &mut self.data.get_mut(&id).unwrap().note;
            match &op {
                Operation::Pin(value) => n.pinned = *value,
                Operation::Move(folder) => n.folder.clone_from(folder),
                Operation::Delete => {
                    n.deleted = Some(now);
                    n.pinned = false
                }
                Operation::Restore => {
                    n.deleted = None;
                    if !self.folders.contains_key(&n.folder) {
                        n.folder = "inbox".into()
                    }
                }
                Operation::Purge => unreachable!(),
            }
            n.revision = n.revision.wrapping_add(1);
            patch.notes.push(n.clone());
        }
        Ok(patch)
    }
}

impl App for Notes {
    type Message = Message;
    type Frame = Frame;
    fn update(&mut self, event: Message) -> Result<Frame, String> {
        use Message::*;
        let mut patch = Patch::default();
        match event {
            Load {
                notes,
                folders,
                now,
            } => {
                self.data.clear();
                self.folders = folders.into_iter().map(|f| (f.id.clone(), f)).collect();
                for n in notes {
                    if n.deleted.is_some_and(|t| now.saturating_sub(t) >= 30 * DAY) {
                        patch.removed.push(n.id);
                    } else {
                        self.data.insert(n.id.clone(), Entry::new(n));
                    }
                }
            }
            Navigate { to } => {
                match to {
                    Some(Screen::Folders) => self.nav.reset(),
                    Some(Screen::List) => {
                        self.nav.reset();
                        self.nav.push(Screen::List)
                    }
                    Some(Screen::Editor) => {
                        // Selecting another document replaces the editor in the
                        // same column. Back returns to a single list, then folders.
                        self.nav.reset();
                        self.nav.push(Screen::List);
                        self.nav.push(Screen::Editor)
                    }
                    None => {
                        self.nav.back();
                    }
                }
                return Ok(Frame::Route(*self.nav.current()));
            }
            Query { query } => return Ok(Frame::List(self.list(query))),
            Calculate { lines } => return Ok(Frame::Math(math::calculate(lines))),
            Update { note } => patch = self.edit(note)?,
            Batch { ids, op, now } => patch = self.batch(ids, op, now)?,
            Folder { mut folder } => {
                self.validate_folder(&folder)?;
                folder.name = folder.name.trim().to_string();
                self.folders.insert(folder.id.clone(), folder);
                patch.folders = Some(self.folders.values().cloned().collect());
            }
            DeleteFolder { id, now } => {
                if ["inbox", "quick"].contains(&id.as_str()) || !self.folders.contains_key(&id) {
                    return Err("Эту папку нельзя удалить".into());
                }
                let mut removed = BTreeSet::from([id]);
                loop {
                    let old = removed.len();
                    for f in self.folders.values() {
                        if f.parent.as_ref().is_some_and(|p| removed.contains(p)) {
                            removed.insert(f.id.clone());
                        }
                    }
                    if removed.len() == old {
                        break;
                    }
                }
                self.folders.retain(|k, _| !removed.contains(k));
                for e in self
                    .data
                    .values_mut()
                    .filter(|e| removed.contains(&e.note.folder))
                {
                    let n = &mut e.note;
                    n.folder = "inbox".into();
                    n.deleted.get_or_insert(now);
                    n.revision = n.revision.wrapping_add(1);
                    n.pinned = false;
                    patch.notes.push(n.clone());
                }
                patch.folders = Some(self.folders.values().cloned().collect());
            }
        }
        Ok(Frame::Patch(patch))
    }
}

sloy::export!(Notes);
#[cfg(test)]
mod tests;

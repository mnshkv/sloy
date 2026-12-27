//! Application data. This module has no browser or UI dependencies.
use serde::{Deserialize, Serialize};
use sloy::{BlockStyle, Changes, Document, DocumentRecord, Records, SearchKey, TextQuery};
use std::cell::OnceCell;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound::{Excluded, Unbounded};

pub type Id = u32;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Note {
    pub id: Id,
    pub folder: Id,
    pub title: String,
    pub preview: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub deleted: bool,
    pub rank: u64,
    pub modified: u64,
    pub checks: bool,
    pub files: bool,
    // Derived only. Normalize once per changed excerpt, never once per search keystroke.
    #[serde(skip)]
    title_key: OnceCell<SearchKey>,
    #[serde(skip)]
    preview_key: OnceCell<SearchKey>,
}
impl Note {
    pub fn name(&self) -> &str {
        if self.title.is_empty() {
            "Новая заметка"
        } else {
            &self.title
        }
    }
    fn title_key(&self) -> &SearchKey {
        self.title_key.get_or_init(|| SearchKey::new(self.name()))
    }
    fn preview_key(&self) -> &SearchKey {
        self.preview_key
            .get_or_init(|| SearchKey::new(&self.preview))
    }
    pub fn detail(&self) -> String {
        if self.preview.is_empty() {
            if self.tags.is_empty() {
                "Нет дополнительного текста".into()
            } else {
                self.tags
                    .iter()
                    .map(|t| format!("#{t}"))
                    .collect::<Vec<_>>()
                    .join(" ")
            }
        } else {
            self.preview.clone()
        }
    }
    /// Inspect only the first few blocks for a preview. Ordinary typing
    /// in the rest of the document need not invalidate a visible list.
    pub fn excerpt(&mut self, body: &Document) {
        let mut lines = body.blocks().iter().take(8);
        self.title = lines
            .next()
            .unwrap()
            .text
            .trim()
            .chars()
            .take(120)
            .collect();
        self.preview = lines
            .find_map(|b| {
                if let Some(file) = &b.file {
                    return Some(file.name.chars().take(120).collect());
                }
                if b.style == BlockStyle::Table {
                    return Some("Таблица".into());
                }
                let text = b.text.trim();
                (!text.is_empty()).then(|| text.chars().take(120).collect())
            })
            .unwrap_or_default();
        self.title_key.take();
        self.preview_key.take();
    }
    pub fn media(&mut self, body: &Document) {
        self.checks = body
            .blocks()
            .iter()
            .any(|b| b.style == BlockStyle::Checklist);
        self.files = body.blocks().iter().any(|b| b.file.is_some());
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Filter {
    #[default]
    All,
    Folder(Id),
    Pinned,
    Checks,
    Files,
    Tag(String),
    Trash,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Sort {
    #[default]
    Edited,
    Created,
    Alphabetical,
}
#[derive(Serialize, Deserialize)]
pub enum Record {
    Note(Note),
    Folder(Id, String),
    Order(Sort),
    Part(DocumentRecord),
}
pub fn scope(id: Id) -> String {
    format!("body/{id}")
}
pub fn rows(data: Records<Record>) -> Result<Document, String> {
    Document::restore(
        data.into_iter()
            .map(|(key, r)| match r {
                Record::Part(part) => Ok((key, part)),
                _ => Err("Недопустимая запись документа"),
            })
            .collect::<Result<_, _>>()?,
    )
}

#[derive(Default)]
pub struct Library {
    pub notes: BTreeMap<Id, Note>,
    pub folders: BTreeMap<Id, String>,
    pub sort: Sort,
    pub filter: Filter,
    pub query: String,
    pub searching: bool,
    hits: BTreeSet<Id>,
    pub pinned: Vec<Id>,
    pub regular: Vec<Id>,
    pub tags: Vec<String>,
    // Only the open editor can own an uncommitted draft.
    pub draft: Option<Id>,
    prepared: Id,
    pub next: Id,
    pub rank: u64,
    pub changes: Changes<Record>,
}
impl Library {
    pub fn restore(&mut self, records: Records<Record>) -> Result<(), String> {
        let mut lib = Self::default();
        for (key, row) in records {
            match row {
                Record::Folder(id, name)
                    if id != 0 && key == format!("folder/{id}") && !name.trim().is_empty() =>
                {
                    lib.next = lib.next.max(id);
                    if lib.folders.insert(id, name).is_some() {
                        return Err("Повтор папки".into());
                    }
                }
                Record::Order(sort) if key == "order" => lib.sort = sort,
                Record::Note(note) if note.id != 0 && key == format!("note/{}", note.id) => {
                    lib.next = lib.next.max(note.id);
                    lib.rank = lib.rank.max(note.rank);
                    if lib.notes.insert(note.id, note).is_some() {
                        return Err("Повтор заметки".into());
                    }
                }
                _ => return Err("Некорректный индекс библиотеки".into()),
            }
        }
        if lib
            .notes
            .values()
            .any(|n| n.folder != 0 && !lib.folders.contains_key(&n.folder))
        {
            return Err("Папка недоступна".into());
        }
        if lib.notes.len() >= 512 {
            lib.changes.request_idle();
        }
        lib.refresh_tags();
        lib.filter();
        *self = lib;
        Ok(())
    }
    /// Each slice can be skipped entirely. A search that arrives first
    /// initializes the needed keys on demand, with the same results.
    pub fn prepare_search(&mut self) {
        let mut rows = self.notes.range((Excluded(self.prepared), Unbounded));
        for (&id, note) in rows.by_ref().take(512) {
            note.title_key();
            note.preview_key();
            self.prepared = id;
        }
        if rows.next().is_some() {
            self.changes.request_idle();
        }
        self.changes.preserve_scene();
    }
    pub fn folder_name(&self, id: Id) -> &str {
        self.folders
            .get(&id)
            .map(String::as_str)
            .unwrap_or("Без папки")
    }
    pub fn title(&self) -> &str {
        match &self.filter {
            Filter::All => "Все заметки",
            Filter::Folder(id) => self.folder_name(*id),
            Filter::Trash => "Удалённые",
            Filter::Pinned => "Закреплённые",
            Filter::Tag(tag) => tag,
            Filter::Checks => "Чек-листы",
            Filter::Files => "С вложениями",
        }
    }
    pub fn folder(&mut self, id: Option<Id>, name: String) -> Result<Id, String> {
        let name = name.trim();
        if name.is_empty()
            || self
                .folders
                .iter()
                .any(|(&i, v)| Some(i) != id && v.to_lowercase() == name.to_lowercase())
        {
            return Err("Укажите уникальное название папки".into());
        }
        let id = if let Some(id) = id {
            if !self.folders.contains_key(&id) {
                return Err("Папка недоступна".into());
            }
            id
        } else {
            self.next += 1;
            self.next
        };
        self.folders.insert(id, name.into());
        self.changes
            .put(format!("folder/{id}"), Record::Folder(id, name.into()));
        Ok(id)
    }
    pub fn remove_folder(&mut self, id: Id) {
        if self.folders.remove(&id).is_none() {
            return;
        }
        self.changes.remove(format!("folder/{id}"));
        for note in self.notes.values_mut().filter(|n| n.folder == id) {
            note.folder = 0;
            if self.draft == Some(note.id) {
                continue;
            }
            self.changes
                .put(format!("note/{}", note.id), Record::Note(note.clone()));
        }
        self.filter = Filter::All;
    }
    pub fn save(&mut self, id: Id) {
        if self.draft == Some(id) {
            return;
        }
        self.changes
            .put(format!("note/{id}"), Record::Note(self.notes[&id].clone()));
    }
    pub fn insert(&mut self, body: &Document, folder: Id, pinned: bool) -> Id {
        self.next += 1;
        self.rank += 1;
        let id = self.next;
        let mut note = Note {
            id,
            folder,
            pinned,
            rank: self.rank,
            ..Note::default()
        };
        note.excerpt(body);
        note.media(body);
        if let Filter::Tag(tag) = &self.filter {
            note.tags.push(tag.clone())
        }
        self.notes.insert(id, note);
        if body.is_blank() {
            self.draft = Some(id);
        } else {
            body.save(&scope(id), &mut self.changes, Record::Part);
            self.save(id);
        }
        id
    }
    pub fn erase(&mut self, id: Id) {
        self.notes.remove(&id);
        if self.draft == Some(id) {
            self.draft = None;
            return;
        }
        self.changes.remove(format!("note/{id}"));
        self.changes.clear(scope(id));
    }
    pub fn refresh_tags(&mut self) {
        self.tags = self
            .notes
            .values()
            .filter(|n| !n.deleted)
            .flat_map(|n| n.tags.iter().cloned())
            .collect();
        self.tags.sort();
        self.tags.dedup();
    }
    pub fn search(&mut self, query: String) {
        if query.is_empty() && self.query.is_empty() {
            return;
        }
        self.query = query;
        self.hits.clear();
        let lookup = self.query.trim();
        self.searching = !lookup.is_empty() && !lookup.starts_with('#');
        self.changes.search(
            if self.searching { lookup } else { "" },
            "body/",
            &["text", "cells", "name"],
        );
    }
    pub fn accept_hits(&mut self, query: &str, names: Vec<String>) -> bool {
        if !self.searching || self.query.trim() != query {
            return false;
        }
        self.searching = false;
        self.hits = names
            .iter()
            .filter_map(|v| v.strip_prefix("body/")?.parse().ok())
            .collect();
        true
    }
    pub fn filter(&mut self) {
        let query = self.query.trim().trim_start_matches('#').to_lowercase();
        let matcher = TextQuery::new(&query);
        let tags_only = self.query.trim_start().starts_with('#');
        let folders: BTreeSet<_> = if query.is_empty() || tags_only {
            BTreeSet::new()
        } else {
            self.folders
                .keys()
                .copied()
                .chain([0])
                .filter(|&id| self.folder_name(id).to_lowercase().contains(&query))
                .collect()
        };
        let mut pinned = Vec::new();
        let mut regular = Vec::new();
        for (&id, n) in &self.notes {
            if n.deleted != (self.filter == Filter::Trash) {
                continue;
            }
            let include = match &self.filter {
                Filter::All | Filter::Trash => true,
                Filter::Pinned => n.pinned,
                Filter::Checks => n.checks,
                Filter::Files => n.files,
                Filter::Folder(folder) => *folder == n.folder,
                Filter::Tag(tag) => n.tags.contains(tag),
            };
            if !include {
                continue;
            }
            if (!query.is_empty() || tags_only)
                && !n.tags.iter().any(|t| t.contains(&query))
                && (tags_only
                    || (!self.hits.contains(&id)
                        && !folders.contains(&n.folder)
                        && !matcher.matches(n.title_key())
                        && !matcher.matches(n.preview_key())))
            {
                continue;
            }
            if n.pinned && !n.deleted {
                pinned.push(n)
            } else {
                regular.push(n)
            }
        }
        // Filtering/sorting is outside row builders and never runs on a
        // keystroke unless the user is editing the search query itself.
        for ids in [&mut pinned, &mut regular] {
            match self.sort {
                Sort::Edited => ids.sort_by_key(|n| std::cmp::Reverse(n.rank)),
                Sort::Created => ids.reverse(),
                Sort::Alphabetical => ids.sort_by(|a, b| a.title_key().cmp(b.title_key())),
            }
        }
        self.pinned = pinned.into_iter().map(|n| n.id).collect();
        self.regular = regular.into_iter().map(|n| n.id).collect();
    }
}

//! An app authored only in Rust. The SDK owns the rendering, gestures,
//! native editing session, media, persistent records and offline shell.
mod library;
mod screens;

use library::{Filter, Id, Library, Record, Sort, rows, scope};
use serde::{Deserialize, Serialize};
use sloy::{
    Block, BlockStyle, Changes, Column, Document, ListRange, RecordState, Records, Retained, Scene,
    UiApp, UiEvent,
};

#[derive(Clone, Serialize, Deserialize)]
pub enum Action {
    Start,
    Back,
    Sidebar,
    Dismiss,
    Filter(Filter),
    Query,
    First,
    DetailAppeared,
    Range(bool),
    Open(Id),
    New,
    Edit(Id),
    Pin,
    Trash,
    Restore,
    Erase,
    Move,
    Tags,
    SortBy,
    NewFolder,
    RenameFolder,
    RemoveFolder,
    Draft,
    Cancel,
    Confirm,
    Editor,
}
enum Modal {
    Folder(Option<Id>),
    RemoveFolder(Id),
    Move(Id),
    Tags(Id),
    Erase(Id),
    Sort,
}
struct Active {
    id: Id,
    doc: Document,
    dirty: bool,
    files_changed: bool,
    fresh: bool,
}
pub struct Notebook {
    lib: Library,
    current: Column,
    sidebar: bool,
    active: Option<Active>,
    requested: Option<Id>,
    open_first: bool,
    auto_select: bool,
    modal: Option<Modal>,
    draft: String,
    pinned: ListRange,
    regular: ListRange,
    // Versions keep unrelated subtrees off the wire, including the entire
    // editor during native input. Each new document gets a fresh session.
    folders_version: u64,
    list_version: u64,
    list_epoch: u64,
    session: u64,
}
impl Default for Notebook {
    fn default() -> Self {
        Self {
            lib: Library::default(),
            current: Column::Content,
            sidebar: true,
            active: None,
            requested: None,
            open_first: false,
            auto_select: false,
            modal: None,
            draft: String::new(),
            pinned: ListRange::default(),
            regular: ListRange::default(),
            folders_version: 0,
            list_version: 0,
            list_epoch: 0,
            session: 0,
        }
    }
}
impl Notebook {
    fn start(&mut self) -> Result<(), String> {
        let home = self.lib.folder(None, "Личное".into())?;
        let work = self.lib.folder(None, "Проекты".into())?;
        let purchases = Document::new([
            Block::new(1, BlockStyle::Title, "Список покупок"),
            Block::check(2, "Хлеб на закваске", true),
            Block::check(3, "Кофе в зёрнах", false),
            Block::check(4, "Молоко", false),
        ])?;
        self.lib.insert(&purchases, home, false);
        let ideas = Document::new([
            Block::new(1, BlockStyle::Title, "Идеи для встречи"),
            Block::text(2, "Показать прототип и обсудить детали."),
            Block::new(3, BlockStyle::Heading, "План"),
            Block::new(4, BlockStyle::Bullet, "Первый запуск"),
            Block::new(5, BlockStyle::Bullet, "Работа без сети"),
            Block::new(6, BlockStyle::Bullet, "Дальнейшие шаги"),
        ])?;
        self.lib.insert(&ideas, work, false);
        let trip = Document::new([
            Block::new(1, BlockStyle::Title, "Выходные у моря"),
            Block::text(2, "Суббота и воскресенье · двое суток"),
            Block::new(3, BlockStyle::Heading, "Перед поездкой"),
            Block::check(4, "Купить билеты", true),
            Block::check(5, "Забронировать дом", true),
            Block::check(6, "Загрузить карту", false),
            Block::new(7, BlockStyle::Heading, "Маршрут"),
            Block::text(
                8,
                "Начнём с завтрака у маяка. Потом спустимся по тропе к воде и дойдём до старой пристани.",
            ),
            Block::new(9, BlockStyle::Quote, "Встретить закат на берегу."),
        ])?;
        let id = self.lib.insert(&trip, home, true);
        self.lib
            .notes
            .get_mut(&id)
            .unwrap()
            .tags
            .push("поездки".into());
        self.lib.save(id);
        self.lib.refresh_tags();
        self.active = Some(Active {
            id,
            doc: trip,
            dirty: false,
            files_changed: false,
            fresh: false,
        });
        self.refresh(false);
        Ok(())
    }
    fn refresh(&mut self, reset: bool) {
        self.folders_version += 1;
        self.refresh_list(reset);
    }
    fn refresh_list(&mut self, reset: bool) {
        if reset {
            self.list_epoch += 1;
            self.pinned = ListRange::default();
            self.regular = ListRange::default();
        }
        self.lib.filter();
        self.list_version += 1;
    }
    fn selected(&self) -> Option<Id> {
        self.requested
            .or_else(|| self.active.as_ref().map(|a| a.id))
    }
    fn close(&mut self) {
        self.auto_select = false;
        self.requested = None;
        if let Some(active) = self.active.take() {
            if active.fresh && active.doc.is_blank() {
                self.lib.erase(active.id);
                self.lib.refresh_tags();
                self.folders_version += 1;
                self.lib.filter();
            } else {
                if active.files_changed {
                    self.lib
                        .changes
                        .keep_files(scope(active.id), active.doc.files());
                }
                if active.dirty {
                    self.lib.filter();
                }
            }
        }
        self.session += 1;
        self.list_version += 1;
    }
    fn open(&mut self, id: Id) {
        if !self.lib.notes.contains_key(&id) {
            return;
        }
        self.current = Column::Detail;
        if self.selected() == Some(id) {
            return;
        }
        self.close();
        self.requested = Some(id);
        self.lib.changes.load(scope(id));
    }
    fn create(&mut self) {
        self.close();
        self.open_first = false;
        self.lib.search(String::new());
        let folder = match self.lib.filter {
            Filter::Folder(f) => f,
            Filter::Pinned | Filter::Tag(_) | Filter::All => 0,
            _ => {
                self.lib.filter = Filter::All;
                0
            }
        };
        let doc = Document::new([Block::new(1, BlockStyle::Title, "")]).unwrap();
        let id = self
            .lib
            .insert(&doc, folder, self.lib.filter == Filter::Pinned);
        self.active = Some(Active {
            id,
            doc,
            dirty: false,
            files_changed: false,
            fresh: true,
        });
        self.current = Column::Detail;
        self.refresh(true);
    }
    fn edit(&mut self, id: Id, text: &str) -> Result<(), String> {
        let Some(active) = self.active.as_mut().filter(|a| a.id == id) else {
            return Ok(());
        };
        if self.lib.notes[&id].deleted {
            return Err("Заметка в корзине".into());
        }
        let receipt = if self.lib.draft == Some(id) {
            let receipt = active.doc.apply(text)?;
            if active.doc.is_blank() {
                self.lib.changes.preserve_scene();
                return Ok(());
            }
            // First nonempty edit commits index, order, blocks and files together.
            self.lib.draft = None;
            active
                .doc
                .save(&scope(id), &mut self.lib.changes, Record::Part);
            receipt
        } else {
            active
                .doc
                .apply_stored(text, &scope(id), &mut self.lib.changes, Record::Part)?
        };
        let note = self.lib.notes.get_mut(&id).unwrap();
        let first = !active.dirty;
        let before = (receipt.at < 8).then(|| (note.title.clone(), note.preview.clone()));
        let media = (note.checks, note.files);
        if receipt.at < 8 {
            note.excerpt(&active.doc)
        }
        if receipt.style_changed || (active.fresh && first) {
            note.media(&active.doc);
            active.files_changed |= media.1 || note.files;
        }
        if first {
            self.lib.rank += 1;
            note.rank = self.lib.rank;
            active.dirty = true;
        }
        // One minute precision is enough for the list. An edit elsewhere
        // in the document should only persist that one paragraph.
        let minute = receipt.time / 60_000;
        let visible = before
            .is_some_and(|(title, preview)| title != note.title || preview != note.preview)
            || media != (note.checks, note.files);
        if visible || first || note.modified != minute {
            note.modified = minute;
            self.lib.save(id);
        }
        if visible {
            self.list_version += 1;
        } else {
            self.lib.changes.preserve_scene();
        }
        Ok(())
    }
    fn set_filter(&mut self, filter: Filter) {
        self.close();
        self.open_first = false;
        self.lib.search(String::new());
        self.lib.filter = filter;
        self.current = Column::Content;
        self.refresh(true);
    }
    fn present(&mut self, m: Modal, draft: String) {
        self.draft = draft;
        self.modal = Some(m);
    }
    fn finish(&mut self) -> Result<(), String> {
        let Some(modal) = self.modal.take() else {
            return Ok(());
        };
        let value = self.draft.trim().to_owned();
        match modal {
            Modal::Folder(existing) => {
                let id = self.lib.folder(existing, value)?;
                self.set_filter(Filter::Folder(id));
            }
            Modal::RemoveFolder(id) => {
                self.lib.remove_folder(id);
                self.set_filter(Filter::All);
            }
            Modal::Tags(id) => {
                let mut tags: Vec<_> = value
                    .split(|c: char| c == ',' || c == '#' || c.is_whitespace())
                    .filter(|s| !s.is_empty())
                    .map(str::to_lowercase)
                    .collect();
                tags.sort();
                tags.dedup();
                self.lib.notes.get_mut(&id).unwrap().tags = tags;
                self.lib.refresh_tags();
                self.lib.save(id);
            }
            Modal::Move(id) => {
                let folder = value.parse::<Id>().map_err(|_| "Неверная папка")?;
                if folder != 0 && !self.lib.folders.contains_key(&folder) {
                    return Err("Папка не найдена".into());
                }
                self.lib.notes.get_mut(&id).unwrap().folder = folder;
                self.lib.save(id);
            }
            Modal::Sort => {
                self.lib.sort = match value.as_str() {
                    "created" => Sort::Created,
                    "title" => Sort::Alphabetical,
                    _ => Sort::Edited,
                };
                self.lib.changes.put("order", Record::Order(self.lib.sort));
            }
            Modal::Erase(id) => {
                if self.lib.notes.get(&id).is_some_and(|n| n.deleted) {
                    self.close();
                    self.lib.erase(id);
                    self.current = Column::Content;
                }
            }
        }
        self.draft.clear();
        self.refresh(false);
        Ok(())
    }
}

impl UiApp for Notebook {
    type Action = Action;
    fn handle(&mut self, e: UiEvent<Action>) -> Result<(), String> {
        use Action::*;
        if self.modal.is_some() {
            match e {
                UiEvent::Input(Draft, s) => self.draft = s,
                UiEvent::Action(Cancel | Back) => {
                    self.modal = None;
                    self.draft.clear()
                }
                UiEvent::Action(Confirm) => self.finish()?,
                _ => {}
            }
            return Ok(());
        }
        match e {
            UiEvent::Action(Start) => self.start()?,
            UiEvent::Action(Back) => {
                if self.current == Column::Detail {
                    if self.requested.is_some()
                        || self
                            .active
                            .as_ref()
                            .is_some_and(|a| a.fresh && a.doc.is_blank())
                    {
                        self.close();
                    } else if let Some(active) = &mut self.active
                        && active.dirty
                    {
                        // Keep selection, scroll and undo alive for a return
                        // to the same document or a switch to split layout.
                        active.dirty = false;
                        active.fresh = false;
                        self.lib.search(self.lib.query.clone());
                        self.refresh_list(false);
                    }
                }
                self.current = match self.current {
                    Column::Content => Column::Sidebar,
                    _ => Column::Content,
                };
            }
            UiEvent::Action(Sidebar) => {
                self.sidebar = !self.sidebar;
                self.current = Column::Sidebar;
            }
            UiEvent::Action(Dismiss) => self.current = Column::Content,
            UiEvent::Action(Filter(filter)) => self.set_filter(filter),
            UiEvent::Action(First) => {
                if let Some(&id) = self.lib.pinned.first().or_else(|| self.lib.regular.first()) {
                    self.open(id)
                } else {
                    self.open_first = self.lib.searching;
                }
            }
            UiEvent::Action(DetailAppeared) if self.auto_select => {
                self.auto_select = false;
                if let Some(&id) = self.lib.pinned.first().or_else(|| self.lib.regular.first()) {
                    self.requested = Some(id);
                    self.lib.changes.load(scope(id));
                    self.list_version += 1;
                }
            }
            UiEvent::Action(New) => self.create(),
            UiEvent::Action(Open(id)) => self.open(id),
            UiEvent::Input(Query, text) => {
                self.open_first = false;
                self.lib.search(text);
                // Neither the sidebar nor the active document depends on the query.
                self.refresh_list(true);
            }
            UiEvent::Input(Range(pin), s) => {
                let range = ListRange::parse(&s)?;
                let previous = if pin {
                    &mut self.pinned
                } else {
                    &mut self.regular
                };
                if *previous != range {
                    *previous = range;
                    self.list_version += 1;
                }
            }
            UiEvent::Input(Edit(id), value) => self.edit(id, &value)?,
            UiEvent::Action(SortBy) => self.present(
                Modal::Sort,
                match self.lib.sort {
                    Sort::Edited => "edited",
                    Sort::Created => "created",
                    Sort::Alphabetical => "title",
                }
                .into(),
            ),
            UiEvent::Action(NewFolder) => self.present(Modal::Folder(None), String::new()),
            UiEvent::Action(RenameFolder | RemoveFolder) => {
                if let library::Filter::Folder(id) = self.lib.filter
                    && id != 0
                {
                    if matches!(e, UiEvent::Action(RenameFolder)) {
                        self.present(Modal::Folder(Some(id)), self.lib.folder_name(id).into())
                    } else {
                        self.present(Modal::RemoveFolder(id), String::new())
                    }
                }
            }
            UiEvent::Action(verb @ (Pin | Trash | Restore | Move | Tags | Erase)) => {
                let Some(id) = self.selected() else {
                    return Ok(());
                };
                let note = self.lib.notes.get_mut(&id).ok_or("Заметка недоступна")?;
                match verb {
                    Pin => note.pinned = !note.pinned,
                    Trash if !note.deleted => note.deleted = true,
                    Restore if note.deleted => note.deleted = false,
                    Move => {
                        let folder = note.folder.to_string();
                        self.present(Modal::Move(id), folder);
                        return Ok(());
                    }
                    Tags => {
                        let tags = note.tags.join(", ");
                        self.present(Modal::Tags(id), tags);
                        return Ok(());
                    }
                    Erase if note.deleted => {
                        self.present(Modal::Erase(id), String::new());
                        return Ok(());
                    }
                    _ => return Ok(()),
                }
                self.lib.save(id);
                if !matches!(verb, Pin) {
                    self.close();
                    self.lib.refresh_tags();
                    self.current = Column::Content;
                }
                self.refresh(false);
            }
            _ => {}
        }
        Ok(())
    }
    fn body(&self) -> Scene<Action> {
        self.body_with(&Retained::default())
    }
    fn body_with(&self, cache: &Retained) -> Scene<Action> {
        self.screens(cache)
    }
}

impl RecordState for Notebook {
    type Record = Record;
    fn changes(&mut self) -> &mut Changes<Record> {
        &mut self.lib.changes
    }
    fn restore(&mut self, records: Records<Record>) -> Result<(), String> {
        self.lib.restore(records)?;
        self.auto_select = !self.lib.notes.is_empty();
        Ok(())
    }
    fn idle(&mut self) -> Result<(), String> {
        self.lib.prepare_search();
        Ok(())
    }
    fn matches(&mut self, query: String, names: Vec<String>) -> Result<(), String> {
        if self.lib.accept_hits(&query, names) {
            self.lib.filter();
            self.list_version += 1;
            if std::mem::take(&mut self.open_first)
                && self.current == Column::Content
                && let Some(&id) = self.lib.pinned.first().or_else(|| self.lib.regular.first())
            {
                self.open(id);
            }
        }
        Ok(())
    }
    fn loaded(&mut self, collection: String, items: Records<Record>) -> Result<(), String> {
        let Some(id) = self.requested.filter(|&id| scope(id) == collection) else {
            return Ok(());
        };
        let doc = rows(items)?;
        self.active = Some(Active {
            id,
            doc,
            fresh: false,
            dirty: false,
            files_changed: false,
        });
        self.requested = None;
        self.session += 1;
        Ok(())
    }
}

sloy::export!(sloy::Stored<Notebook>, retained);

#[cfg(test)]
mod tests {
    use super::*;
    use sloy::DocumentRecord;
    const SET_TITLE: &str = r#"{"at":0,"remove":["1"],"insert":[{"id":"1","style":"title","text":"Встреча"}],"time":1700000000000}"#;
    const CLEAR_TITLE: &str = r#"{"at":0,"remove":["1"],"insert":[{"id":"1","style":"title","text":"   "}],"time":1700000000010}"#;

    #[test]
    fn blank_drafts_never_reach_storage_even_if_pinned_or_abandoned() {
        let mut app = Notebook::default();
        app.create();
        let id = app.selected().unwrap();
        app.edit(id, CLEAR_TITLE).unwrap();
        app.handle(UiEvent::Action(Action::Pin)).unwrap();
        assert!(app.changes().is_empty());
        app.create();
        assert!(!app.lib.notes.contains_key(&id));
        app.handle(UiEvent::Action(Action::Back)).unwrap();
        assert!(app.lib.notes.is_empty());
        assert!(app.lib.draft.is_none());
        assert!(app.changes().is_empty());
    }

    #[test]
    fn first_input_commits_a_draft_then_back_preserves_the_edit_session() {
        let mut app = Notebook::default();
        app.create();
        let id = app.selected().unwrap();
        app.edit(id, SET_TITLE).unwrap();
        assert_eq!(app.lib.draft, None);
        assert_eq!(app.lib.notes[&id].name(), "Встреча");
        assert!(!std::mem::take(app.changes()).is_empty());
        let session = app.session;
        app.handle(UiEvent::Action(Action::Back)).unwrap();
        app.open(id);
        assert_eq!(app.session, session);
        assert!(app.changes().is_empty());
        assert_eq!(app.active.unwrap().doc.text(), "Встреча");
    }

    #[test]
    fn ignoring_a_late_read_cannot_replace_the_new_selection() {
        let mut app = Notebook::default();
        app.start().unwrap();
        let a = app.lib.regular[0];
        let b = app.lib.regular[1];
        app.open(a);
        app.open(b);
        app.loaded(scope(a), vec![]).unwrap();
        assert_eq!(app.requested, Some(b));
        assert!(app.loaded(scope(b), vec![]).is_err());
        assert_eq!(app.requested, Some(b));
        app.loaded(
            scope(b),
            vec![
                (
                    "b/1".into(),
                    Record::Part(DocumentRecord::Block(Block::text(1, "Выбрано"))),
                ),
                (
                    "order".into(),
                    Record::Part(DocumentRecord::Order(vec!["1".into()])),
                ),
            ],
        )
        .unwrap();
        assert_eq!(app.active.as_ref().unwrap().doc.text(), "Выбрано");
        app.edit(a, SET_TITLE).unwrap();
        assert_eq!(app.active.unwrap().doc.text(), "Выбрано");
    }

    #[test]
    fn duplicate_folders_and_bad_restore_leave_an_existing_library_intact() {
        let mut app = Notebook::default();
        app.start().unwrap();
        let _ = std::mem::take(app.changes());
        let ids = app.lib.regular.clone();
        assert!(app.lib.folder(None, " ЛИЧНОЕ ".into()).is_err());
        assert!(
            app.restore(vec![("folder/9".into(), Record::Folder(7, "A".into()))])
                .is_err()
        );
        assert_eq!(app.lib.regular, ids);
        assert!(app.changes().is_empty());
    }

    #[test]
    fn search_tracks_edits_and_rejects_late_matches() {
        let mut app = Notebook::default();
        app.create();
        let id = app.selected().unwrap();
        app.edit(id, SET_TITLE).unwrap();
        app.handle(UiEvent::Action(Action::Back)).unwrap();
        app.handle(UiEvent::Input(Action::Query, "вСТР".into()))
            .unwrap();
        assert_eq!(app.lib.regular, [id]);
        app.handle(UiEvent::Input(Action::Query, "скрыто".into()))
            .unwrap();
        app.matches("вСТР".into(), vec![scope(id)]).unwrap();
        assert!(app.lib.regular.is_empty());
        app.matches("скрыто".into(), vec![scope(id)]).unwrap();
        assert_eq!(app.lib.regular, [id]);
    }
}

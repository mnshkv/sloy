use super::{
    Action, Modal, Notebook,
    library::{Filter, Id, scope},
};
use sloy::{
    ButtonStyle, EditorCommand as Cmd, Icon, Page, Placement as At, Retained, Scene, Search, Sheet,
    Split, ToolbarItem as Tool, View,
};

fn compose() -> Tool<Action> {
    Tool::new(At::Compose, "Новая заметка", Icon::Compose, Action::New)
}

impl Notebook {
    fn folders(&self) -> View<Action> {
        let link = |title: &str, icon: Icon, filter: Filter| {
            View::destination(
                title,
                "",
                icon,
                self.lib.filter == filter,
                Action::Filter(filter),
            )
        };
        let mut sections = vec![View::list([
            link("Все заметки", Icon::List, Filter::All),
            link("Закреплённые", Icon::Pin, Filter::Pinned),
            link("Чек-листы", Icon::Checklist, Filter::Checks),
            link("С вложениями", Icon::Attach, Filter::Files),
        ])];
        sections.push(View::section(
            "Мои папки",
            std::iter::once(link("Без папки", Icon::Folder, Filter::Folder(0)).key(0)).chain(
                self.lib
                    .folders
                    .iter()
                    .map(|(&id, title)| link(title, Icon::Folder, Filter::Folder(id)).key(id)),
            ),
        ));
        if !self.lib.tags.is_empty() {
            sections.push(View::section(
                "Теги",
                self.lib
                    .tags
                    .iter()
                    .map(|tag| link(tag, Icon::Tag, Filter::Tag(tag.clone())).key(tag)),
            ))
        }
        sections.push(View::list([link("Удалённые", Icon::Trash, Filter::Trash)]));
        View::column(sections)
    }

    fn list(&self) -> View<Action> {
        let list = |title: &str, ids: &[Id], pin: bool| {
            let range = if pin { self.pinned } else { self.regular };
            View::lazy_list(title, 72, ids.len(), range, Action::Range(pin), |i| {
                let id = ids[i];
                let note = &self.lib.notes[&id];
                let detail = note.detail();
                let prefix = if note.checks {
                    "☑  "
                } else if note.files {
                    "↳  "
                } else {
                    ""
                };
                View::destination(
                    note.name(),
                    format!("{prefix}{detail}"),
                    "",
                    self.selected() == Some(id),
                    Action::Open(id),
                )
                .key(id)
            })
            .key(if pin { "pinned" } else { "regular" })
        };
        let mut sections = vec![];
        if !self.lib.pinned.is_empty() {
            sections.push(list("Закреплённые", &self.lib.pinned, true))
        }
        if !self.lib.regular.is_empty() {
            sections.push(list(
                if self.lib.pinned.is_empty() {
                    ""
                } else {
                    "Заметки"
                },
                &self.lib.regular,
                false,
            ))
        }
        if sections.is_empty() {
            let text = if self.lib.searching {
                "Ищем в тексте…"
            } else if !self.lib.query.trim().is_empty() {
                "Ничего не найдено"
            } else if self.lib.filter == Filter::Trash {
                "Здесь нет удалённых заметок"
            } else {
                "Заметок пока нет"
            };
            sections.push(View::text(text));
            if self.lib.filter != Filter::Trash && self.lib.query.is_empty() {
                sections.push(
                    View::button("Создать заметку", Action::New).button_style(ButtonStyle::Tinted),
                );
            }
        }
        View::column(sections).key(self.list_epoch)
    }
    fn detail(&self, cache: &Retained) -> Page<Action> {
        let back = Tool::new(At::Navigation, "Назад", Icon::Back, Action::Back).collapsed_only();
        let Some(active) = &self.active else {
            if self.auto_select {
                return Page::new("", View::progress("Открытие", 0, 0))
                    .toolbar([back, compose()])
                    .on_appear(Action::DetailAppeared);
            }
            let body = if self.requested.is_some() {
                View::progress("Открытие", 0, 0)
            } else {
                View::column([
                    View::heading("Выберите заметку"),
                    View::button("Создать заметку", Action::New).button_style(ButtonStyle::Tinted),
                ])
                .max_width(360)
                .padding(16)
            };
            return Page::new("", body).toolbar([back, compose()]);
        };
        let id = active.id;
        let note = &self.lib.notes[&id];
        let body = cache.view("document", self.session, || {
            let editor =
                View::document_editor(scope(id), "Текст заметки", &active.doc, Action::Edit(id));
            let editor = if active.fresh {
                editor.focus_editor()
            } else {
                editor
            };
            editor.key(id).read_only_editor(note.deleted)
        });
        let command = |at, label: &str, icon, cmd| {
            Tool::new(at, label, icon, Action::Editor).editor_command(cmd)
        };
        let mut tools = vec![
            back,
            command(At::Primary, "Поделиться", Icon::Share, Cmd::Share).group("actions"),
        ];
        if note.deleted {
            tools.extend([
                Tool::new(At::Bottom, "Восстановить", Icon::Restore, Action::Restore),
                Tool::new(At::Bottom, "Удалить навсегда", Icon::Trash, Action::Erase).destructive(),
            ]);
        } else {
            tools.extend([
                command(At::Confirmation, "Готово", Icon::Done, Cmd::Done).when_editing(true),
                Tool::new(At::Bottom, "Формат", Icon::Format, Action::Editor)
                    .editor_command(Cmd::Format)
                    .priority(80)
                    .when_editing(true),
                command(At::Bottom, "Чек-лист", Icon::Checklist, Cmd::Checklist).priority(68),
                command(At::Bottom, "Вложение", Icon::Attach, Cmd::Attach),
                command(At::Bottom, "Рисунок", Icon::Draw, Cmd::Draw),
                compose().when_editing(false),
                Tool::new(At::Secondary, "Формат", Icon::Format, Action::Editor)
                    .editor_command(Cmd::Format)
                    .when_editing(false)
                    .menu_only(),
                command(At::Secondary, "Таблица", Icon::Table, Cmd::Table).menu_only(),
                command(At::Secondary, "Отменить ввод", Icon::Undo, Cmd::Undo).menu_only(),
                command(At::Secondary, "Вернуть ввод", Icon::Redo, Cmd::Redo).menu_only(),
                command(At::Secondary, "Найти в заметке", Icon::Search, Cmd::Find).menu_only(),
                Tool::new(
                    At::Secondary,
                    if note.pinned {
                        "Открепить"
                    } else {
                        "Закрепить"
                    },
                    if note.pinned { Icon::Unpin } else { Icon::Pin },
                    Action::Pin,
                )
                .menu_only(),
                Tool::new(At::Secondary, "Переместить", Icon::Move, Action::Move).menu_only(),
                Tool::new(At::Secondary, "Теги", Icon::Tag, Action::Tags).menu_only(),
                Tool::new(At::Secondary, "Удалить", Icon::Trash, Action::Trash)
                    .destructive()
                    .menu_only(),
            ])
        }
        Page::new("", body).toolbar(tools)
    }
    pub(super) fn screens(&self, cache: &Retained) -> Scene<Action> {
        let sidebar = Page::new(
            "Папки",
            cache.view("folders", self.folders_version, || self.folders()),
        )
        .toolbar([
            Tool::new(At::Navigation, "К списку", Icon::Back, Action::Back).collapsed_only(),
            Tool::new(
                At::Bottom,
                "Новая папка",
                Icon::FolderPlus,
                Action::NewFolder,
            ),
            compose(),
        ]);
        let mut tools = vec![
            Tool::new(At::Navigation, "Папки", Icon::Sidebar, Action::Sidebar),
            Tool::new(At::Secondary, "Сортировка", Icon::Sort, Action::SortBy).group("actions"),
            compose(),
        ];
        if matches!(self.lib.filter,Filter::Folder(id) if id!=0) {
            tools.push(
                Tool::new(
                    At::Secondary,
                    "Переименовать папку",
                    Icon::Folder,
                    Action::RenameFolder,
                )
                .menu_only(),
            );
            tools.push(
                Tool::new(
                    At::Secondary,
                    "Удалить папку",
                    Icon::Trash,
                    Action::RemoveFolder,
                )
                .destructive()
                .menu_only(),
            );
        }
        let content = Page::new(
            self.lib.title(),
            cache.view("list", self.list_version, || self.list()),
        )
        .searchable(Search::new("Поиск", &self.lib.query, Action::Query).submit(Action::First))
        .toolbar(tools);
        let scene: Scene<_> = Split {
            sidebar,
            content,
            detail: self.detail(cache),
            current: self.current,
            show_sidebar: self.sidebar,
            back: Action::Back,
            dismiss: Action::Dismiss,
        }
        .into();
        if let Some(m) = &self.modal {
            scene.sheet(self.sheet(m))
        } else {
            scene
        }
    }
    fn sheet(&self, m: &Modal) -> Sheet<Action> {
        let form =
            |name, title, body| Sheet::new(name, title, body, Action::Cancel, Action::Confirm);
        match m{
            Modal::Folder(id)=>{
                let value=self.draft.trim();
                let duplicate=self.lib.folders.iter().any(|(&i,s)|Some(i)!=*id && value.to_lowercase()==s.to_lowercase());
                let mut fields=vec![View::field("Название папки",&self.draft,Action::Draft)];
                if duplicate{fields.push(View::text("Папка с таким названием уже есть"))}
                form("folder",if id.is_some(){"Переименовать папку"}else{"Новая папка"},View::column(fields))
                    .autofocus().disabled(value.is_empty()||duplicate)
            }
            Modal::Sort=>form("sort","Сортировка",View::picker(
                "Порядок",&self.draft,[("edited","По изменению"),("created","По созданию"),("title","По названию")],Action::Draft,
            )),
            Modal::Tags(_)=>form("tags","Теги",View::column([
                View::field("Теги через запятую",&self.draft,Action::Draft),
                View::text("По этим тегам можно найти заметку в папках и поиске."),
            ])).autofocus(),
            Modal::Move(_)=>form("move","Переместить",View::picker("Папка",&self.draft,
                std::iter::once(("0".into(),"Без папки")).chain(self.lib.folders.iter().map(|(id,name)|(id.to_string(),name.as_str()))),Action::Draft)),
            Modal::RemoveFolder(_)=>form("remove","Удалить папку?",View::text("Все заметки из этой папки сохранятся в разделе «Без папки».")).labels("Отмена","Удалить").destructive(),
            Modal::Erase(_)=>form("erase","Удалить навсегда?",View::text("Заметка и её вложения будут удалены с устройства. Восстановить их будет невозможно.")).labels("Отмена","Удалить").destructive(),
        }
    }
}

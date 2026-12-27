//! Live reference for Sloy components. The previews and their source share
//! the same Rust expression. This crate has no application dependencies.
mod design;
use Action::*;
use design::{Appearance, Editor};
use serde::{Deserialize, Serialize};
use sloy::{
    Column, Page, Placement, Scene, Search, Sheet, Split, State, ToolbarItem as Tool, Transition,
    UiApp, UiEvent, View,
};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Example {
    #[default]
    Segmented,
    Slider,
    Stepper,
    Progress,
    Disclosure,
    Field,
    TextEditor,
    Toggle,
    Switch,
    Picker,
    Labeled,
    Destination,
    Button,
    NavigationLink,
    Motion,
    Modal,
    Windowed,
    Code,
    Theme,
}

#[derive(Clone, Copy)]
struct Entry {
    id: Example,
    title: &'static str,
    section: &'static str,
    symbol: &'static str,
    detail: &'static str,
}

const GROUPS: [&str; 4] = ["Выбор", "Ввод", "Представление", "Навигация"];
macro_rules! entry {
    ($id:ident, $section:expr, $symbol:literal, $detail:literal) => {
        Entry {
            id: Example::$id,
            title: stringify!($id),
            section: GROUPS[$section],
            symbol: $symbol,
            detail: $detail,
        }
    };
}
const INDEX: &[Entry] = &[
    entry!(Segmented, 0, "◫", "Переключатель вариантов"),
    entry!(Picker, 0, "⌄", "Выпадающий список"),
    entry!(Toggle, 0, "✓", "Флажок"),
    entry!(Switch, 0, "◐", "Переключатель настройки"),
    entry!(Field, 1, "T", "Строка с подтверждением"),
    entry!(TextEditor, 1, "¶", "Многострочный текст"),
    entry!(Slider, 1, "⊶", "Ползунок"),
    entry!(Stepper, 1, "±", "Шаг изменения"),
    entry!(Button, 1, "↗", "Кнопка действия"),
    entry!(Progress, 2, "◔", "Индикатор прогресса"),
    entry!(Labeled, 2, "≡", "Подпись и значение"),
    entry!(Disclosure, 2, "⌄", "Раскрывающийся блок"),
    entry!(Windowed, 2, "▤", "Список из 1 000 строк"),
    entry!(Theme, 2, "◑", "Оформление одной секции"),
    entry!(Code, 2, "{}", "Фрагмент исходного кода"),
    entry!(Motion, 2, "◈", "Анимация изменения"),
    entry!(Destination, 3, "→", "Строка с описанием"),
    entry!(NavigationLink, 3, "›", "Переход к разделу"),
    entry!(Modal, 3, "▣", "Модальная форма"),
];

#[derive(Serialize, Deserialize, Debug)]
pub enum Input {
    Select,
    Text,
    Submit,
    Check,
    Expand,
    Value,
    Increment,
    Present,
    Open,
    Choose(u32),
}

#[derive(Serialize, Deserialize, Debug)]
pub enum Action {
    Start,
    Back,
    Hide,
    Groups,
    Category(Option<String>),
    OpenExample(Example),
    Query,
    First,
    Edit(Input),
    Reset,
    Cancel,
    Confirm,
    ShowCode,
    Rename,
    Customize,
    Design(design::Edit),
}

struct Values {
    choice: State<String>,
    value: State<i32>,
    text: State<String>,
    checked: State<bool>,
    expanded: State<bool>,
    counter: State<u32>,
}
impl Default for Values {
    fn default() -> Self {
        Self {
            choice: State::new("day".to_owned()),
            value: State::new(4),
            text: State::default(),
            checked: State::new(true),
            expanded: State::default(),
            counter: State::default(),
        }
    }
}

pub struct Catalog {
    current: Column,
    sidebar: bool,
    category: State<Option<String>>,
    example: State<Example>,
    query: State<String>,
    code: State<bool>,
    values: Values,
    modal: Option<String>,
    appearance: State<Appearance>,
    editor: Option<Editor>,
    event: String,
}
impl Default for Catalog {
    fn default() -> Self {
        Self {
            current: Column::Content,
            sidebar: true,
            category: State::default(),
            example: State::default(),
            query: State::default(),
            code: State::new(true),
            values: Values::default(),
            modal: None,
            appearance: State::default(),
            editor: None,
            event: String::new(),
        }
    }
}

impl Catalog {
    fn results(&self) -> impl Iterator<Item = &'static Entry> + '_ {
        let query = self.query.get().trim().to_lowercase();
        let category = self.category.get().as_deref();
        INDEX.iter().filter(move |entry| {
            category.is_none_or(|value| entry.section == value)
                && (query.is_empty()
                    || entry.title.to_lowercase().contains(&query)
                    || entry.detail.to_lowercase().contains(&query))
        })
    }

    fn select(&mut self, id: Example) {
        if self.example.set(id) {
            self.values = Values::default();
            self.event.clear();
        }
        self.current = Column::Detail;
    }

    fn collection(&self) -> View<Action> {
        let matches: Vec<_> = self.results().collect();
        if matches.is_empty() {
            return View::text("Компонентов с таким названием нет.");
        }
        let groups = GROUPS.into_iter().filter_map(|group| {
            let rows: Vec<_> = matches
                .iter()
                .filter(|entry| entry.section == group)
                .map(|entry| {
                    View::destination(
                        entry.title,
                        entry.detail,
                        entry.symbol,
                        *self.example.get() == entry.id,
                        OpenExample(entry.id),
                    )
                    .key(entry.title)
                })
                .collect();
            (!rows.is_empty()).then(|| View::section(group, rows).key(group))
        });
        View::column(groups)
    }

    fn show(&self) -> (View<Input>, &'static str) {
        use Example::*;
        let values = &self.values;
        macro_rules! preview {
            (View::$method:ident($first:expr, $($arg:expr),+ $(,)?)) => {
                (View::$method($first,$($arg),+),
                   concat!("View::",stringify!($method),"(\n    ",stringify!($first),",\n",$("    ",stringify!($arg),",\n",)+")"))
            };
            ($view:expr) => {
                ($view, stringify!($view))
            };
        }
        match *self.example.get() {
            Segmented => preview!(View::segmented(
                "Период",
                values.choice.get(),
                [("day", "День"), ("week", "Неделя"), ("month", "Месяц")],
                Input::Select
            )),
            Picker => preview!(View::picker(
                "Период",
                values.choice.get(),
                [("day", "День"), ("week", "Неделя"), ("month", "Месяц")],
                Input::Select
            )),
            Toggle => preview!(View::toggle("Готово", *values.checked.get(), Input::Check)),
            Switch => preview!(View::switch(
                "Уведомления",
                *values.checked.get(),
                Input::Check
            )),
            Field => preview!(View::submit_field(
                "Введите текст",
                values.text.get(),
                Input::Text,
                Input::Submit
            )),
            TextEditor => preview!(View::text_editor(
                "Описание",
                values.text.get(),
                Input::Text
            )),
            Stepper => preview!(View::stepper(
                "Значение",
                *values.value.get(),
                0..=10,
                Input::Value
            )),
            Slider => preview!(View::slider(
                "Значение",
                *values.value.get(),
                0..=10,
                Input::Value
            )),
            Progress => preview!(View::column([
                View::progress("Выполнено", *values.value.get() as u32, 10),
                View::slider("Значение", *values.value.get(), 0..=10, Input::Value)
            ])),
            Button => preview!(
                View::button(
                    format!("Нажатий · {}", values.counter.get()),
                    Input::Increment
                )
                .button_style(self.appearance.get().button)
            ),
            Theme => preview!(
                View::column([
                    View::heading("Локальная тема"),
                    View::switch("Уведомления", *values.checked.get(), Input::Check),
                    View::button("Проверить", Input::Increment)
                        .button_style(sloy::ButtonStyle::Tinted),
                ])
                .style("sample-section")
                .theme("paper")
            ),
            Labeled => preview!(View::labeled("Версия", env!("CARGO_PKG_VERSION"))),
            Disclosure => preview!(View::disclosure(
                "Параметры",
                *values.expanded.get(),
                Input::Expand,
                [View::switch(
                    "Уведомления",
                    *values.checked.get(),
                    Input::Check
                )]
            )),
            Code => preview!(View::code("let title = View::text(\"Sloy\");")),
            NavigationLink => {
                preview!(View::navigation_link("Открыть Stepper", false, Input::Open))
            }
            Destination => preview!(View::destination(
                "Stepper",
                "Изменение числа на один шаг",
                "±",
                false,
                Input::Open
            )),
            Modal => preview!(View::button("Показать форму", Input::Present)),
            Windowed => preview!(View::windowed_list(
                "Выберите строку",
                56,
                (1..=1000).map(|n| {
                    View::button(format!("Строка {n}"), Input::Choose(n)).key(n)
                })
            )),
            Motion => preview!(View::column([
                View::heading(format!("Значение · {}", values.counter.get()))
                    .transition(Transition::Slide, values.counter.get()),
                View::button("Изменить", Input::Increment),
            ])),
        }
    }
}

impl UiApp for Catalog {
    type Action = Action;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        if let Some(editor) = &mut self.editor {
            match event {
                UiEvent::Action(Cancel | Back) => self.editor = None,
                UiEvent::Action(Confirm) => {
                    self.appearance.set(editor.draft);
                    self.editor = None;
                }
                other => {
                    return editor.handle(
                        other
                            .filter_map(|action| match action {
                                Design(edit) => Some(edit),
                                _ => None,
                            })
                            .ok_or("Параметр не относится к теме")?,
                    );
                }
            }
            return Ok(());
        }
        if self.modal.is_some() {
            match event {
                UiEvent::Input(Rename, value) => self.modal = Some(value),
                UiEvent::Action(Cancel | Back) => self.modal = None,
                UiEvent::Action(Confirm) => {
                    let name = self.modal.take().unwrap();
                    self.values.text.set(name);
                    self.event = "Action(Confirm)".into();
                }
                _ => return Err("Форма не принимает это действие".into()),
            }
            return Ok(());
        }
        if matches!(
            event,
            UiEvent::Input(Edit(_), _) | UiEvent::Toggle(Edit(_), _) | UiEvent::Action(Edit(_))
        ) {
            self.event = format!("{event:?}").chars().take(180).collect();
        }
        match event {
            UiEvent::Action(Start) => {}
            UiEvent::Action(Customize) => self.editor = Some(Editor::new(*self.appearance.get())),
            UiEvent::Action(Back) => {
                self.current = match self.current {
                    Column::Detail | Column::Sidebar => Column::Content,
                    Column::Content => Column::Sidebar,
                }
            }
            UiEvent::Action(Groups) => {
                self.sidebar = !self.sidebar;
                self.current = Column::Sidebar;
            }
            UiEvent::Action(Hide) => self.current = Column::Content,
            UiEvent::Action(Category(category)) => {
                self.category.set(category);
                self.query.set(String::new());
                self.current = Column::Content;
            }
            UiEvent::Input(Query, query) => {
                self.query.set(query);
            }
            UiEvent::Action(First) => {
                let first = self.results().next().map(|entry| entry.id);
                if let Some(id) = first {
                    self.select(id)
                }
            }
            UiEvent::Action(OpenExample(id)) => self.select(id),
            UiEvent::Action(Reset) => {
                self.values = Values::default();
                self.event.clear();
            }
            UiEvent::Toggle(ShowCode, expand) => {
                self.code.set(expand);
            }
            UiEvent::Input(Edit(Input::Value), s) => {
                let n = s.parse::<i32>().map_err(|_| "Ожидалось число")?;
                self.values.value.set(n.clamp(0, 10));
            }
            UiEvent::Input(Edit(Input::Select), s) => {
                self.values.choice.set(s);
            }
            UiEvent::Input(Edit(Input::Text), s) => {
                self.values.text.set(s);
            }
            UiEvent::Toggle(Edit(Input::Check), b) => {
                self.values.checked.set(b);
            }
            UiEvent::Toggle(Edit(Input::Expand), b) => {
                self.values.expanded.set(b);
            }
            UiEvent::Action(Edit(Input::Increment)) => {
                self.values.counter.update(|n| *n = n.saturating_add(1))
            }
            UiEvent::Action(Edit(Input::Submit | Input::Choose(_))) => {}
            UiEvent::Action(Edit(Input::Open)) => self.select(Example::Stepper),
            UiEvent::Action(Edit(Input::Present)) => {
                self.modal = Some(self.values.text.get().clone())
            }
            _ => return Err("Неизвестное событие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        let sidebar = Page::new(
            "Sloy",
            View::column([
                View::list([View::navigation_link(
                    "Все компоненты",
                    self.category.get().is_none(),
                    Category(None),
                )]),
                View::section(
                    "Разделы",
                    GROUPS.map(|title| {
                        View::navigation_link(
                            title,
                            self.category.get().as_deref() == Some(title),
                            Category(Some(title.into())),
                        )
                    }),
                ),
                View::button("Оформление", Customize).button_style(sloy::ButtonStyle::Tinted),
                View::labeled("Версия", env!("CARGO_PKG_VERSION")),
            ]),
        );
        let content = Page::new(
            self.category.get().as_deref().unwrap_or("Компоненты"),
            View::component("index", || self.collection()),
        )
        .toolbar([
            Tool::new(Placement::Navigation, "Разделы", "☰", Groups),
            Tool::new(Placement::Secondary, "Оформление", "◐", Customize).collapsed_only(),
        ])
        .searchable(Search::new("Найти компонент", self.query.get(), Query).submit(First));
        let entry = INDEX
            .iter()
            .find(|item| item.id == *self.example.get())
            .unwrap();
        let preview = View::component("preview", || {
            let (sample, code) = self.show();
            View::column([
                View::text(entry.detail),
                View::section("Пример", [sample.map(Edit)]),
                View::list([View::disclosure(
                    "Код на Rust",
                    *self.code.get(),
                    ShowCode,
                    [View::copyable_code(
                        code,
                        ["Копировать", "Скопировано", "Текст выделен"],
                    )],
                )]),
            ])
        });
        let detail = Page::new(
            entry.title,
            View::column([
                preview.transition(Transition::Fade, entry.title),
                View::section(
                    "Последнее событие",
                    [View::code(if self.event.is_empty() {
                        "—"
                    } else {
                        &self.event
                    })],
                ),
            ]),
        )
        .toolbar([
            Tool::new(Placement::Navigation, "Компоненты", "‹", Back).collapsed_only(),
            Tool::new(Placement::Secondary, "Оформление", "◐", Customize),
            Tool::new(Placement::Secondary, "Сбросить", "↺", Reset),
        ]);
        let scene: Scene<_> = Split {
            sidebar,
            content,
            detail,
            current: self.current,
            show_sidebar: self.sidebar,
            back: Back,
            dismiss: Hide,
        }
        .into();
        if let Some(editor) = &self.editor {
            return scene
                .sheet(Sheet::new(
                    "design",
                    "Оформление",
                    editor.body().map(Design),
                    Cancel,
                    Confirm,
                ))
                .theme(editor.draft.theme());
        }
        let scene = scene.theme(self.appearance.get().theme());
        if let Some(value) = &self.modal {
            scene.sheet(
                Sheet::new(
                    "example",
                    "Модальная форма",
                    View::field("Название", value, Rename),
                    Cancel,
                    Confirm,
                )
                .disabled(value.trim().is_empty())
                .autofocus(),
            )
        } else {
            scene
        }
    }
}

sloy::export!(Catalog, reactive);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_example_has_live_rust_and_a_plain_host_fallback() {
        let mut catalog = Catalog::default();
        for entry in INDEX {
            catalog.select(entry.id);
            let (_, code) = catalog.show();
            assert!(code.contains("View::"));
            let value = serde_json::to_string(&catalog.body()).unwrap();
            assert!(!value.contains("\"kind\":\"retained\""));
            assert!(value.contains(entry.title));
        }
    }
}

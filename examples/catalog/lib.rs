//! Live reference for Sloy components. The previews and their source share
//! the same Rust expression. This crate has no application dependencies.
mod card {
    include!("snippets/card.rs");
}
mod design;
use Action::*;
use design::{Appearance, Editor};
use serde::{Deserialize, Serialize};
use sloy::{
    Align, Anchor, Column, Insets, Page, Placement, Scene, Search, Sheet, Split, State, Surface,
    TextStyle, ToolbarItem as Tool, Transition, UiApp, UiEvent, View,
};

include!("snippets/alert.rs");
include!("snippets/tabs.rs");

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Example {
    #[default]
    Segmented,
    Slider,
    Stepper,
    Progress,
    Disclosure,
    Field,
    FormField,
    TextEditor,
    DocumentEditor,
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
    LazyList,
    MeasuredList,
    Code,
    CopyableText,
    Theme,
    ColorPicker,
    FilterChips,
    EmptyState,
    Notice,
    MeshGradient,
    Image,
    Avatar,
    DatePicker,
    TimePicker,
    Label,
    Badge,
    ActivityIndicator,
    Menu,
    Alert,
    Tabs,
    Row,
    Column,
    ZStack,
    Grid,
    Flex,
    Padding,
    Card,
}

#[derive(Clone, Copy)]
struct Entry {
    id: Example,
    title: &'static str,
    section: &'static str,
    symbol: &'static str,
    detail: &'static str,
}

const GROUPS: [&str; 5] = ["Выбор", "Ввод", "Представление", "Навигация", "Компоновка"];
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
    entry!(FilterChips, 0, "☷", "Фильтры с множественным выбором"),
    entry!(ColorPicker, 0, "◈", "Цвет и ввод HEX"),
    entry!(DatePicker, 0, "◫", "Дата в календаре"),
    entry!(TimePicker, 0, "◷", "Выбор времени"),
    entry!(Field, 1, "T", "Строка с подтверждением"),
    entry!(FormField, 1, "T", "Подпись, подсказка и ошибка ввода"),
    entry!(TextEditor, 1, "¶", "Многострочный текст"),
    entry!(DocumentEditor, 1, "¶", "Форматирование и чек-листы"),
    entry!(Slider, 1, "⊶", "Ползунок"),
    entry!(Stepper, 1, "±", "Шаг изменения"),
    entry!(Button, 1, "↗", "Кнопка действия"),
    entry!(Menu, 1, "≡", "Меню действий"),
    entry!(Label, 2, "A", "Подпись с символом"),
    entry!(EmptyState, 2, "▱", "Пустое состояние и действие"),
    entry!(Image, 2, "▧", "Изображение с обрезкой или целиком"),
    entry!(Avatar, 2, "◉", "Фото и инициалы профиля"),
    entry!(MeshGradient, 2, "◈", "Мягкий градиент с анимацией"),
    entry!(Notice, 2, "ⓘ", "Сообщение с повтором"),
    entry!(Badge, 2, "ⓘ", "Счётчик в строке"),
    entry!(
        ActivityIndicator,
        2,
        "◌",
        "Загрузка без известной длительности"
    ),
    entry!(Alert, 2, "!", "Предупреждение и подтверждение"),
    entry!(Progress, 2, "◔", "Индикатор прогресса"),
    entry!(Labeled, 2, "≡", "Подпись и значение"),
    entry!(Disclosure, 2, "⌄", "Раскрывающийся блок"),
    entry!(LazyList, 2, "☰", "Список из 100 000 строк"),
    entry!(MeasuredList, 2, "↕", "Список с переменной высотой строк"),
    entry!(Windowed, 2, "▤", "Список из 1 000 строк"),
    entry!(Theme, 2, "◑", "Оформление одной секции"),
    entry!(CopyableText, 2, "⧉", "Текст с кнопкой копирования"),
    entry!(Code, 2, "{}", "Фрагмент исходного кода"),
    entry!(Motion, 2, "◈", "Анимация изменения"),
    entry!(Destination, 3, "→", "Строка с описанием"),
    entry!(NavigationLink, 3, "›", "Переход к разделу"),
    entry!(Tabs, 3, "▥", "Панель вкладок и разделы"),
    entry!(Modal, 3, "▣", "Модальная форма"),
    entry!(Row, 4, "↔", "Строка и свободное место"),
    entry!(Column, 4, "↕", "Колонка с интервалом"),
    entry!(ZStack, 4, "▣", "Наложение слоёв"),
    entry!(Grid, 4, "⊞", "Адаптивная сетка"),
    entry!(Flex, 4, "⇆", "Ширина в пропорции 1 к 2"),
    entry!(Padding, 4, "□", "Порядок модификаторов"),
    entry!(Card, 4, "◱", "Одна карточка на четырёх языках"),
];

#[derive(Serialize, Deserialize, Debug)]
pub enum Input {
    Select,
    Date,
    Time,
    Sort(bool),
    Tag(usize),
    Retry,
    ShowAlert,
    ShowTabs,
    Color,
    Text,
    Submit,
    Check,
    Expand,
    ExpandRow(u32),
    Value,
    Increment,
    Present,
    Open,
    Choose(u32),
    Range,
    Document,
    Command,
}

#[derive(Serialize, Deserialize, Debug)]
pub enum Action {
    Start,
    Back,
    Hide,
    Groups,
    Category(Option<String>),
    OpenExample(Example),
    Tab(bool),
    Query,
    First,
    Edit(Input),
    Reset,
    Cancel,
    Confirm,
    ShowCode,
    Language,
    Rename,
    Customize,
    Design(design::Edit),
}

struct Values {
    choice: State<String>,
    date: State<String>,
    time: State<String>,
    color: State<u32>,
    range: State<sloy::ListRange>,
    open_row: State<Option<u32>>,
    language: State<String>,
    value: State<i32>,
    text: State<String>,
    submitted: State<Option<String>>,
    document: sloy::Document,
    session: State<()>,
    checked: State<bool>,
    tags: State<[bool; 4]>,
    expanded: State<bool>,
    counter: State<u32>,
}
impl Default for Values {
    fn default() -> Self {
        Self {
            choice: State::new("day".to_owned()),
            date: State::new("2027-03-18".into()),
            time: State::new("09:30".into()),
            range: State::default(),
            open_row: State::new(Some(1)),
            color: State::new(sloy::colors::hig::BLUE[0]),
            language: State::new("rust".into()),
            value: State::new(4),
            text: State::default(),
            submitted: State::default(),
            document: sloy::Document::new([
                sloy::Block::new(1, sloy::BlockStyle::Heading, "Встреча"),
                sloy::Block::check(2, "Проверить макет", true),
                sloy::Block::check(3, "Собрать отзывы", false),
            ])
            .unwrap(),
            session: State::default(),
            checked: State::new(true),
            tags: State::new([true, false, false, false]),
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
    alert: bool,
    tab: Option<bool>,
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
            alert: false,
            tab: None,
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
                    || (!query.is_empty()
                        && match entry.id {
                            Example::Tabs => "tabview tabbar navigationbar",
                            Example::ActivityIndicator => {
                                "progressview circularprogressindicator spinner"
                            }
                            Example::EmptyState => "contentunavailableview placeholder empty state",
                            Example::FilterChips => "filterchip choicechip chipgroup",
                            Example::FormField => "textfield textformfield outlinedtextfield поле форма валидация клавиатура",
                            Example::Image => "asyncimage image.network фото картинка",
                            Example::Avatar => "circleavatar monogram аватар",
                            Example::MeshGradient => "shader glsl webgl шейдер фон",
                            Example::Notice => "materialbanner banner status retry",
                            Example::Alert => "alertdialog confirmationdialog",
                            Example::Menu => "dropdownmenu popupmenubutton",
                            Example::Row => "hstack spacer",
                            Example::Column => "vstack",
                            Example::ZStack => "box stack positioned",
                            Example::MeasuredList => {
                                "rowheight estimated lazycolumn listview.builder переносы"
                            }
                            Example::Grid => "lazyvgrid lazyverticalgrid gridview",
                            Example::Flex => "expanded flexible weight",
                            Example::Padding => "insets modifier",
                            Example::Card => "swiftui jetpack compose flutter перенос",
                            _ => "",
                        }
                        .contains(&query))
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
                    .style(entry.title)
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
            (View::$method:ident($label:expr, $value:expr, [$(($id:literal, $text:literal)),+ $(,)?], $on:expr $(,)?)) => {
                (
                    View::$method($label, $value, [$(($id, $text)),+], $on),
                    concat!(
                        "View::", stringify!($method), "(\n    ", stringify!($label),
                        ",\n    ", stringify!($value), ",\n    [\n",
                        $("        ", stringify!(($id, $text)), ",\n",)+
                        "    ],\n    ", stringify!($on), ",\n)"
                    )
                )
            };
            // For nested views, compile and display the same formatted
            // expression. stringify! would lose its line breaks.
            (file $name:literal) => {
                (
                    include!(concat!("snippets/", $name, ".rs")),
                    include_str!(concat!("snippets/", $name, ".rs")).trim_end(),
                )
            };
            (View::$method:ident($first:expr $(, $arg:expr)* $(,)?)) => {
                (View::$method($first $(,$arg)*),
                   concat!("View::",stringify!($method),"(\n    ",stringify!($first),",\n",$("    ",stringify!($arg),",\n",)*")"))
            };
            ($view:expr) => {
                ($view, stringify!($view))
            };
        }
        match *self.example.get() {
            FilterChips => preview!(file "filters"),
            EmptyState => preview!(file "empty"),
            Image => preview!(file "image"),
            Avatar => preview!(file "avatar"),
            MeshGradient => preview!(file "mesh"),
            Notice => preview!(file "notice"),
            DatePicker => preview!(file "date"),
            TimePicker => preview!(View::time_picker("Начало", values.time.get(), Input::Time)),
            Label => preview!(View::label("Избранное", sloy::Icon::Star)),
            Badge => preview!(file "badge"),
            Menu => preview!(file "menu"),
            ActivityIndicator => preview!(View::activity_indicator("Загрузка…")),
            Alert => (alert_button(), include_str!("snippets/alert.rs")),
            Tabs => (
                View::button("Открыть вкладки", Input::ShowTabs),
                include_str!("snippets/tabs.rs"),
            ),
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
            FormField => preview!(file "form"),
            DocumentEditor => preview!(file "document"),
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
            Row => preview!(file "row"),
            Column => preview!(file "column"),
            ZStack => preview!(file "zstack"),
            Grid => preview!(file "grid"),
            Padding => preview!(file "padding"),
            Flex => preview!(file "flex"),
            Card => (
                card::card(*values.counter.get(), Input::Increment),
                include_str!("snippets/card.rs").trim_end(),
            ),
            ColorPicker => preview!(View::color_picker(
                "Цвет",
                *values.color.get(),
                Input::Color
            )),
            Progress => preview!(file "progress"),
            Button => preview!(file "button"),
            Theme => preview!(file "theme"),
            Labeled => preview!(View::labeled("Версия", env!("CARGO_PKG_VERSION"))),
            Disclosure => preview!(file "disclosure"),
            CopyableText => preview!(file "copyable"),
            Code => preview!(View::code("let n = 42;")),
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
            LazyList => preview!(file "lazy"),
            MeasuredList => preview!(file "measured"),
            Windowed => preview!(file "windowed"),
            Motion => preview!(file "motion"),
        }
    }
}

impl UiApp for Catalog {
    type Action = Action;

    fn handle(&mut self, event: UiEvent<Action>) -> Result<(), String> {
        if self.alert {
            self.event = format!("{event:?}");
            self.alert = false;
            return Ok(());
        }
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
        if !matches!(
            event,
            UiEvent::Input(Edit(Input::Range | Input::Document), _)
        ) && matches!(
            event,
            UiEvent::Input(Edit(_), _) | UiEvent::Toggle(Edit(_), _) | UiEvent::Action(Edit(_))
        ) {
            self.event = format!("{event:?}").chars().take(180).collect();
        }
        match event {
            UiEvent::Action(Start) => {}
            UiEvent::Action(Edit(Input::ShowAlert)) => self.alert = true,
            UiEvent::Action(Edit(Input::ShowTabs)) => self.tab = Some(false),
            UiEvent::Action(Tab(value)) => self.tab = Some(value),
            UiEvent::Action(Back) if self.tab.is_some() => self.tab = None,
            UiEvent::Input(Edit(Input::Date), value) => {
                self.values.date.set(value);
            }
            UiEvent::Input(Edit(Input::Time), value) => {
                self.values.time.set(value);
            }
            UiEvent::Action(Edit(Input::Sort(value))) => {
                self.values.checked.set(value);
            }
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
            UiEvent::Input(Edit(Input::Document), payload) => {
                let change = self.values.document.apply(&payload)?;
                self.event = format!(
                    "Input(Document)\nАбзац {} · заменено {} · вставлено {}",
                    change.at + 1,
                    change.removed,
                    change.inserted
                );
            }
            UiEvent::Input(Edit(Input::Range), s) => {
                self.values.range.set(sloy::ListRange::parse(&s)?);
            }
            UiEvent::Input(Edit(Input::Value), s) => {
                let n = s.parse::<i32>().map_err(|_| "Ожидалось число")?;
                self.values.value.set(n.clamp(0, 10));
            }
            UiEvent::Input(Language, s)
                if matches!(s.as_str(), "rust" | "swift" | "compose" | "flutter") =>
            {
                self.values.language.set(s);
            }
            UiEvent::Input(Edit(Input::Color), s) => {
                let hex = s
                    .strip_prefix('#')
                    .filter(|v| v.len() == 6)
                    .ok_or("Неверный цвет")?;
                self.values
                    .color
                    .set(u32::from_str_radix(hex, 16).map_err(|_| "Неверный HEX")?);
            }
            UiEvent::Input(Edit(Input::Select), s) => {
                self.values.choice.set(s);
            }
            UiEvent::Input(Edit(Input::Text), s) => {
                self.values.text.set(s);
            }
            UiEvent::Toggle(Edit(Input::Tag(i)), b) if i < 3 => {
                self.values.tags.update(|tags| tags[i] = b);
            }
            UiEvent::Action(Edit(Input::Retry)) => {
                self.values.checked.set(false);
            }
            UiEvent::Toggle(Edit(Input::Check), b) => {
                self.values.checked.set(b);
            }
            UiEvent::Toggle(Edit(Input::ExpandRow(n)), b) => {
                self.values.open_row.set(b.then_some(n));
            }
            UiEvent::Toggle(Edit(Input::Expand), b) => {
                self.values.expanded.set(b);
            }
            UiEvent::Action(Edit(Input::Increment)) => {
                self.values.counter.update(|n| *n = n.saturating_add(1))
            }
            UiEvent::Action(Edit(Input::Submit)) => {
                self.values
                    .submitted
                    .set(Some(self.values.text.get().clone()));
            }
            UiEvent::Action(Edit(Input::Command | Input::Choose(_))) => {}
            UiEvent::Action(Edit(Input::Open)) => self.select(Example::Stepper),
            UiEvent::Action(Edit(Input::Present)) => {
                self.modal = Some(self.values.text.get().clone())
            }
            _ => return Err("Неизвестное событие".into()),
        }
        Ok(())
    }

    fn body(&self) -> Scene<Action> {
        if let Some(saved) = self.tab {
            return tab_example(saved).theme(self.appearance.get().theme());
        }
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
        )
        .toolbar([Tool::new(Placement::Navigation, "К списку", "›", Back).collapsed_only()]);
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
            let sample = sample.map(Edit);
            let mut sources = Vec::with_capacity(2);
            let source = if entry.id == Example::Card {
                let language = self.values.language.get().as_str();
                sources.push(View::picker(
                    "Язык",
                    language,
                    [
                        ("rust", "Rust · Sloy"),
                        ("swift", "SwiftUI"),
                        ("compose", "Jetpack Compose"),
                        ("flutter", "Flutter"),
                    ],
                    Language,
                ));
                match language {
                    "swift" => include_str!("snippets/card.swift").trim_end(),
                    "compose" => include_str!("snippets/card.kt").trim_end(),
                    "flutter" => include_str!("snippets/card.dart").trim_end(),
                    _ => code,
                }
            } else {
                code
            };
            sources.push(View::copyable_code(
                source,
                ["Копировать", "Скопировано", "Текст выделен"],
            ));
            View::column([
                View::text(entry.detail),
                if matches!(
                    entry.id,
                    Example::Windowed
                        | Example::LazyList
                        | Example::MeasuredList
                        | Example::Card
                        | Example::MeshGradient
                        | Example::Image
                ) {
                    sample
                } else {
                    View::section("Пример", [sample])
                },
                View::disclosure(
                    if entry.id == Example::Card {
                        "Код компонента"
                    } else {
                        "Код на Rust"
                    },
                    *self.code.get(),
                    ShowCode,
                    sources,
                )
                .style("example-code"),
            ])
        });
        let mut tools = vec![
            Tool::new(Placement::Navigation, "Компоненты", "‹", Back).collapsed_only(),
            Tool::new(Placement::Secondary, "Оформление", "◐", Customize),
            Tool::new(Placement::Secondary, "Сбросить", "↺", Reset),
        ];
        if entry.id == Example::DocumentEditor {
            use sloy::{EditorCommand as Command, Icon};
            for (label, icon, cmd) in [
                ("Формат", Icon::Format, Command::Format),
                ("Чек-лист", Icon::Checklist, Command::Checklist),
                ("Отменить ввод", Icon::Undo, Command::Undo),
            ] {
                tools.push(
                    Tool::new(Placement::Bottom, label, icon, Edit(Input::Command))
                        .editor_command(cmd),
                )
            }
            tools.push(
                Tool::new(
                    Placement::Confirmation,
                    "Готово",
                    Icon::Done,
                    Edit(Input::Command),
                )
                .editor_command(Command::Done)
                .when_editing(true),
            );
        }
        let detail = Page::new(
            entry.title,
            View::column([
                preview,
                View::section(
                    "Последнее событие",
                    [View::code(if self.event.is_empty() {
                        "—"
                    } else {
                        &self.event
                    })],
                ),
            ])
            .key(entry.title)
            .transition(Transition::Fade, entry.title),
        )
        .toolbar(tools);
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
                .theme(editor.draft.controls());
        }
        let scene = scene.theme(self.appearance.get().theme());
        if self.alert {
            return alert_example(scene);
        }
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
            for line in code.lines() {
                assert!(
                    line.chars().count() <= 35,
                    "Line too wide for mobile: {line}"
                );
            }
            let value = serde_json::to_string(&catalog.body()).unwrap();
            assert!(!value.contains("\"kind\":\"retained\""));
            assert!(value.contains(entry.title));
        }
    }
}

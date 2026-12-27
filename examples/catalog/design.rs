//! The editor itself is an ordinary Sloy form. Only the selected appearance
//! is committed; cancellation drops the draft and restores the scene.
use serde::{Deserialize, Serialize};
use sloy::{ButtonStyle, Theme, UiEvent, View};

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Palette {
    #[default]
    Iris,
    Forest,
    Paper,
}
impl Palette {
    fn name(self) -> &'static str {
        match self {
            Self::Iris => "iris",
            Self::Forest => "forest",
            Self::Paper => "paper",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Appearance {
    palette: Palette,
    radius: u8,
    spacing: u8,
    height: u8,
    pub button: ButtonStyle,
}

impl Default for Appearance {
    fn default() -> Self {
        Self::preset(Palette::Iris)
    }
}

impl Appearance {
    fn preset(palette: Palette) -> Self {
        let (radius, spacing, height) = match palette {
            Palette::Iris => (16, 18, 44),
            Palette::Forest => (22, 22, 48),
            Palette::Paper => (6, 14, 46),
        };
        Self {
            palette,
            radius,
            spacing,
            height,
            button: ButtonStyle::Prominent,
        }
    }
    pub fn theme(self) -> Theme {
        Theme::new(self.palette.name())
            .radius(self.radius)
            .spacing(self.spacing)
            .control_height(self.height)
    }
    fn code(self) -> String {
        format!(
            r#"use sloy::{{
    ButtonStyle, Theme, View,
}};

pub fn theme() -> Theme {{
    Theme::new("{}")
        .radius({})
        .spacing({})
        .control_height({})
}}

pub fn action<M>(
    event: M,
) -> View<M> {{
    let kind =
        ButtonStyle::{:?};
    View::button(
        "Применить", event,
    )
    .button_style(kind)
    .theme(theme())
}}"#,
            self.palette.name(),
            self.radius,
            self.spacing,
            self.height,
            self.button
        )
    }
}

#[derive(Serialize, Deserialize, Debug)]
pub enum Edit {
    Palette,
    Radius,
    Spacing,
    Height,
    Button,
    Preview,
    Reset,
    Source,
}

const BUTTONS: [(ButtonStyle, &str, &str); 5] = [
    (ButtonStyle::Prominent, "prominent", "Акцентная"),
    (ButtonStyle::Tinted, "tinted", "С оттенком"),
    (ButtonStyle::Bordered, "bordered", "Контурная"),
    (ButtonStyle::Plain, "plain", "Текстовая"),
    (ButtonStyle::Destructive, "destructive", "Удаление"),
];

#[derive(Default)]
pub struct Editor {
    pub draft: Appearance,
    presses: u32,
    source: bool,
}
impl Editor {
    pub fn new(draft: Appearance) -> Self {
        Self {
            draft,
            ..Self::default()
        }
    }

    pub fn handle(&mut self, event: UiEvent<Edit>) -> Result<(), String> {
        let number = |s: String| s.parse::<u8>().map_err(|_| "Неверный размер");
        match event {
            UiEvent::Input(Edit::Palette, name) => {
                let palette = match name.as_str() {
                    "iris" => Palette::Iris,
                    "forest" => Palette::Forest,
                    "paper" => Palette::Paper,
                    _ => return Err("Неизвестная тема".into()),
                };
                self.draft = Appearance {
                    button: self.draft.button,
                    ..Appearance::preset(palette)
                };
            }
            UiEvent::Input(Edit::Button, id) => {
                self.draft.button = BUTTONS
                    .iter()
                    .find(|(_, key, _)| *key == id)
                    .ok_or("Неизвестный стиль")?
                    .0;
            }
            UiEvent::Input(Edit::Radius, text) => self.draft.radius = number(text)?.min(30),
            UiEvent::Input(Edit::Spacing, text) => self.draft.spacing = number(text)?.clamp(8, 30),
            UiEvent::Input(Edit::Height, text) => self.draft.height = number(text)?.clamp(44, 64),
            UiEvent::Action(Edit::Preview) => self.presses = self.presses.saturating_add(1),
            UiEvent::Action(Edit::Reset) => self.draft = Appearance::default(),
            UiEvent::Toggle(Edit::Source, open) => self.source = open,
            _ => return Err("Неизвестный параметр".into()),
        }
        Ok(())
    }

    pub fn body(&self) -> View<Edit> {
        let design = self.draft;
        let id = BUTTONS
            .iter()
            .find(|(variant, _, _)| *variant == design.button)
            .unwrap()
            .1;
        let label = if self.presses == 0 {
            "Попробовать".to_owned()
        } else {
            format!("Нажатий · {}", self.presses)
        };
        View::column([
            View::segmented(
                "Палитра",
                design.palette.name(),
                [("iris", "Ирис"), ("forest", "Хвоя"), ("paper", "Бумага")],
                Edit::Palette,
            ),
            View::column([
                View::heading("Пример оформления"),
                View::button(label, Edit::Preview)
                    .button_style(design.button)
                    .style("sample-button"),
            ])
            .style("design-preview"),
            View::column([
                View::picker(
                    "Стиль кнопки",
                    id,
                    BUTTONS.map(|(_, key, label)| (key, label)),
                    Edit::Button,
                ),
                View::slider("Скругление", i32::from(design.radius), 0..=30, Edit::Radius),
                View::slider("Интервал", i32::from(design.spacing), 8..=30, Edit::Spacing),
                View::slider(
                    "Высота кнопки",
                    i32::from(design.height),
                    44..=64,
                    Edit::Height,
                ),
            ])
            .style("design-controls"),
            View::disclosure(
                "Код для проекта",
                self.source,
                Edit::Source,
                [
                    View::text("Сохраните в src/design.rs. В корне библиотеки добавьте mod design; и примените .theme(design::theme()) к сцене."),
                    View::copyable_code(
                        design.code(),
                        ["Копировать", "Скопировано", "Текст выделен"],
                    ),
                ],
            ),
            View::button("Вернуть исходный вид", Edit::Reset).button_style(ButtonStyle::Plain),
        ])
        .style("design-form")
    }
}

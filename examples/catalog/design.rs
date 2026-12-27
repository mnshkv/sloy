//! Both editors use the same defaults and export the same Rust source.
use serde::{Deserialize, Serialize};
use sloy::{ButtonStyle, ColorRole, Theme, UiEvent, View, colors};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
struct Preset {
    radius: u8,
    spacing: u8,
    height: u8,
    colors: BTreeMap<String, [String; 2]>,
    swatches: Vec<[String; 3]>,
}

static PRESETS: LazyLock<BTreeMap<String, Preset>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("palettes.json")).expect("built-in palettes")
});

const ROLES: [(ColorRole, &str, &str); 12] = [
    (ColorRole::Accent, "accent", "Акцент"),
    (ColorRole::OnAccent, "onAccent", "Текст на акценте"),
    (ColorRole::Background, "background", "Фон"),
    (ColorRole::Panel, "panel", "Поверхность"),
    (ColorRole::Text, "text", "Текст"),
    (ColorRole::Muted, "muted", "Подписи"),
    (ColorRole::Divider, "divider", "Разделитель"),
    (ColorRole::Danger, "danger", "Ошибка"),
    (ColorRole::OnDanger, "onDanger", "Текст ошибки"),
    (ColorRole::Outline, "outline", "Контур"),
    (
        ColorRole::SecondaryContainer,
        "secondaryContainer",
        "Фон выделения",
    ),
    (
        ColorRole::OnSecondaryContainer,
        "onSecondaryContainer",
        "Текст выделения",
    ),
];

fn hex(value: &str) -> u32 {
    u32::from_str_radix(value, 16).expect("built-in color")
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Appearance {
    name: &'static str,
    radius: u8,
    spacing: u8,
    height: u8,
    pub button: ButtonStyle,
    colors: [Option<[u32; 2]>; ROLES.len()],
}

impl Default for Appearance {
    fn default() -> Self {
        Self::preset("hig")
    }
}
impl Appearance {
    fn preset(name: &'static str) -> Self {
        let preset = &PRESETS[name];
        Self {
            name,
            radius: preset.radius,
            spacing: preset.spacing,
            height: preset.height,
            button: ButtonStyle::Prominent,
            colors: [None; ROLES.len()],
        }
    }
    pub fn controls(self) -> Theme {
        Theme::new(self.name)
    }
    pub fn theme(self) -> Theme {
        let mut theme = Theme::new(self.name)
            .radius(self.radius)
            .spacing(self.spacing)
            .control_height(self.height);
        for ((role, _, _), pair) in ROLES.into_iter().zip(self.colors) {
            if let Some(pair) = pair {
                theme = theme.color_pair(role, pair)
            }
        }
        theme
    }
    fn pair(&self, index: usize) -> [u32; 2] {
        if let Some(pair) = self.colors[index] {
            return pair;
        }
        let (role, key, _) = ROLES[index];
        let background = match role {
            ColorRole::OnAccent => Some(ColorRole::Accent),
            ColorRole::OnDanger => Some(ColorRole::Danger),
            ColorRole::OnSecondaryContainer => Some(ColorRole::SecondaryContainer),
            _ => None,
        };
        if let Some(pair) = background
            .and_then(|bg| ROLES.iter().position(|v| v.0 == bg))
            .and_then(|i| self.colors[i])
        {
            return pair.map(colors::contrasting_ink);
        }
        PRESETS[self.name].colors[key].each_ref().map(|c| hex(c))
    }
    fn code(self) -> String {
        let mut extra = String::new();
        let mut imports = "";
        for ((role, _, _), color) in ROLES.into_iter().zip(self.colors) {
            let Some([light, dark]) = color else { continue };
            if role == ColorRole::Accent {
                extra.push_str("\n        .accent(")
            } else {
                imports = "use sloy::ColorRole;\n";
                extra.push_str(&format!(
                    "\n        .color(\n            ColorRole::{role:?},"
                ))
            }
            extra.push_str(&format!(
                "\n            0x{light:06x}, 0x{dark:06x},\n        )"
            ));
        }
        format!(
            r#"{imports}use sloy::{{
    ButtonStyle, Theme, View,
}};

pub fn theme() -> Theme {{
    Theme::{}()
        .radius({})
        .spacing({})
        .control_height({}){extra}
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
            self.name, self.radius, self.spacing, self.height, self.button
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
    Colors,
    Role,
    Swatch,
    Light,
    Dark,
    ResetRole,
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
    colors: bool,
    role: usize,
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
                let preset = match name.as_str() {
                    "hig" => "hig",
                    "material3" => "material3",
                    _ => return Err("Неизвестная тема".into()),
                };
                self.draft = Appearance {
                    button: self.draft.button,
                    colors: self.draft.colors,
                    ..Appearance::preset(preset)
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
            UiEvent::Input(Edit::Role, key) => {
                self.role = ROLES
                    .iter()
                    .position(|(_, k, _)| *k == key)
                    .ok_or("Неизвестная роль")?;
            }
            UiEvent::Input(Edit::Swatch, id) if id.is_empty() => {}
            UiEvent::Input(Edit::Swatch, id) => {
                let [_, a, b] = PRESETS[self.draft.name]
                    .swatches
                    .get(usize::from(number(id)?))
                    .ok_or("Неизвестный цвет")?;
                self.draft.colors[self.role] = Some([hex(a), hex(b)]);
            }
            UiEvent::Input(mode @ (Edit::Light | Edit::Dark), text) => {
                let value = text
                    .strip_prefix('#')
                    .filter(|s| s.len() == 6 && s.bytes().all(|c| c.is_ascii_hexdigit()))
                    .ok_or("Неверный цвет")?;
                let mut pair = self.draft.pair(self.role);
                pair[usize::from(matches!(mode, Edit::Dark))] = hex(value);
                self.draft.colors[self.role] = Some(pair);
            }
            UiEvent::Action(Edit::ResetRole) => self.draft.colors[self.role] = None,
            UiEvent::Action(Edit::Preview) => self.presses = self.presses.saturating_add(1),
            UiEvent::Action(Edit::Reset) => self.draft = Appearance::default(),
            UiEvent::Toggle(Edit::Source, open) => self.source = open,
            UiEvent::Toggle(Edit::Colors, open) => self.colors = open,
            _ => return Err("Неизвестный параметр".into()),
        }
        Ok(())
    }
    fn color_controls(&self) -> View<Edit> {
        let preset = &PRESETS[self.draft.name];
        let [a, b] = self.draft.pair(self.role);
        let selected = preset
            .swatches
            .iter()
            .position(|[_, light, dark]| hex(light) == a && hex(dark) == b)
            .map(|i| i.to_string())
            .unwrap_or_default();
        let custom = if self.draft.colors[self.role].is_some() {
            "Свой цвет"
        } else {
            "По умолчанию"
        };
        let options = std::iter::once((String::new(), custom)).chain(
            preset
                .swatches
                .iter()
                .enumerate()
                .map(|(i, [label, _, _])| (i.to_string(), label.as_str())),
        );
        View::disclosure(
            "Свои цвета",
            self.colors,
            Edit::Colors,
            [
                View::picker(
                    "Роль",
                    ROLES[self.role].1,
                    ROLES.map(|(_, key, label)| (key, label)),
                    Edit::Role,
                ),
                View::picker("Палитра", selected, options, Edit::Swatch),
                View::color_picker("Светлый", a, Edit::Light),
                View::color_picker("Тёмный", b, Edit::Dark),
                View::button("Сбросить цвет", Edit::ResetRole).button_style(ButtonStyle::Plain),
            ],
        )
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
        let save_tip = "Сохраните в src/design.rs. В корне библиотеки добавьте mod design; и примените .theme(design::theme()) к сцене.";
        View::column([
            View::segmented(
                "Тема",
                design.name,
                [("hig", "HIG"), ("material3", "Material 3")],
                Edit::Palette,
            ),
            View::column([
                View::heading("Пример оформления"),
                View::button(label, Edit::Preview)
                    .button_style(design.button)
                    .style("sample-button"),
            ])
            .style("design-preview")
            .theme(design.theme()),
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
            self.color_controls(),
            View::disclosure(
                "Код для проекта",
                self.source,
                Edit::Source,
                [
                    View::text(save_tip),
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_editors_offer_the_framework_colors() {
        for (name, expected) in [
            (
                "hig",
                vec![
                    colors::hig::BLUE,
                    colors::hig::INDIGO,
                    colors::hig::PURPLE,
                    colors::hig::PINK,
                    colors::hig::RED,
                    colors::hig::ORANGE,
                    colors::hig::YELLOW,
                    colors::hig::GREEN,
                    colors::hig::MINT,
                    colors::hig::TEAL,
                    colors::hig::CYAN,
                    colors::hig::BROWN,
                    colors::hig::GRAY,
                    colors::hig::GRAY2,
                    colors::hig::GRAY3,
                    colors::hig::GRAY4,
                    colors::hig::GRAY5,
                    colors::hig::GRAY6,
                ],
            ),
            (
                "material3",
                vec![
                    colors::material3::PRIMARY,
                    colors::material3::SECONDARY,
                    colors::material3::TERTIARY,
                    colors::material3::ERROR,
                    colors::material3::PRIMARY_CONTAINER,
                    colors::material3::SECONDARY_CONTAINER,
                    colors::material3::TERTIARY_CONTAINER,
                    colors::material3::ERROR_CONTAINER,
                    colors::material3::SURFACE,
                    colors::material3::SURFACE_CONTAINER,
                    colors::material3::OUTLINE,
                    colors::material3::OUTLINE_VARIANT,
                    colors::material3::ON_PRIMARY,
                    colors::material3::INVERSE_PRIMARY,
                    colors::material3::ON_PRIMARY_CONTAINER,
                    colors::material3::ON_SECONDARY_CONTAINER,
                    colors::material3::ON_SECONDARY,
                    colors::material3::ON_ERROR_CONTAINER,
                    colors::material3::SURFACE_CONTAINER_LOW,
                    colors::material3::SURFACE_CONTAINER_HIGH,
                    colors::material3::ON_TERTIARY_CONTAINER,
                    colors::material3::ON_SURFACE,
                    colors::material3::INVERSE_SURFACE,
                    colors::material3::SURFACE_VARIANT,
                    colors::material3::ON_SURFACE_VARIANT,
                    colors::material3::INVERSE_ON_SURFACE,
                    colors::material3::SURFACE_CONTAINER_LOWEST,
                    colors::material3::SURFACE_CONTAINER_HIGHEST,
                    colors::material3::ON_ERROR,
                    colors::material3::ON_TERTIARY,
                    colors::material3::SCRIM,
                ],
            ),
        ] {
            let actual: Vec<_> = PRESETS[name]
                .swatches
                .iter()
                .map(|[_, a, b]| [hex(a), hex(b)])
                .collect();
            assert_eq!(expected, actual);
        }
    }

    #[test]
    fn export_preserves_pairs_between_presets_and_validates_manual_input() {
        let mut e = Editor::default();
        let mut set = |field, value: &str| e.handle(UiEvent::Input(field, value.into()));
        assert!(set(Edit::Swatch, "99").is_err());
        assert!(set(Edit::Light, "#+00000").is_err());
        set(Edit::Light, "#010203").unwrap();
        set(Edit::Role, "onAccent").unwrap();
        set(Edit::Dark, "#FF6200").unwrap();
        set(Edit::Palette, "material3").unwrap();
        assert_eq!(e.draft.pair(0), [0x010203, 0x0091ff]);
        assert_eq!(e.draft.pair(1), [0xffffff, 0xff6200]);
        let source = e.draft.code();
        assert!(source.contains("ColorRole::OnAccent"));
        assert!(source.contains("0x010203, 0x0091ff"));
        assert!(source.lines().all(|l| l.len() <= 35 || !l.is_ascii()));
        e.handle(UiEvent::Action(Edit::ResetRole)).unwrap();
        assert_eq!(e.draft.pair(1), [0xffffff, 0x000000]);
    }
}

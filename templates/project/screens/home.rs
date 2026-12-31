use super::Route;
use crate::{Action, Model};
use sloy::prelude::*;
use sloy::ui::navigation_link;

pub const TITLE: &str = "Мой проект";

pub fn view(_model: &Model) -> Page<Action> {
    if Route::ALL.len() == 1 {
        return View::column([
            View::empty_state(
                "Первый экран",
                "Измените src/screens/home.rs или выполните команду в папке проекта, чтобы добавить экран.",
                Icon::Home,
                None,
            ),
            View::copyable_code(
                r#"npm run add -- screen profile --title "Профиль""#,
                ["Копировать", "Скопировано", "Текст выделен"],
            ),
        ])
        .navigation_title(TITLE);
    }

    let links = Route::ALL
        .iter()
        .skip(1)
        .map(|&route| navigation_link(route.title(), Action::Open(route)).key(route.id()));
    View::list(links).navigation_title(TITLE)
}

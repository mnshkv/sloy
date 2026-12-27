use super::Route;
use crate::{Action, Model};
use sloy::prelude::*;

pub const TITLE: &str = "Мой проект";

pub fn view(_model: &Model) -> Page<Action> {
    let links = Route::ALL.iter().skip(1).map(|&route| {
        View::navigation_link(route.title(), false, Action::Open(route)).key(route.id())
    });
    Page::new(TITLE, View::list(links))
}

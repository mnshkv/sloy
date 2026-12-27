fn tab_example(
    saved: bool,
) -> Scene<Action> {
    use sloy::{Icon, Tab, Tabs};
    let saved_text =
        "Два сохранённых элемента";
    let (id, title, body, icon) =
        if saved {
            (
                "saved",
                "Избранное",
                saved_text,
                Icon::Bookmark,
            )
        } else {
            (
                "home",
                "Главная",
                "События недели",
                Icon::Calendar,
            )
        };
    let page = Page::new(
        title,
        View::label(body, icon),
    )
    .toolbar([Tool::new(
        Placement::Navigation,
        "Вернуться в каталог",
        Icon::Back,
        Action::Back,
    )]);
    let home = Tab::new(
        "home",
        "Главная",
        Icon::Home,
        Action::Tab(false),
    );
    let bookmarks = Tab::new(
        "saved",
        "Избранное",
        Icon::Bookmark,
        Action::Tab(true),
    )
    .badge(2);
    Tabs::new(
        id,
        [home, bookmarks],
        page,
    )
    .into()
}

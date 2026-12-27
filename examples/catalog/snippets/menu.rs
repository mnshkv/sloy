{
    use sloy::{Icon, MenuAction};
    let name =
        *values.checked.get();
    View::menu("Сортировка", [
        MenuAction::new(
            "По дате",
            Input::Sort(false),
        )
        .symbol(Icon::Calendar)
        .selected(!name),
        MenuAction::new(
            "По названию",
            Input::Sort(true),
        )
        .symbol(Icon::Sort)
        .selected(name),
        MenuAction::new(
            "По рейтингу",
            Input::Choose(0),
        )
        .symbol(Icon::Star)
        .disabled(true),
    ])
    .button_style(
        sloy::ButtonStyle::Tinted,
    )
}

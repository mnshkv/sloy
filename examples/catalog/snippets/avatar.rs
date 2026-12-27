{
    let name = values.text.get();
    let user = if name.is_empty() {
        "Лиза Ким"
    } else {
        name
    };
    View::row([
        View::avatar(user, 52),
        View::field(
            "Имя",
            name,
            Input::Text,
        ).weight(1),
    ])
    .gap(12)
    .align(Align::Center)
    .wrap(false)
}

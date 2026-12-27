View::windowed_list(
    "Выберите строку",
    56,
    (1..=1000).map(|n| {
        View::button(
            format!("Строка {n}"),
            Input::Choose(n),
        )
        .key(n)
    }),
)

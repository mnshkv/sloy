View::lazy_list(
    "Выберите строку",
    56,
    100_000,
    *values.range.get(),
    Input::Range,
    |i| {
        let n = i as u32 + 1;
        View::button(
            format!("Строка {n}"),
            Input::Choose(n),
        )
        .key(n)
    },
)

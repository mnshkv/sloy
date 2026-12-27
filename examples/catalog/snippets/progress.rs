View::column([
    View::progress(
        "Выполнено",
        *values.value.get() as u32,
        10,
    ),
    View::slider(
        "Значение",
        *values.value.get(),
        0..=10,
        Input::Value,
    ),
])

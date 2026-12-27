View::column([
    View::heading(format!(
        "Значение · {}",
        values.counter.get()
    ))
    .transition(
        Transition::Slide,
        values.counter.get(),
    ),
    View::button(
        "Изменить",
        Input::Increment,
    ),
])

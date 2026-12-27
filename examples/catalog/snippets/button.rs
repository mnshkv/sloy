View::button(
    format!(
        "Нажатий · {}",
        values.counter.get()
    ),
    Input::Increment,
)
.button_style(
    self.appearance.get().button,
)

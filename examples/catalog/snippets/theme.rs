View::column([
    View::heading(
        "Локальная тема",
    ),
    View::switch(
        "Уведомления",
        *values.checked.get(),
        Input::Check,
    ),
    View::button(
        "Проверить",
        Input::Increment,
    )
    .button_style(
        sloy::ButtonStyle::Tinted,
    ),
])
.style("sample-section")
.theme(
    sloy::Theme::hig().accent(
        0x6155f5, 0x6d7cff,
    ),
)

View::column([
    View::text("Работа")
        .text_style(
            TextStyle::Headline,
        ),
    View::text("Обновлено сегодня")
        .text_style(
            TextStyle::Caption,
        ),
])
.align(Align::Start)
.gap(4)

{
    use sloy::FilterChip;
    let topics = [
        "Дизайн",
        "Код",
        "Анимация",
        "Архив",
    ];
    let active = values.tags.get();
    View::filter_chips(
        "Темы",
        topics.iter().enumerate()
            .map(|(i, &topic)| {
                FilterChip::new(
                    i, topic,
                    active[i],
                    Input::Tag(i),
                )
                .disabled(i == 3)
            }),
    )
}

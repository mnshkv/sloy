View::grid(
    112,
    ["Проекты", "Дом", "Идеи"]
        .map(|name| {
            View::text(name)
                .padding(12)
                .surface(
                    Surface::Tint,
                )
        }),
)
.gap(8)

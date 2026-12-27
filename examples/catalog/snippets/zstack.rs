View::zstack(
    Anchor::TopEnd,
    [
        View::text("Вложения")
            .frame(144, 88)
            .surface(
                Surface::Soft,
            ),
        View::text("3")
            .frame(28, 28)
            .corner_radius(14)
            .surface(
                Surface::Accent,
            ),
    ],
)
.width(144)

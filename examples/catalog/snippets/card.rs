use sloy::{Align, Surface, View};

pub fn card<M>(
    n: u32,
    add: M,
) -> View<M> {
    View::row([
        View::text(
            format!("Идей · {n}"),
        )
        .weight(1),
        View::button("+1", add),
    ])
    .gap(12)
    .align(Align::Center)
    .wrap(false)
    .padding(16)
    .surface(Surface::Panel)
    .corner_radius(20)
}

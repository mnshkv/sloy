fn alert_button() -> View<Input> {
    View::button(
        "Показать предупреждение",
        Input::ShowAlert,
    )
}

const DELETE_MESSAGE: &str =
    "Действие нельзя отменить.";

fn alert_example(
    scene: Scene<Action>,
) -> Scene<Action> {
    let prompt = sloy::Alert::new(
        "delete",
        "Удалить черновик?",
        DELETE_MESSAGE,
        Action::Cancel,
    )
    .destructive(
        "Удалить",
        Action::Confirm,
    );
    scene.alert(prompt)
}

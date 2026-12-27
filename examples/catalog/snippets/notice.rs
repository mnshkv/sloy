if *values.checked.get() {
    View::notice(
        "Нет связи с сервером",
        sloy::Icon::Refresh,
        Some((
            "Повторить",
            Input::Retry,
        )),
    )
} else {
    View::notice(
        "Данные обновлены",
        sloy::Icon::Done,
        None,
    )
}

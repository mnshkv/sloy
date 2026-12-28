{
    use sloy::ButtonStyle;
    use sloy::FieldPurpose::Number;
    use sloy::FormField;

    let seat = values.text.get();
    let last =
        values.submitted.get();
    let valid = seat.len() == 3
        && seat.bytes().all(
            |b| b.is_ascii_digit(),
        );
    let error = match last {
        Some(_) if !valid =>
            "Введите три цифры",
        _ => "",
    };
    let info =
        "Номер указан на билете";
    let hint = match last {
        Some(n) if valid
            && n == seat =>
            format!(
                "Выбрано место {}",
                seat
            ),
        _ => info.to_owned(),
    };
    let field = FormField::new(
        "Номер места",
        seat,
        Input::Text,
    )
    .purpose(Number)
    .required(true)
    .placeholder("007")
    .hint(hint)
    .error(error)
    .submit(Input::Submit);
    View::column([
        field.into(),
        View::button(
            "Выбрать место",
            Input::Submit,
        )
        .button_style(
            ButtonStyle::Prominent,
        ),
    ])
}

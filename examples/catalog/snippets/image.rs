{
    use sloy::ImageFit;
    let on = *values.checked.get();
    let fit = if on {
        ImageFit::Cover
    } else {
        ImageFit::Contain
    };
    View::column([
        View::image(
            "coast.svg",
            "Закат над заливом",
            196,
            fit,
        ),
        View::switch(
            "Заполнить рамку",
            on,
            Input::Check,
        ),
    ])
}

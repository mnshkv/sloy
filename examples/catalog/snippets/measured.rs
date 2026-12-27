View::lazy_list(
    "Путевой дневник",
    sloy::RowHeight::estimated(64),
    10_000,
    *values.range.get(),
    Input::Range,
    |i| {
        let n = i as u32 + 1;
        let text = [
            "На рассвете шли \
             вдоль реки. \
             К полудню поднялись \
             на перевал.",
            "Обед у озера.",
            "Стало видно горы.",
        ][i % 3];
        let open =
            *values.open_row.get();
        View::disclosure(
            format!("Запись {n}"),
            open == Some(n),
            Input::ExpandRow(n),
            [View::text(text)],
        )
        .key(n)
    },
)

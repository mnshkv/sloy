export const presets = [
  {
    id: 'checklist',
    title: 'План на сегодня',
    code: `View::column([
    View::heading("План на сегодня"),
    View::progress(format!("Выполнено {done} из 3"), done, 3),
    View::list([
        View::toggle("Сверить макеты", checks[0], Action::Check(0)),
        View::toggle("Собрать прототип", checks[1], Action::Check(1)),
        View::toggle("Отправить команде", checks[2], Action::Check(2)),
    ]),
    View::button("Снять отметки", Action::Reset)
        .button_style(ButtonStyle::Tinted),
])`,
  },
  {
    id: 'counter',
    title: 'Счётчик',
    code: `View::column([
    View::heading(format!("Подходы · {count}")),
    View::progress("Цель тренировки", count as u32, 8),
    View::row([
        View::button("−1", Action::Decrement)
            .button_style(ButtonStyle::Bordered),
        View::button("+1", Action::Increment)
            .button_style(ButtonStyle::Prominent),
    ]),
    View::button("Сбросить", Action::Reset)
        .button_style(ButtonStyle::Plain),
])`,
  },
  {
    id: 'settings',
    title: 'Уведомления',
    code: `View::column([
    View::heading("Уведомления"),
    View::list([
        View::switch("Сообщения", checks[0], Action::Check(0)),
        View::switch("Новые задачи", checks[1], Action::Check(1)),
        View::switch("Обсуждения", checks[2], Action::Check(2)),
    ]),
    View::text(format!("Включено категорий · {done}")),
    View::button("Отключить все", Action::Reset)
        .button_style(ButtonStyle::Destructive),
])`,
  },
  {
    id: 'focus',
    title: 'Режим фокуса',
    code: `View::column([
    View::heading("Режим фокуса"),
    View::section("Интервалы", [
        View::slider("Сессий", count, 0..=8, Action::Set),
        View::labeled("На сессию", "25 минут"),
        View::switch("Звуковой сигнал", checks[0], Action::Check(0)),
    ]),
    View::stepper("Сессий", count, 0..=8, Action::Set),
])`,
  },
]

# Компоненты и фотографии

## Реализация

Код Sloy состоит из библиотеки Rust и пакета `@sloy/ui`. Стартовые проекты содержат их локальные копии. Логика приложения «Заметки» расположена в `crates/notes` и `apps/notes`. Иконка приложения нарисована в SVG, PNG для установки получены из неё командой `npm run icons`. Приложение использует системный шрифт устройства.

При проектировании поведения панелей и переходов использовались материалы Apple. Ссылки на HIG, описание панелей Duo, SwiftUI и WebKit приведены в [правилах интерфейса](DESIGN.md). Для веб-версии не требуются SDK Apple, файлы шрифтов Apple или системные изображения SF Symbols.

## Компоненты сборки

- `serde` и `serde_json` кодируют сообщения между Rust и веб-слоем.
- Tiptap и ProseMirror отвечают за редактирование документа. `idb` используется для IndexedDB.
- Знаки команд взяты из Lucide. Для импорта разметки применяются Marked и DOMPurify.
- `pdf-lib` создаёт документы из снимков, `pdfjs-dist` извлекает текст для поиска.
- Tesseract.js выполняет распознавание изображений на устройстве. Языковые данные входят в пакеты `@tesseract.js-data/rus` и `@tesseract.js-data/eng`. Источники наборов данных — [Tesseract OCR](https://github.com/tesseract-ocr/tessdata) и [tessdata для Tesseract.js](https://github.com/naptha/tessdata).
- TypeScript, Vite, resvg, Prettier и Playwright используются при разработке и проверке.

Версии зафиксированы в [Cargo.lock](../Cargo.lock) и [package-lock.json](../package-lock.json). При сборке [скрипт уведомлений](../scripts/notices.mjs) формирует `third-party-notices.txt` из файлов зависимостей. Документ доступен также в настройках собранного приложения. При переносе готовой PWA сохраните этот файл и каталог `ocr`.

## Фотографии в примерах

В стартовых заметках используются локальные копии фотографий с Unsplash. Во время запуска нет запросов к сервису фотографий.

| Файл | Источник |
| --- | --- |
| `braies.webp` | [Озеро Брайес, Micah & Sammie Chaffin](https://unsplash.com/photos/a-beautiful-mountain-lake-with-dock-zWTmywY3nyg) |
| `home.webp` | [Гостиная](https://images.unsplash.com/photo-1600210492486-724fe5c67fb0) |
| `coffee.webp` | [Кофе](https://images.unsplash.com/photo-1495474472287-4d71bcdd2085) |
| `japan.webp` | [Япония](https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e) |

В `docs/duo` показаны демонстрационные заметки. Снимки `full-width.png`, `checklist.png` и `split-*.png` получены в WebKit через Playwright при доступной ширине 466 и 469 точек. Остальные сделаны на симуляторе iPhone Duo.

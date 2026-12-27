View::document_editor(
    "preview",
    "Документ",
    &values.document,
    Input::Document,
)
.key(values.session.revision())

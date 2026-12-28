package dev.sloy.minihost

import android.webkit.WebView

internal class Diagnostics {
    private var incoming = 0
    private var ready = 0
    private var suspends = 0
    private var resumes = 0

    fun record(event: Event) {
        incoming++
        if (event.type == "ready") ready++
        if (event.type != "result") return
        if (event.request?.name == "suspend") suspends++
        if (event.request?.name == "resume") resumes++
    }

    var outgoing = 0
    var deniedNavigation = 0
    var deniedSender = 0
    var deniedOld = 0
    private var previous: Pair<Any, String>? = null

    // Only the old nonce and a real ready packet, never a WebView, account or proxy.
    fun replay(identity: Any, ready: String, receive: (Any, String) -> Event?) {
        previous?.let { (old, raw) -> receive(old, raw) }
        previous = identity to ready
    }

    fun probe(panel: WebView) {
        if (BuildConfig.DEBUG) {
            val script = panel.context.assets.open("probe.js").bufferedReader().use { it.readText() }
            panel.evaluateJavascript(script, null)
        }
    }

    fun summary() = "Получено $incoming · Отправлено $outgoing\n" +
        "ready $ready · suspend $suspends · resume $resumes\n" +
        "Отклонено\nНавигация $deniedNavigation · Фрейм $deniedSender · Старый документ $deniedOld"
}

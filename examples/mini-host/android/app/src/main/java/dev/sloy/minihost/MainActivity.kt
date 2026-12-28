package dev.sloy.minihost

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

class MainActivity : ComponentActivity() {
    private val origin by lazy { getString(R.string.mini_origin) }
    private val entry by lazy { "$origin/apps/agenda/v3/" }
    private lateinit var content: FrameLayout
    private lateinit var status: TextView
    private lateinit var back: Button
    private lateinit var close: Button
    private var web: WebView? = null
    private var protocol: Protocol? = null
    private var proxy: JavaScriptReplyProxy? = null
    private var account = Account.A
    private var switchTo: Account? = null
    private var appearance = Appearance.system
    private var foreground = false
    private var noReply = false
    private var unsaved = false
    private var note = ""
    private val checks = Diagnostics()
    private val systemBack = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() = userBack()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        onBackPressedDispatcher.addCallback(this, systemBack)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(Type.systemBars() or Type.displayCutout() or Type.ime())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        val bar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        back = button("Назад") { userBack() }
        close = button("Закрыть") { request("close") }
        status = TextView(this).apply { gravity = Gravity.CENTER }
        bar.addView(back)
        bar.addView(status, LinearLayout.LayoutParams(0, -2, 1f))
        bar.addView(button("Меню") { showMenu(it) })
        bar.addView(close)
        root.addView(bar)
        content = FrameLayout(this)
        root.addView(content, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        setContentView(root)
        open(account)
    }

    private fun button(title: String, action: (View) -> Unit) = Button(this).apply {
        text = title
        isAllCaps = false
        setOnClickListener(action)
    }

    private fun userBack() {
        if (ViewCompat.getRootWindowInsets(content)?.isVisible(Type.ime()) == true) {
            WindowInsetsControllerCompat(window, content).hide(Type.ime())
        } else {
            request("back")
        }
    }

    private fun refresh() {
        val session = protocol
        back.isEnabled = session?.ready == true && session.pending == null
        close.isEnabled = back.isEnabled
        status.text = account.name + " · " + when {
            noReply -> "Нет ответа"
            unsaved -> "Не записано"
            session?.pending != null -> session.pending?.name
            note.isNotBlank() -> note
            session?.canGoBack == true -> "Внутри"
            else -> "Готово"
        }
    }

    private fun showMenu(anchor: View) {
        val menu = PopupMenu(this, anchor)
        fun item(label: String, action: () -> Unit) {
            menu.menu.add(label).setOnMenuItemClickListener { action(); true }
        }
        val session = protocol
        if (session?.ready == true && session.pending == null) {
            item("Сменить на " + account.other().name) { request("close", account.other()) }
            item("Сохранить") { request("flush") }
            item("Повторить сохранение") { request("retry") }
            for (mode in Appearance.entries) {
                item("Тема · " + mode.name) {
                    if (session === protocol && session.pending == null) {
                        appearance = mode
                        request("setAppearance")
                    }
                }
            }
            if (BuildConfig.DEBUG) item("Проверить канал") { web?.let(checks::probe) }
        }
        if (noReply) item("Повторить команду") { protocol?.pending?.let(::send) }
        item("Диагностика") {
            val engine = WebViewCompat.getCurrentWebViewPackage(this)?.versionName ?: "—"
            AlertDialog.Builder(this).setTitle("Android " + Build.VERSION.RELEASE)
                .setMessage("WebView $engine\n" + checks.summary())
                .setPositiveButton("ОК", null).show()
        }
        menu.show()
    }

    // On initial failure no session was made available. A retry always creates a fresh WebView.
    private fun landing(reason: String) {
        dispose()
        note = if (reason.isEmpty()) "Закрыто" else "Ошибка"
        systemBack.isEnabled = reason.isNotEmpty()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            addView(TextView(context).apply { text = reason })
            addView(button(if (reason.isEmpty()) "Открыть" else "Повторить") { open(account) })
        }
        content.addView(box)
        refresh()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(next: Account) {
        dispose()
        systemBack.isEnabled = true
        account = next
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            landing("Нужен WebView с WEB_MESSAGE_LISTENER")
            return
        }
        val url = Uri.parse(origin)
        require(url.host != null && url.userInfo == null && origin == url.scheme + "://" + url.encodedAuthority)
        require(url.scheme == "https" || (BuildConfig.DEBUG && url.scheme == "http" && url.host == "10.0.2.2" && url.port == 41863))
        val panel = WebView(this)
        val session = Protocol()
        web = panel
        protocol = session
        note = "Запуск"
        refresh()
        panel.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        var started = false
        panel.webViewClient = object : WebViewClient() {
            // No second navigation (including a same-origin reload) can inherit this proxy.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (view === web && request.isForMainFrame) checks.deniedNavigation++
                return true
            }
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                if (view !== web) return
                if (started || url != entry) return landing("Документ изменился")
                started = true
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (view === web && request.isForMainFrame && !session.ready) landing("Не удалось загрузить приложение")
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (view === web) landing("Процесс WebView остановлен")
                return true
            }
        }
        WebViewCompat.addWebMessageListener(panel, BRIDGE, setOf(origin)) { view, message, source, main, reply ->
            if (view !== web || !started || view.url != entry || session !== protocol) return@addWebMessageListener
            if (!main || source.toString() != origin) {
                checks.deniedSender++
                return@addWebMessageListener
            }
            if (message.type != WebMessageCompat.TYPE_STRING || (proxy != null && reply !== proxy)) {
                return@addWebMessageListener
            }
            val raw = message.data ?: return@addWebMessageListener
            val event = receive(session.identity, raw) ?: return@addWebMessageListener
            if (event.type == "hello") {
                proxy = reply
                deliver(session.init(account, appearance))
            } else {
                if (BuildConfig.DEBUG && event.type == "ready") checks.replay(session.identity, raw, ::receive)
                accept(event)
            }
        }
        content.addView(panel, MATCH_PARENT, MATCH_PARENT)
        content.addView(TextView(this).apply {
            text = "Загрузка…"
            gravity = Gravity.CENTER
            isClickable = true
            setBackgroundColor(getColor(android.R.color.background_light))
            setTextColor(android.graphics.Color.DKGRAY)
        }, MATCH_PARENT, MATCH_PARENT)
        panel.postDelayed({
            if (session === protocol && !session.ready) landing("Нет ответа при запуске")
        }, START_TIMEOUT_MS)
        panel.loadUrl(entry)
    }

    private fun receive(identity: Any, raw: String): Event? {
        val session = protocol ?: return null
        if (session.identity !== identity) {
            checks.deniedOld++
            return null
        }
        return session.receive(raw)?.also(checks::record)
    }

    private fun accept(event: Event) {
        val late = noReply
        when (event.type) {
            "ready" -> {
                if (content.childCount > 1) content.removeViewAt(1)
                note = ""
            }
            "navigation" -> { note = ""; refresh(); return }
            "result", "error" -> {
                if (event.request == null) return landing("Ошибка запуска · " + event.value)
                val next = switchTo
                switchTo = null
                noReply = false
                if (event.value == "storage_failed") unsaved = true
                if (event.type == "result" && event.request.name in listOf("flush", "retry", "suspend")) unsaved = false
                note = if (event.type == "error") "Ошибка" else when (event.value) {
                    "closed" -> return if (next == null) landing("") else open(next)
                    "unhandled" -> if (late) "Нажмите снова" else return request("close")
                    "blocked" -> "Запрещено"
                    "handled", "ok" -> ""
                    else -> "Ошибка"
                }
                if (event.type == "error" && event.value != "storage_failed") {
                    refresh()
                    return
                }
            }
        }
        refresh()
        syncVisibility()
    }

    private fun request(name: String, next: Account? = null) {
        val command = protocol?.command(name, appearance) ?: return
        switchTo = next
        send(command)
    }

    private fun send(command: Request) {
        noReply = false
        refresh()
        deliver(command.json)
        web?.postDelayed({
            if (protocol?.pending === command) {
                noReply = true
                refresh()
            }
        }, COMMAND_TIMEOUT_MS)
    }

    private fun deliver(json: String) {
        val port = proxy ?: return
        checks.outgoing++
        try {
            port.postMessage(json)
        } catch (_: IllegalStateException) {
            noReply = true
            refresh()
        }
    }

    private fun syncVisibility() {
        val session = protocol ?: return
        if (session.suspended == foreground) request(if (foreground) "resume" else "suspend")
    }

    override fun onPause() {
        foreground = false
        syncVisibility()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        syncVisibility()
    }

    private fun dispose() {
        protocol = null
        proxy = null
        switchTo = null
        noReply = false
        unsaved = false
        val old = web
        web = null
        content.removeAllViews()
        if (old != null) {
            WebViewCompat.removeWebMessageListener(old, BRIDGE)
            old.stopLoading()
            old.destroy()
        }
    }

    override fun onDestroy() {
        dispose()
        super.onDestroy()
    }
}

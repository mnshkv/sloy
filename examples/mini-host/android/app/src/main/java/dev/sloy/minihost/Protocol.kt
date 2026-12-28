package dev.sloy.minihost

import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONObject
import java.io.StringReader

private const val MAX_BYTES = 8 * 1024
internal const val COMMAND_TIMEOUT_MS = 5_000L
internal const val START_TIMEOUT_MS = 15_000L
internal const val BRIDGE = "sloyHost"
private val identifier = Regex("[A-Za-z0-9_.:-]{1,96}")
private val errorCode = Regex("[a-z][a-z0-9_]{0,63}")

// v1 sends only flat objects to the host. Never coerce a string to a number or boolean.
private fun decode(raw: String): Map<String, Any>? {
    if (raw.length > MAX_BYTES || raw.toByteArray().size > MAX_BYTES) return null
    val fields = mutableMapOf<String, Any>()
    try {
        JsonReader(StringReader(raw)).use { reader ->
            reader.beginObject()
            while (reader.hasNext()) {
                val key = reader.nextName()
                if (key in fields) return null
                fields[key] = when (reader.peek()) {
                    JsonToken.STRING -> reader.nextString()
                    JsonToken.BOOLEAN -> reader.nextBoolean()
                    JsonToken.NUMBER -> reader.nextString().toIntOrNull() ?: return null
                    else -> return null
                }
            }
            reader.endObject()
            if (reader.peek() != JsonToken.END_DOCUMENT) return null
        }
    } catch (_: Exception) {
        return null
    }
    return fields.takeIf { it["v"] == 1 }
}

internal enum class Account { A, B;
    fun other() = if (this == A) B else A
}
internal enum class Appearance { system, light, dark }

internal data class Request(val name: String, val id: Int, val json: String)
internal data class Event(val type: String, val request: Request? = null, val value: String = "")

// Exactly one instance per committed document. Dropped events never release a pending command.
internal class Protocol {
    val identity = Any()
    private var sid: String? = null
    private var nextId = 1
    var ready = false
        private set
    var canGoBack = false
        private set
    var pending: Request? = null
        private set
    var suspended = false
        private set

    private fun envelope(type: String) = JSONObject().put("v", 1).put("sid", sid).put("type", type)

    fun init(account: Account, appearance: Appearance): String = envelope("init")
        .put("appId", "agenda").put("scope", "account_" + account.name)
        .put("appearance", appearance.name).toString()

    fun command(name: String, appearance: Appearance): Request? {
        if (!ready || pending != null || nextId <= 0) return null
        val id = nextId++
        val body = envelope(name).put("id", id)
        if (name == "setAppearance") body.put("appearance", appearance.name)
        return Request(name, id, body.toString()).also { pending = it }
    }

    fun receive(raw: String): Event? {
        val fields = decode(raw) ?: return null
        val incoming = fields["sid"] as? String ?: return null
        val type = fields["type"] as? String ?: return null
        if (sid == null) {
            if (type != "hello" || fields.size != 3 || !identifier.matches(incoming)) return null
            sid = incoming
            return Event(type)
        }
        if (sid != incoming) return null
        if (type == "ready" || type == "navigation") {
            if (fields.size != 4 || ready != (type == "navigation")) return null
            canGoBack = fields["canGoBack"] as? Boolean ?: return null
            ready = true
            return Event(type)
        }
        val req = pending
        val value = when (type) {
            "error" -> (fields["code"] as? String)?.takeIf(errorCode::matches) ?: return null
            "result" -> fields["value"] as? String ?: return null
            else -> return null
        }
        if (!ready && type == "error" && fields.size == 4) return Event(type, value = value)
        if (req == null || fields.size != 5 || fields["id"] != req.id) return null
        if (type == "result") {
            val valid = when (req.name) {
                "back" -> value == "handled" || value == "blocked" || value == "unhandled"
                "close" -> value == "blocked" || value == "closed"
                else -> value == "ok"
            }
            if (!valid) return null
        }
        // suspend may fail to flush, but it has already stopped input. Resume on foreground.
        if (type == "result" || value == "storage_failed") {
            if (req.name == "suspend") suspended = true
            if (req.name == "resume") suspended = false
        }
        pending = null
        return Event(type, req, value)
    }
}

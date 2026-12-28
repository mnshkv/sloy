package dev.sloy.minihost

import java.io.File
import org.json.JSONObject

private fun fields(json: String): Map<String, Any> {
    val objectValue = JSONObject(json)
    return objectValue.keys().asSequence().associateWith { objectValue.get(it) }
}

private class Replay {
    private var session = Protocol()
    private var account = Account.A

    fun step(op: String, raw: String) {
        val pending = session.pending
        val state = Triple(session.ready, session.canGoBack, session.suspended)
        when (op) {
            "new" -> {
                check(pending == null)
                account = Account.valueOf(raw)
                session = Protocol()
            }
            "blocked" -> {
                check(session.command(raw, Appearance.system) == null)
                check(session.pending === pending)
            }
            "out" -> {
                val expected = fields(raw)
                val name = expected.getValue("type") as String
                val json = if (name == "init") session.init(account, Appearance.system)
                else checkNotNull(session.command(name, Appearance.dark)).json
                check(fields(json) == expected) { "Unexpected host packet $json" }
            }
            "over", "drop" -> {
                val payload = if (op == "over") raw.padEnd(8193) else raw
                check(session.receive(payload) == null)
                check(session.pending === pending && state == Triple(session.ready, session.canGoBack, session.suspended))
            }
            "in", "max" -> {
                val payload = if (op == "max") raw.padEnd(8192) else raw
                val event = checkNotNull(session.receive(payload))
                val expected = fields(raw)
                check(event.type == expected["type"])
                when (event.type) {
                    "hello" -> check(!session.ready)
                    "ready", "navigation" -> {
                        check(session.ready && session.canGoBack == expected["canGoBack"])
                        check(session.pending === pending)
                    }
                    "error", "result" -> {
                        check(session.pending == null && event.request === pending)
                        check(pending?.id == expected["id"])
                        check(event.value == (expected["code"] ?: expected["value"]))
                        if (pending?.name == "suspend") check(session.suspended)
                        if (pending?.name == "resume") check(!session.suspended)
                    }
                    else -> error("Unknown event")
                }
            }
            else -> error("Unknown fixture operation $op")
        }
    }
}

fun main() {
    val replay = Replay()
    var count = 0
    File("protocol/v1.txt").readLines().forEachIndexed { index, line ->
        if (line.isBlank() || line.startsWith("#")) return@forEachIndexed
        try {
            replay.step(line.substringBefore(' '), line.substringAfter(' '))
            count++
        } catch (e: Exception) {
            throw IllegalStateException("v1.txt:${index + 1} $line", e)
        }
    }
    check(count > 0)
    println("Kotlin/JVM v1 · $count steps passed")
}

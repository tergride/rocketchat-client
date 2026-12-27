package org.rcclient.device

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import java.util.concurrent.atomic.AtomicReference

internal data class Tap(val id: Int, val ticket: String)

// Android may deliver onNewIntent to a restored task before Tauri has registered its plugins.
// Only this private activity receives the immutable notification intent, including on cold start.
class NoticeActivity : Activity() {
    internal companion object {
        val pending = AtomicReference<Tap?>()
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        try {
            val id = intent.getIntExtra("id", 0)
            val ticket = intent.getStringExtra("ticket")
            val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return
            if (id > 1 && ticket != null && ticket.length in 1..4096) {
                pending.set(Tap(id, ticket))
            }
            startActivity(Intent().setComponent(launch.component)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        } finally {
            finish()
        }
    }
}

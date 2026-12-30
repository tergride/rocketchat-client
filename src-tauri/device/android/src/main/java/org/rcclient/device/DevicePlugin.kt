package org.rcclient.device

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.view.View
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class EntryArgs {
    lateinit var slot: String
    var value: String? = null
}

@InvokeArg
class RecordArgs {
    lateinit var request: String
}

@InvokeArg
class TapArgs {
    lateinit var channel: Channel
}

@InvokeArg
class VideoArgs {
    var fullscreen: Boolean = false
}

@InvokeArg
class StatusArgs {
    var diagnostics: Boolean = false
}

@InvokeArg
class BackgroundArgs {
    var enable: Boolean = false
    lateinit var channel: String
    lateinit var body: String
}

@TauriPlugin
class DevicePlugin(private val activity: Activity) : Plugin(activity) {
    private val notices = MessageNotices(activity)
    private var taps: Channel? = null
    private var barBehavior: Int? = null

    @Command
    fun videoFullscreen(invoke: Invoke) {
        val fullscreen = invoke.parseArgs(VideoArgs::class.java).fullscreen
        activity.runOnUiThread {
            try {
                val window = activity.window
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                if (fullscreen) {
                    if (barBehavior == null) barBehavior = controller.systemBarsBehavior
                    controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    controller.hide(WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.systemBars())
                } else {
                    barBehavior?.let {
                        controller.systemBarsBehavior = it
                        controller.show(WindowInsetsCompat.Type.systemBars())
                        barBehavior = null
                    }
                }
                ViewCompat.requestApplyInsets(activity.findViewById<View>(android.R.id.content))
                invoke.resolve()
            } catch (_: Exception) {
                invoke.reject("device-unavailable")
            }
        }
    }

    @Command
    fun watchTaps(invoke: Invoke) {
        val channel = invoke.parseArgs(TapArgs::class.java).channel
        activity.runOnUiThread {
            taps = channel
            invoke.resolve()
            deliverTap()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        deliverTap()
    }

    private fun deliverTap() {
        val channel = taps ?: return
        val tap = NoticeActivity.pending.getAndSet(null) ?: return
        channel.send(JSObject().apply {
            put("id", tap.id)
            put("ticket", tap.ticket)
        })
    }

    @Command
    fun showNotice(invoke: Invoke) {
        try {
            notices.show(invoke.parseArgs(NoticeArgs::class.java))
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("notification-unavailable")
        }
    }

    @Command
    fun clearNotices(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(NoticeArgs::class.java)
            notices.clear(args.account, args.ids)
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("notification-unavailable")
        }
    }

    @Command
    fun background(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(BackgroundArgs::class.java)
            val intent = Intent(activity, ConnectionService::class.java)
            if (args.enable) {
                intent.putExtra("channel", args.channel)
                intent.putExtra("body", args.body)
                ContextCompat.startForegroundService(activity, intent)
            } else {
                activity.stopService(intent)
            }
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("background-unavailable")
        }
    }

    companion object {
        private const val ALIAS = "org.rcclient.chat.vault.v1"
        private const val PROVIDER = "AndroidKeyStore"
        private val SLOT = Regex("[a-f0-9]{64}")
        private val worker = Executors.newSingleThreadExecutor()
        private var records: LocalRecords? = null
    }

    override fun load(webView: WebView) {
        activity.runOnUiThread {
            val root = activity.findViewById<View>(android.R.id.content)
            // Older WebViews don't forward navigation-bar insets to CSS. Apply them exactly once.
            ViewCompat.setOnApplyWindowInsetsListener(root) { view, incoming ->
                val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
                // Let the picture extend behind the camera cutout. Only the controls need safe edges.
                val immersive = barBehavior != null
                val safe = if (immersive) Insets.NONE else incoming.getInsets(types)
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                val consumed = if (immersive) WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() else types
                WindowInsetsCompat.Builder(incoming).setInsets(consumed, Insets.NONE).build()
            }
            ViewCompat.requestApplyInsets(root)
        }
    }

    private fun masterKey(create: Boolean): SecretKey {
        val store = KeyStore.getInstance(PROVIDER).apply { load(null) }
        val existing = store.getKey(ALIAS, null) as? SecretKey
        if (existing != null) return existing
        check(create)
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).apply { init(spec) }.generateKey()
    }

    private fun entry(slot: String): AtomicFile {
        require(SLOT.matches(slot))
        return AtomicFile(File(activity.noBackupFilesDir, "rc-v1-" + slot))
    }

    @Command
    fun localRecords(invoke: Invoke) {
        val args = invoke.parseArgs(RecordArgs::class.java)
        worker.execute {
            try {
                val store = records ?: LocalRecords(activity.applicationContext).also { records = it }
                val value = store.request(org.json.JSONObject(args.request))
                invoke.resolve(JSObject().apply { put("value", value) })
            } catch (_: Exception) {
                invoke.reject("storage-unavailable")
            }
        }
    }

    @Command
    fun read(invoke: Invoke) {
        val args = invoke.parseArgs(EntryArgs::class.java)
        worker.execute {
            try {
                val file = entry(args.slot)
                val bytes = try {
                    file.readFully()
                } catch (_: FileNotFoundException) {
                    check(!file.baseFile.exists())
                    invoke.resolve(JSObject())
                    return@execute
                }
                check(bytes.size > 28)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, masterKey(false), GCMParameterSpec(128, bytes, 0, 12))
                cipher.updateAAD(args.slot.toByteArray())
                val value = cipher.doFinal(bytes, 12, bytes.size - 12)
                try {
                    invoke.resolve(JSObject().apply { put("value", String(value, Charsets.UTF_8)) })
                } finally {
                    value.fill(0)
                }
            } catch (_: Exception) {
                invoke.reject("vault-unavailable")
            }
        }
    }

    @Command
    fun write(invoke: Invoke) {
        val args = invoke.parseArgs(EntryArgs::class.java)
        worker.execute {
            try {
                val file = entry(args.slot)
                val value = args.value
                if (value == null) {
                    file.delete()
                    check(!file.baseFile.exists())
                } else {
                    require(value.isNotEmpty())
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.ENCRYPT_MODE, masterKey(true))
                    cipher.updateAAD(args.slot.toByteArray())
                    val raw = value.toByteArray()
                    val encrypted = try { cipher.doFinal(raw) } finally { raw.fill(0) }
                    val iv = cipher.iv
                    check(iv.size == 12)
                    val stream = file.startWrite()
                    try {
                        stream.write(iv)
                        stream.write(encrypted)
                        file.finishWrite(stream)
                    } catch (failure: Exception) {
                        file.failWrite(stream)
                        throw failure
                    }
                }
                invoke.resolve()
            } catch (_: Exception) {
                invoke.reject("vault-unavailable")
            }
        }
    }

    private fun networkType(): String {
        val manager = activity.getSystemService(ConnectivityManager::class.java)
        val caps = manager.getNetworkCapabilities(manager.activeNetwork) ?: return "roaming"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING) -> "cellular"
            else -> "roaming"
        }
    }

    @Command
    fun status(invoke: Invoke) {
        try {
            val result = JSObject()
            result.put("network", networkType())
            result.put("locked", activity.getSystemService(KeyguardManager::class.java).isDeviceLocked)
            if (invoke.parseArgs(StatusArgs::class.java).diagnostics) {
                val delivery = JSObject()
                delivery.put("enabled", notices.enabled())
                delivery.put("messagesBlocked", notices.blocked(false))
                delivery.put("silentBlocked", notices.blocked(true))
                delivery.put("service", ConnectionService.running)
                delivery.put("restricted", activity.getSystemService(ConnectivityManager::class.java)
                    .restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED)
                result.put("delivery", delivery)
            }
            invoke.resolve(result)
        } catch (_: Exception) {
            invoke.reject("device-unavailable")
        }
    }
}

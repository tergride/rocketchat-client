package org.rcclient.device

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

internal fun Context.openClient(id: Int = 0, ticket: String? = null): PendingIntent {
    val intent = if (id > 0) Intent(this, NoticeActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        .putExtra("id", id)
        .putExtra("ticket", ticket) else checkNotNull(packageManager.getLaunchIntentForPackage(packageName))
    return PendingIntent.getActivity(this, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}

// The Rust WebSocket and the WebView share the app process. Never restart it without a session.
class ConnectionService : Service() {
    internal companion object {
        @Volatile
        var running: Boolean = false
            private set
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val channel = "rc_connection"
        val channelName = intent?.getStringExtra("channel") ?: return START_NOT_STICKY
        val body = intent.getStringExtra("body") ?: return START_NOT_STICKY
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_LOW))
        }
        val notice = NotificationCompat.Builder(this, channel)
            .setSmallIcon(R.drawable.ic_rc_message)
            .setContentTitle("Rocket.Chat Client")
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openClient())
            .build()
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING else 0
        try {
            ServiceCompat.startForeground(this, 1, notice, type)
            running = true
        } catch (_: RuntimeException) {
            running = false
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }
}

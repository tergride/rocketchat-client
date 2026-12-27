package org.rcclient.device

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import app.tauri.annotation.InvokeArg

@InvokeArg
class NoticeArgs {
    lateinit var account: String
    var id: Int = 0
    var ticket: String? = null
    var title: String = ""
    var body: String = ""
    var publicTitle: String? = null
    var publicBody: String? = null
    var silent: Boolean = false
}

internal class MessageNotices(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private fun tag(account: String): String {
        require(account.matches(Regex("[a-f0-9]{64}")))
        return "rc-" + account
    }

    fun clear(account: String) {
        val target = tag(account)
        for (notice in manager.activeNotifications) {
            if (notice.tag == target) manager.cancel(target, notice.id)
        }
    }

    fun show(args: NoticeArgs) {
        require(args.id > 0 && args.title.isNotBlank())
        check(manager.areNotificationsEnabled())
        val channel = if (args.silent) "rc_silent" else "rc_messages"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val name = if (args.silent) "Сообщения без звука" else "Сообщения"
            val level = if (args.silent) NotificationManager.IMPORTANCE_LOW else NotificationManager.IMPORTANCE_DEFAULT
            manager.createNotificationChannel(NotificationChannel(channel, name, level))
            check(manager.getNotificationChannel(channel).importance != NotificationManager.IMPORTANCE_NONE)
        }
        fun builder(title: String, body: String) = NotificationCompat.Builder(context, channel)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title.take(180))
            .setContentText(body.take(240))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setSilent(args.silent)

        val notification = builder(args.title, args.body).setContentIntent(context.openClient(args.id, args.ticket))
        val publicTitle = args.publicTitle
        val publicBody = args.publicBody
        when {
            publicTitle == null || publicBody == null ->
                notification.setVisibility(NotificationCompat.VISIBILITY_SECRET)
            publicTitle == args.title && publicBody == args.body ->
                notification.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            else -> notification.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(builder(publicTitle, publicBody).build())
        }
        manager.notify(tag(args.account), args.id, notification.build())
    }
}

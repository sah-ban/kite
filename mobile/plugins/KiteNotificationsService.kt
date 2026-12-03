package dev.sahban.kite.notifications

import android.app.Notification as AndroidNotification
import android.content.Context
import KITE_APP_RESOURCES
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.notifications.presentation.builders.ExpoNotificationBuilder
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import expo.modules.notifications.service.delegates.SharedPreferencesNotificationCategoriesStore

class KiteNotificationsService : NotificationsService() {
  override fun getPresentationDelegate(context: Context) = KitePresentationDelegate(context)
}

class KitePresentationDelegate(context: Context) : ExpoPresentationDelegate(context) {
  override suspend fun createNotification(
    notification: Notification,
    notificationBehavior: NotificationBehaviorRecord?
  ): AndroidNotification {
    val data = notification.notificationRequest.content.body
    val actionIcon = if (data?.optString("type") == "kite.activity") {
      when (data.optString("kind")) {
        "mention" -> R.drawable.kite_notification_mention
        "reply" -> R.drawable.kite_notification_reply
        "like" -> R.drawable.kite_notification_like
        "recast" -> R.drawable.kite_notification_recast
        "follow" -> R.drawable.kite_notification_follow
        else -> null
      }
    } else null
    if (actionIcon == null) return super.createNotification(notification, notificationBehavior)

    // Firebase selects the payload icon in the background. Expo builds the foreground alert.
    return object : ExpoNotificationBuilder(context, notification, SharedPreferencesNotificationCategoriesStore(context)) {
      override val icon: Int = actionIcon
    }.apply { setAllowedBehavior(notificationBehavior) }.build()
  }
}

package com.marklviii.assistant

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.marklviii.assistant.data.local.AppDatabase
import com.marklviii.assistant.data.preferences.UserPreferences
import com.marklviii.assistant.data.remote.MarkApiClient
import com.marklviii.assistant.data.repository.AssistantRepository

class MarkApplication : Application() {
    lateinit var database: AppDatabase
        private set
    lateinit var preferences: UserPreferences
        private set
    lateinit var apiClient: MarkApiClient
        private set
    lateinit var repository: AssistantRepository
        private set

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        database = AppDatabase.build(this)
        preferences = UserPreferences(this)
        apiClient = MarkApiClient()
        repository = AssistantRepository(database, apiClient, preferences)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = getString(R.string.notification_channel_desc)
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }

    companion object {
        const val CHANNEL_ID = "mark_lviii_assistant"
    }
}

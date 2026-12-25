package com.marklviii.assistant.data.preferences

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.marklviii.assistant.BuildConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "mark_lviii_prefs")

data class AssistantPrefs(
    val backendUrl: String = BuildConfig.DEFAULT_BACKEND_URL,
    val authToken: String = "",
    val selectedModel: String = "gemini-2.5-flash",
    val assistantName: String = "Ninja",
    val darkTheme: Boolean = true,
    val autoSpeakReplies: Boolean = true
)

class UserPreferences(private val context: Context) {
    private object Keys {
        val BACKEND_URL = stringPreferencesKey("backend_url")
        val AUTH_TOKEN = stringPreferencesKey("auth_token")
        val SELECTED_MODEL = stringPreferencesKey("selected_model")
        val ASSISTANT_NAME = stringPreferencesKey("assistant_name")
        val DARK_THEME = booleanPreferencesKey("dark_theme")
        val AUTO_SPEAK = booleanPreferencesKey("auto_speak_replies")
    }

    val prefsFlow: Flow<AssistantPrefs> = context.dataStore.data.map { p ->
        AssistantPrefs(
            backendUrl = (p[Keys.BACKEND_URL] ?: BuildConfig.DEFAULT_BACKEND_URL).trimEnd('/'),
            authToken = p[Keys.AUTH_TOKEN] ?: "",
            selectedModel = p[Keys.SELECTED_MODEL] ?: "gemini-2.5-flash",
            assistantName = p[Keys.ASSISTANT_NAME] ?: "Ninja",
            darkTheme = p[Keys.DARK_THEME] ?: true,
            autoSpeakReplies = p[Keys.AUTO_SPEAK] ?: true
        )
    }

    suspend fun update(
        backendUrl: String? = null,
        authToken: String? = null,
        selectedModel: String? = null,
        assistantName: String? = null,
        darkTheme: Boolean? = null,
        autoSpeakReplies: Boolean? = null
    ) {
        context.dataStore.edit { p ->
            backendUrl?.let { p[Keys.BACKEND_URL] = it.trim().trimEnd('/') }
            authToken?.let { p[Keys.AUTH_TOKEN] = it.trim() }
            selectedModel?.let { p[Keys.SELECTED_MODEL] = it.trim() }
            assistantName?.let { p[Keys.ASSISTANT_NAME] = it.trim().ifEmpty { "Ninja" } }
            darkTheme?.let { p[Keys.DARK_THEME] = it }
            autoSpeakReplies?.let { p[Keys.AUTO_SPEAK] = it }
        }
    }
}

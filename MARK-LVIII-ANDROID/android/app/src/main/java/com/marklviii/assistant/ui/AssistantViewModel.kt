package com.marklviii.assistant.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.marklviii.assistant.MarkApplication
import com.marklviii.assistant.data.local.ConversationEntity
import com.marklviii.assistant.data.local.MemoryEntity
import com.marklviii.assistant.data.local.MessageEntity
import com.marklviii.assistant.data.preferences.AssistantPrefs
import com.marklviii.assistant.device.ActionExecutionResult
import com.marklviii.assistant.device.AndroidActionExecutor
import com.marklviii.assistant.voice.SpeechInputManager
import com.marklviii.assistant.voice.TtsManager
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

@OptIn(ExperimentalCoroutinesApi::class)
class AssistantViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as MarkApplication
    private val repository = app.repository
    private val preferences = app.preferences
    private val executor = AndroidActionExecutor(application)
    private val tts = TtsManager(application)

    val speech = SpeechInputManager(application) { transcript ->
        sendMessage(transcript)
    }

    val prefs: StateFlow<AssistantPrefs> = preferences.prefsFlow
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), AssistantPrefs())

    val conversations: StateFlow<List<ConversationEntity>> = repository.observeConversations()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val memoryEntries: StateFlow<List<MemoryEntity>> = repository.observeMemory()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _activeConversationId = MutableStateFlow<String?>(null)
    val activeConversationId: StateFlow<String?> = _activeConversationId.asStateFlow()

    val messages: StateFlow<List<MessageEntity>> = _activeConversationId
        .flatMapLatest { id -> if (id == null) flowOf(emptyList()) else repository.observeMessages(id) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _loading = MutableStateFlow(false)
    val loading: StateFlow<Boolean> = _loading.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    private val _lastActionResults = MutableStateFlow<List<ActionExecutionResult>>(emptyList())
    val lastActionResults: StateFlow<List<ActionExecutionResult>> = _lastActionResults.asStateFlow()

    private val _healthStatus = MutableStateFlow<String?>(null)
    val healthStatus: StateFlow<String?> = _healthStatus.asStateFlow()

    init {
        viewModelScope.launch {
            val existing = repository.observeConversations().first()
            _activeConversationId.value = existing.firstOrNull()?.id ?: repository.createConversation()
        }
    }

    fun newConversation() {
        viewModelScope.launch {
            _error.value = null
            _lastActionResults.value = emptyList()
            _activeConversationId.value = repository.createConversation()
        }
    }

    fun selectConversation(id: String) {
        _error.value = null
        _activeConversationId.value = id
    }

    fun sendMessage(raw: String) {
        val text = raw.trim()
        if (text.isEmpty() || _loading.value) return
        if (!executor.isOnline()) {
            _error.value = "No internet connection. Connect to Wi-Fi or cellular data to reach the Ninja backend."
            return
        }

        viewModelScope.launch {
            _loading.value = true
            _error.value = null
            val convId = _activeConversationId.value ?: repository.createConversation().also {
                _activeConversationId.value = it
            }
            val result = repository.sendMessage(convId, text, executor.collectDeviceContext())
            _loading.value = false

            result.onSuccess { outcome ->
                val executed = outcome.actionRequests.map { executor.execute(it) }
                _lastActionResults.value = executed
                if (prefs.value.autoSpeakReplies) {
                    tts.speak(outcome.reply)
                }
            }.onFailure { err ->
                _error.value = err.message ?: "Request failed."
            }
        }
    }

    fun clearCurrentConversation() {
        val id = _activeConversationId.value ?: return
        viewModelScope.launch {
            repository.clearConversation(id)
            _lastActionResults.value = emptyList()
        }
    }

    fun deleteConversation(id: String) {
        viewModelScope.launch {
            repository.deleteConversation(id)
            if (_activeConversationId.value == id) {
                val next = repository.observeConversations().first().firstOrNull()
                _activeConversationId.value = next?.id ?: repository.createConversation()
            }
        }
    }

    fun saveMemory(category: String, key: String, value: String) {
        viewModelScope.launch {
            repository.saveMemory(category, key, value).onFailure { err ->
                _error.value = "Saved locally; server sync failed: ${err.message}"
            }
        }
    }

    fun deleteMemory(category: String, key: String) {
        viewModelScope.launch {
            repository.deleteMemory(category, key)
        }
    }

    fun syncMemory() {
        viewModelScope.launch {
            repository.syncMemoryFromServer().onFailure { err ->
                _error.value = "Memory sync failed: ${err.message}"
            }
        }
    }

    fun updatePrefs(
        backendUrl: String? = null,
        authToken: String? = null,
        selectedModel: String? = null,
        assistantName: String? = null,
        darkTheme: Boolean? = null,
        autoSpeakReplies: Boolean? = null
    ) {
        viewModelScope.launch {
            preferences.update(backendUrl, authToken, selectedModel, assistantName, darkTheme, autoSpeakReplies)
        }
    }

    fun checkBackendHealth(url: String) {
        viewModelScope.launch {
            _healthStatus.value = "Checking..."
            app.apiClient.health(url).onSuccess { h ->
                _healthStatus.value = if (h.geminiConfigured) {
                    "Connected — Gemini configured (${h.defaultModel})"
                } else {
                    "Connected — GEMINI_API_KEY missing on server"
                }
            }.onFailure { err ->
                _healthStatus.value = "Unreachable: ${err.message}"
            }
        }
    }

    fun stopSpeaking() = tts.stop()

    fun isAccessibilityEnabled(): Boolean = executor.isAccessibilityEnabled()

    fun openAccessibilitySettings() = executor.openAccessibilitySettings()

    fun dismissError() {
        _error.value = null
    }

    override fun onCleared() {
        speech.stopListening()
        tts.release()
        super.onCleared()
    }
}

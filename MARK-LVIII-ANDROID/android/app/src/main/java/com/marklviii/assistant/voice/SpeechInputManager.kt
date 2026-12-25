package com.marklviii.assistant.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.Locale

data class SpeechUiState(
    val available: Boolean = false,
    val listening: Boolean = false,
    val partialText: String = "",
    val errorMessage: String? = null
)

class SpeechInputManager(
    context: Context,
    private val onFinalTranscript: (String) -> Unit
) {
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val _state = MutableStateFlow(
        SpeechUiState(available = runCatching { SpeechRecognizer.isRecognitionAvailable(appContext) }.getOrDefault(false))
    )
    val state: StateFlow<SpeechUiState> = _state.asStateFlow()

    private var recognizer: SpeechRecognizer? = null

    fun startListening(locale: Locale = Locale.getDefault()) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { startListening(locale) }
            return
        }
        val available = runCatching { SpeechRecognizer.isRecognitionAvailable(appContext) }.getOrDefault(false)
        if (!available) {
            _state.value = SpeechUiState(
                available = false,
                errorMessage = "Speech recognition service is not installed on this phone."
            )
            return
        }
        stopListening()

        runCatching {
            val active = SpeechRecognizer.createSpeechRecognizer(appContext)
            active.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    _state.value = SpeechUiState(available = true, listening = true)
                }

                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit

                override fun onEndOfSpeech() {
                    _state.value = _state.value.copy(listening = false)
                }

                override fun onError(error: Int) {
                    _state.value = SpeechUiState(
                        available = true,
                        listening = false,
                        errorMessage = describeSpeechError(error)
                    )
                }

                override fun onResults(results: Bundle?) {
                    val best = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    _state.value = SpeechUiState(available = true, listening = false)
                    if (best.isNotEmpty()) {
                        onFinalTranscript(best)
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        .orEmpty()
                    _state.value = _state.value.copy(partialText = partial)
                }

                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale.toLanguageTag())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            recognizer = active
            active.startListening(intent)
        }.onFailure { err ->
            stopListening()
            _state.value = SpeechUiState(
                available = true,
                listening = false,
                errorMessage = "Could not start microphone: ${err.message ?: "unknown error"}"
            )
        }
    }

    fun stopListening() {
        val current = recognizer
        recognizer = null
        if (current != null) {
            runCatching { current.stopListening() }
            runCatching { current.cancel() }
            runCatching { current.destroy() }
        }
        _state.value = _state.value.copy(listening = false, partialText = "")
    }

    fun clearError() {
        _state.value = _state.value.copy(errorMessage = null)
    }

    private fun describeSpeechError(code: Int): String = when (code) {
        SpeechRecognizer.ERROR_AUDIO -> "Audio capture failed."
        SpeechRecognizer.ERROR_CLIENT -> "Recognition cancelled."
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is required."
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Network error during speech recognition."
        SpeechRecognizer.ERROR_NO_MATCH -> "No speech recognized. Try speaking closer to the mic."
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer is busy. Tap again in a second."
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Timed out waiting for speech."
        else -> "Speech recognition error ($code)."
    }
}

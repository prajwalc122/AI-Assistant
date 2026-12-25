package com.marklviii.assistant.voice

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.Locale
import java.util.UUID

class TtsManager(context: Context) {
    private val appContext = context.applicationContext
    private var engine: TextToSpeech? = null
    private var ready = false

    private val _speaking = MutableStateFlow(false)
    val speaking: StateFlow<Boolean> = _speaking.asStateFlow()

    init {
        runCatching {
            engine = TextToSpeech(appContext) { status ->
                ready = status == TextToSpeech.SUCCESS
                if (ready) {
                    val tts = engine ?: return@TextToSpeech
                    val res = runCatching { tts.setLanguage(Locale.getDefault()) }.getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        runCatching { tts.setLanguage(Locale.US) }
                    }
                    runCatching {
                        val activeLang = tts.voice?.locale?.language ?: Locale.getDefault().language
                        val maleVoice = tts.voices?.firstOrNull { v ->
                            v.locale.language == activeLang &&
                                v.name.lowercase(Locale.US).let { n ->
                                    n.contains("male") && !n.contains("female")
                                }
                        }
                        if (maleVoice != null) {
                            tts.voice = maleVoice
                        } else {
                            tts.setPitch(0.92f)
                        }
                    }
                    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {
                            _speaking.value = true
                        }

                        override fun onDone(utteranceId: String?) {
                            _speaking.value = false
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            _speaking.value = false
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            _speaking.value = false
                        }
                    })
                }
            }
        }
    }

    fun speak(text: String) {
        val clean = text.replace(Regex("[*_`#>]"), "").trim()
        if (!ready || clean.isEmpty()) return
        runCatching {
            engine?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, UUID.randomUUID().toString())
        }.onFailure {
            _speaking.value = false
        }
    }

    fun stop() {
        runCatching { engine?.stop() }
        _speaking.value = false
    }

    fun release() {
        stop()
        runCatching { engine?.shutdown() }
        engine = null
    }
}

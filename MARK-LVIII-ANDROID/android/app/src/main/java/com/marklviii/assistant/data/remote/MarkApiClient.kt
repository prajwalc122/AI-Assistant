package com.marklviii.assistant.data.remote

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

@Serializable
data class HealthResponse(
    val status: String,
    @SerialName("gemini_configured") val geminiConfigured: Boolean = false,
    @SerialName("auth_configured") val authConfigured: Boolean = false,
    @SerialName("default_model") val defaultModel: String = "gemini-2.5-flash"
)

@Serializable
data class ActionRequestDto(
    val id: String = "",
    val type: String,
    val params: JsonObject = JsonObject(emptyMap()),
    @SerialName("requires_confirmation") val requiresConfirmation: Boolean = false
)

@Serializable
data class ChatRequestDto(
    @SerialName("conversation_id") val conversationId: String,
    val message: String,
    val model: String? = null,
    @SerialName("device_context") val deviceContext: Map<String, String>? = null
)

@Serializable
data class ChatResponseDto(
    @SerialName("conversation_id") val conversationId: String,
    @SerialName("message_id") val messageId: String,
    val reply: String,
    val model: String,
    @SerialName("action_requests") val actionRequests: List<ActionRequestDto> = emptyList(),
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class MemoryEntryDto(
    val category: String,
    val key: String,
    val value: String,
    val updated: String = ""
)

@Serializable
data class MemoryListResponse(
    val categories: List<String> = emptyList(),
    val entries: List<MemoryEntryDto> = emptyList()
)

class MarkApiClient {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val mediaJson = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private fun normalizeBaseUrl(raw: String): String {
        val clean = raw.trim().trimEnd('/')
        if (clean.isEmpty()) throw IOException("Enter your backend server URL in Settings first.")
        val withScheme = if (clean.startsWith("http://", true) || clean.startsWith("https://", true)) {
            clean
        } else {
            "https://$clean"
        }
        return withScheme.trimEnd('/')
    }

    private fun friendlyError(err: Throwable): Throwable = when (err) {
        is UnknownHostException -> IOException("Cannot reach backend server. Check the URL and your internet connection.")
        is ConnectException -> IOException("Could not connect to backend server. Make sure it is running and reachable.")
        is SocketTimeoutException -> IOException("Server took too long to respond. Please try again.")
        else -> err
    }

    private fun httpErrorMessage(code: Int, body: String): String = when (code) {
        401, 403 -> "Unauthorized ($code). Check your Bearer Auth Token in Settings."
        429 -> "Rate limit reached (429). Wait a minute and try again."
        502, 503, 504 -> "Backend temporarily unavailable ($code). Please retry shortly."
        else -> "Server error ($code): ${body.take(180)}"
    }

    private fun Request.Builder.withAuth(token: String): Request.Builder {
        if (token.isNotBlank()) header("Authorization", "Bearer $token")
        return this
    }

    suspend fun health(baseUrl: String): Result<HealthResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val url = normalizeBaseUrl(baseUrl)
            val req = Request.Builder().url("$url/api/health").get().build()
            client.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) throw IOException(httpErrorMessage(resp.code, body))
                json.decodeFromString<HealthResponse>(body)
            }
        }.recoverCatching { throw friendlyError(it) }
    }

    suspend fun sendChat(
        baseUrl: String,
        token: String,
        payload: ChatRequestDto
    ): Result<ChatResponseDto> = withContext(Dispatchers.IO) {
        runCatching {
            val url = normalizeBaseUrl(baseUrl)
            val raw = json.encodeToString(payload)
            val req = Request.Builder()
                .url("$url/api/chat")
                .withAuth(token)
                .post(raw.toRequestBody(mediaJson))
                .build()
            client.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) throw IOException(httpErrorMessage(resp.code, body))
                json.decodeFromString<ChatResponseDto>(body)
            }
        }.recoverCatching { throw friendlyError(it) }
    }

    suspend fun fetchMemory(baseUrl: String, token: String): Result<List<MemoryEntryDto>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val url = normalizeBaseUrl(baseUrl)
                val req = Request.Builder()
                    .url("$url/api/memory")
                    .withAuth(token)
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) throw IOException(httpErrorMessage(resp.code, body))
                    json.decodeFromString<MemoryListResponse>(body).entries
                }
            }.recoverCatching { throw friendlyError(it) }
        }

    suspend fun upsertMemory(
        baseUrl: String,
        token: String,
        category: String,
        key: String,
        value: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val url = normalizeBaseUrl(baseUrl)
            val raw = json.encodeToString(MemoryEntryDto(category = category, key = key, value = value))
            val req = Request.Builder()
                .url("$url/api/memory")
                .withAuth(token)
                .post(raw.toRequestBody(mediaJson))
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) throw IOException(httpErrorMessage(resp.code, resp.body?.string().orEmpty()))
            }
        }.recoverCatching { throw friendlyError(it) }
    }

    suspend fun deleteMemory(
        baseUrl: String,
        token: String,
        category: String,
        key: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val url = normalizeBaseUrl(baseUrl)
            val cEnc = URLEncoder.encode(category, "UTF-8")
            val kEnc = URLEncoder.encode(key, "UTF-8")
            val req = Request.Builder()
                .url("$url/api/memory/$cEnc/$kEnc")
                .withAuth(token)
                .delete()
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful && resp.code != 404) {
                    throw IOException(httpErrorMessage(resp.code, resp.body?.string().orEmpty()))
                }
            }
        }.recoverCatching { throw friendlyError(it) }
    }

    suspend fun clearConversation(baseUrl: String, token: String, conversationId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val url = normalizeBaseUrl(baseUrl)
                val idEnc = URLEncoder.encode(conversationId, "UTF-8")
                val req = Request.Builder()
                    .url("$url/api/conversations/$idEnc/clear")
                    .withAuth(token)
                    .post("{}".toRequestBody(mediaJson))
                    .build()
                client.newCall(req).execute().use { /* best-effort remote sync */ }
            }
        }

    suspend fun deleteConversation(baseUrl: String, token: String, conversationId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val url = normalizeBaseUrl(baseUrl)
                val idEnc = URLEncoder.encode(conversationId, "UTF-8")
                val req = Request.Builder()
                    .url("$url/api/conversations/$idEnc")
                    .withAuth(token)
                    .delete()
                    .build()
                client.newCall(req).execute().use { /* best-effort remote sync */ }
            }
        }
}

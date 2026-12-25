package com.marklviii.assistant.data.repository

import com.marklviii.assistant.data.local.AppDatabase
import com.marklviii.assistant.data.local.ConversationEntity
import com.marklviii.assistant.data.local.MemoryEntity
import com.marklviii.assistant.data.local.MessageEntity
import com.marklviii.assistant.data.preferences.UserPreferences
import com.marklviii.assistant.data.remote.ActionRequestDto
import com.marklviii.assistant.data.remote.ChatRequestDto
import com.marklviii.assistant.data.remote.MarkApiClient
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import java.time.LocalDate
import java.util.UUID

data class SendOutcome(
    val reply: String,
    val model: String,
    val actionRequests: List<ActionRequestDto>
)

class AssistantRepository(
    private val db: AppDatabase,
    private val api: MarkApiClient,
    private val preferences: UserPreferences
) {
    fun observeConversations(): Flow<List<ConversationEntity>> = db.conversationDao().observeAll()

    fun observeMessages(conversationId: String): Flow<List<MessageEntity>> =
        db.messageDao().observeByConversation(conversationId)

    fun observeMemory(): Flow<List<MemoryEntity>> = db.memoryDao().observeAll()

    suspend fun createConversation(title: String = "New conversation"): String {
        val id = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        db.conversationDao().upsert(ConversationEntity(id, title, now, now))
        return id
    }

    suspend fun sendMessage(
        conversationId: String,
        text: String,
        deviceContext: Map<String, String>
    ): Result<SendOutcome> {
        val prefs = preferences.prefsFlow.first()
        val now = System.currentTimeMillis()
        val title = text.take(44).let { if (text.length > 44) "$it..." else it }

        db.conversationDao().upsert(ConversationEntity(conversationId, title, now, now))
        db.messageDao().upsert(
            MessageEntity(UUID.randomUUID().toString(), conversationId, "user", text, null, null, now)
        )

        val request = ChatRequestDto(conversationId, text, prefs.selectedModel, deviceContext)
        return api.sendChat(prefs.backendUrl, prefs.authToken, request).map { resp ->
            val ts = System.currentTimeMillis()
            val summary = resp.actionRequests.takeIf { it.isNotEmpty() }?.joinToString(", ") { it.type }
            db.messageDao().upsert(
                MessageEntity(
                    id = resp.messageId.ifBlank { UUID.randomUUID().toString() },
                    conversationId = conversationId,
                    role = "assistant",
                    content = resp.reply,
                    model = resp.model,
                    actionSummary = summary,
                    createdAt = ts
                )
            )
            db.conversationDao().touch(conversationId, ts)
            SendOutcome(resp.reply, resp.model, resp.actionRequests)
        }
    }

    suspend fun clearConversation(conversationId: String) {
        db.messageDao().clearConversation(conversationId)
        val prefs = preferences.prefsFlow.first()
        api.clearConversation(prefs.backendUrl, prefs.authToken, conversationId)
    }

    suspend fun deleteConversation(conversationId: String) {
        db.conversationDao().deleteById(conversationId)
        val prefs = preferences.prefsFlow.first()
        api.deleteConversation(prefs.backendUrl, prefs.authToken, conversationId)
    }

    suspend fun syncMemoryFromServer(): Result<Unit> {
        val prefs = preferences.prefsFlow.first()
        return api.fetchMemory(prefs.backendUrl, prefs.authToken).map { entries ->
            db.memoryDao().deleteAll()
            entries.forEach { e ->
                db.memoryDao().upsert(
                    MemoryEntity(e.category, e.key, e.value, e.updated.ifBlank { LocalDate.now().toString() })
                )
            }
        }
    }

    suspend fun saveMemory(category: String, key: String, value: String): Result<Unit> {
        val cleanKey = key.trim().lowercase().replace(Regex("[^a-z0-9_]+"), "_").trim('_')
        db.memoryDao().upsert(MemoryEntity(category, cleanKey, value.trim(), LocalDate.now().toString()))
        val prefs = preferences.prefsFlow.first()
        return api.upsertMemory(prefs.backendUrl, prefs.authToken, category, cleanKey, value.trim())
    }

    suspend fun deleteMemory(category: String, key: String): Result<Unit> {
        db.memoryDao().delete(category, key)
        val prefs = preferences.prefsFlow.first()
        return api.deleteMemory(prefs.backendUrl, prefs.authToken, category, key)
    }
}

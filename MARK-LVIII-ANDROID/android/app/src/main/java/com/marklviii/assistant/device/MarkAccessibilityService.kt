package com.marklviii.assistant.device

import android.accessibilityservice.AccessibilityService
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.Locale

sealed interface AgentTask {
    data class TypeAndSearch(
        val targetPackage: String?,
        val query: String,
        val autoPlayFirstResult: Boolean = false
    ) : AgentTask

    data class WhatsAppSend(
        val contactName: String,
        val message: String,
        val hasDirectChatOpened: Boolean,
        val autoSend: Boolean
    ) : AgentTask

    data class ClickText(val label: String) : AgentTask
    data class TypeText(val text: String) : AgentTask
    data object PressEnter : AgentTask
    data object ScrollDown : AgentTask
    data object ScrollUp : AgentTask
}

class MarkAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var activeTask: AgentTask? = null
    private var stage: Int = 0
    private var attempts: Int = 0
    private val maxAttempts = 20

    private val tickRunnable = object : Runnable {
        override fun run() {
            val task = activeTask ?: return
            attempts++
            if (attempts > maxAttempts) {
                activeTask = null
                return
            }
            val done = runCatching { processTask(task) }.getOrDefault(false)
            if (done) {
                activeTask = null
            } else {
                handler.postDelayed(this, 420L)
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {
        handler.removeCallbacks(tickRunnable)
        activeTask = null
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (activeTask != null && event != null) {
            handler.removeCallbacks(tickRunnable)
            handler.postDelayed(tickRunnable, 280L)
        }
    }

    fun submit(task: AgentTask) {
        handler.removeCallbacks(tickRunnable)
        activeTask = task
        stage = 0
        attempts = 0
        handler.postDelayed(tickRunnable, 700L)
    }

    fun performGlobalCommand(command: String): Boolean = when (command) {
        "go_home" -> performGlobalAction(GLOBAL_ACTION_HOME)
        "go_back" -> performGlobalAction(GLOBAL_ACTION_BACK)
        "open_recents" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
        "open_notifications" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
        else -> false
    }

    private fun processTask(task: AgentTask): Boolean {
        val root = rootInActiveWindow ?: return false
        return when (task) {
            is AgentTask.TypeAndSearch -> handleTypeAndSearch(root, task)
            is AgentTask.WhatsAppSend -> handleWhatsAppSend(root, task)
            is AgentTask.ClickText -> clickNodeByText(root, task.label)
            is AgentTask.TypeText -> typeIntoFocusedOrFirstEditable(root, task.text)
            is AgentTask.PressEnter -> submitEditable(root)
            is AgentTask.ScrollDown -> scrollNode(root, forward = true)
            is AgentTask.ScrollUp -> scrollNode(root, forward = false)
        }
    }

    private fun handleTypeAndSearch(root: AccessibilityNodeInfo, task: AgentTask.TypeAndSearch): Boolean {
        if (stage == 0) {
            val pkg = root.packageName?.toString().orEmpty()
            if (task.targetPackage != null && pkg != task.targetPackage && pkg != "com.google.android.youtube") {
                return false
            }
            val edit = findFirstEditable(root)
            if (edit != null) {
                setNodeText(edit, task.query)
                stage = 1
                attempts = 0
                return false
            }
            // Tap search icon if no text field is visible yet
            val searchBtn = findSearchTrigger(root)
            if (searchBtn != null) {
                performClickOnSelfOrParent(searchBtn)
                return false
            }
            return false
        }

        if (stage == 1) {
            val submitted = submitEditable(root)
            if (submitted) {
                if (!task.autoPlayFirstResult) return true
                stage = 2
                attempts = 0
                return false
            }
            return false
        }

        if (stage == 2 && attempts >= 3) {
            // Auto-tap the first playable video card matching query or YouTube result item
            val videoNode = findFirstVideoResult(root, task.query)
            if (videoNode != null) {
                performClickOnSelfOrParent(videoNode)
                return true
            }
        }
        return false
    }

    private fun handleWhatsAppSend(root: AccessibilityNodeInfo, task: AgentTask.WhatsAppSend): Boolean {
        val pkg = root.packageName?.toString().orEmpty()
        if (pkg != "com.whatsapp" && pkg != "com.whatsapp.w4b") {
            return false
        }

        if (!task.hasDirectChatOpened) {
            if (stage == 0) {
                val edit = findFirstEditable(root)
                if (edit != null) {
                    setNodeText(edit, task.contactName)
                    stage = 1
                    attempts = 0
                    return false
                }
                val searchBtn = findSearchTrigger(root)
                if (searchBtn != null) {
                    performClickOnSelfOrParent(searchBtn)
                }
                return false
            }
            if (stage == 1 && attempts >= 2) {
                if (clickNodeByText(root, task.contactName, skipEditable = true)) {
                    stage = 2
                    attempts = 0
                }
                return false
            }
        } else if (stage < 2) {
            stage = 2
        }

        if (stage == 2) {
            val messageBox = findWhatsAppEntry(root) ?: findFirstEditable(root)
            if (messageBox != null) {
                val currentText = messageBox.text?.toString().orEmpty()
                if (!currentText.contains(task.message.take(12))) {
                    setNodeText(messageBox, task.message)
                }
                if (!task.autoSend) return true
                stage = 3
                attempts = 0
                return false
            }
            return false
        }

        if (stage == 3) {
            val sendBtn = findWhatsAppSendButton(root)
            if (sendBtn != null) {
                performClickOnSelfOrParent(sendBtn)
                return true
            }
        }
        return false
    }

    private fun findFirstEditable(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isEditable || node.className?.toString() == "android.widget.EditText") {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findFirstEditable(child)
            if (found != null) return found
        }
        return null
    }

    private fun findWhatsAppEntry(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/entry")
            .ifEmpty { root.findAccessibilityNodeInfosByViewId("com.whatsapp.w4b:id/entry") }
        return byId.firstOrNull()
    }

    private fun findWhatsAppSendButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send")
            .ifEmpty { root.findAccessibilityNodeInfosByViewId("com.whatsapp.w4b:id/send") }
        byId.firstOrNull { it.isVisibleToUser }?.let { return it }
        return findByDescriptionContains(root, "send")
    }

    private fun findSearchTrigger(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        return findByDescriptionContains(root, "search")
            ?: root.findAccessibilityNodeInfosByViewId("com.google.android.youtube:id/menu_item_1").firstOrNull()
            ?: root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/menuitem_search").firstOrNull()
    }

    private fun findByDescriptionContains(node: AccessibilityNodeInfo, needle: String): AccessibilityNodeInfo? {
        val desc = node.contentDescription?.toString()?.lowercase(Locale.getDefault()).orEmpty()
        if (desc.contains(needle) && node.isVisibleToUser && (node.isClickable || node.parent?.isClickable == true)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findByDescriptionContains(child, needle)
            if (found != null) return found
        }
        return null
    }

    private fun clickNodeByText(
        root: AccessibilityNodeInfo,
        label: String,
        skipEditable: Boolean = false
    ): Boolean {
        val needle = label.trim().lowercase(Locale.getDefault())
        if (needle.isEmpty()) return false
        val stack = ArrayDeque<AccessibilityNodeInfo>()
        stack.add(root)
        while (stack.isNotEmpty()) {
            val node = stack.removeFirst()
            if (!(skipEditable && node.isEditable)) {
                val text = node.text?.toString()?.lowercase(Locale.getDefault()).orEmpty()
                val desc = node.contentDescription?.toString()?.lowercase(Locale.getDefault()).orEmpty()
                if ((text.contains(needle) || desc.contains(needle)) && node.isVisibleToUser) {
                    if (performClickOnSelfOrParent(node)) return true
                }
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let(stack::add)
            }
        }
        return false
    }

    private fun findFirstVideoResult(root: AccessibilityNodeInfo, query: String): AccessibilityNodeInfo? {
        val words = query.lowercase(Locale.getDefault()).split(" ").filter { it.length > 2 }
        val stack = ArrayDeque<AccessibilityNodeInfo>()
        stack.add(root)
        while (stack.isNotEmpty()) {
            val node = stack.removeFirst()
            val desc = node.contentDescription?.toString()?.lowercase(Locale.getDefault()).orEmpty()
            if (desc.length > 15 && node.isVisibleToUser && node.isClickable &&
                (words.isEmpty() || words.any { desc.contains(it) }) &&
                !desc.contains("search") && !desc.contains("filter")
            ) {
                return node
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let(stack::add)
            }
        }
        return null
    }

    private fun typeIntoFocusedOrFirstEditable(root: AccessibilityNodeInfo, text: String): Boolean {
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable }
        val target = focused ?: findFirstEditable(root) ?: return false
        return setNodeText(target, text)
    }

    private fun setNodeText(node: AccessibilityNodeInfo, text: String): Boolean {
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun submitEditable(root: AccessibilityNodeInfo): Boolean {
        val edit = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable }
            ?: findFirstEditable(root)
        if (edit != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (edit.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                return true
            }
        }
        val submitBtn = findByDescriptionContains(root, "search")
        return submitBtn != null && performClickOnSelfOrParent(submitBtn)
    }

    private fun scrollNode(root: AccessibilityNodeInfo, forward: Boolean): Boolean {
        val action = if (forward) {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        } else {
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        }
        val stack = ArrayDeque<AccessibilityNodeInfo>()
        stack.add(root)
        while (stack.isNotEmpty()) {
            val node = stack.removeFirst()
            if (node.isScrollable && node.performAction(action)) return true
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let(stack::add)
            }
        }
        return false
    }

    private fun performClickOnSelfOrParent(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        var depth = 0
        while (cur != null && depth < 5) {
            if (cur.isClickable) {
                return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            cur = cur.parent
            depth++
        }
        return false
    }

    companion object {
        @Volatile
        var instance: MarkAccessibilityService? = null
            private set

        fun isRunning(): Boolean = instance != null
    }
}

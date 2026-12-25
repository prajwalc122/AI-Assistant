package com.marklviii.assistant

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.marklviii.assistant.ui.AssistantViewModel
import com.marklviii.assistant.ui.screens.ChatScreen
import com.marklviii.assistant.ui.screens.HistoryScreen
import com.marklviii.assistant.ui.screens.MemoryScreen
import com.marklviii.assistant.ui.screens.SettingsScreen
import com.marklviii.assistant.ui.theme.MarkLviiiTheme

private enum class AppTab(val label: String) {
    CHAT("Chat"),
    HISTORY("History"),
    MEMORY("Memory"),
    SETTINGS("Settings")
}

class MainActivity : ComponentActivity() {
    private val viewModel: AssistantViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        setContent {
            val prefs by viewModel.prefs.collectAsState()
            MarkLviiiTheme(darkTheme = prefs.darkTheme) {
                MarkLviiiApp(viewModel)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MarkLviiiApp(viewModel: AssistantViewModel) {
    val context = LocalContext.current
    val prefs by viewModel.prefs.collectAsState()
    val messages by viewModel.messages.collectAsState()
    val conversations by viewModel.conversations.collectAsState()
    val activeId by viewModel.activeConversationId.collectAsState()
    val memoryEntries by viewModel.memoryEntries.collectAsState()
    val loading by viewModel.loading.collectAsState()
    val error by viewModel.error.collectAsState()
    val speechState by viewModel.speech.state.collectAsState()
    val actionResults by viewModel.lastActionResults.collectAsState()
    val healthStatus by viewModel.healthStatus.collectAsState()

    var currentTab by remember { mutableStateOf(AppTab.CHAT) }
    var accessibilityEnabled by remember { mutableStateOf(viewModel.isAccessibilityEnabled()) }
    val lifecycleOwner = LocalLifecycleOwner.current

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                accessibilityEnabled = viewModel.isAccessibilityEnabled()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val micPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) viewModel.speech.startListening()
    }

    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    val contactsPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    val callPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(title = { Text(prefs.assistantName) })
        },
        bottomBar = {
            NavigationBar {
                AppTab.entries.forEach { tab ->
                    val icon = when (tab) {
                        AppTab.CHAT -> Icons.Filled.ChatBubble
                        AppTab.HISTORY -> Icons.Filled.History
                        AppTab.MEMORY -> Icons.Filled.Psychology
                        AppTab.SETTINGS -> Icons.Filled.Settings
                    }
                    NavigationBarItem(
                        selected = currentTab == tab,
                        onClick = { currentTab = tab },
                        icon = { Icon(icon, contentDescription = tab.label) },
                        label = { Text(tab.label) }
                    )
                }
            }
        }
    ) { padding ->
        androidx.compose.foundation.layout.Box(modifier = Modifier.padding(padding)) {
            when (currentTab) {
                AppTab.CHAT -> ChatScreen(
                    assistantName = prefs.assistantName,
                    messages = messages,
                    loading = loading,
                    error = error,
                    speechState = speechState,
                    actionResults = actionResults,
                    onSend = viewModel::sendMessage,
                    onToggleVoice = {
                        if (speechState.listening) {
                            viewModel.speech.stopListening()
                        } else {
                            val granted = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.RECORD_AUDIO
                            ) == PackageManager.PERMISSION_GRANTED
                            if (granted) viewModel.speech.startListening()
                            else micPermission.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    onClearConversation = viewModel::clearCurrentConversation,
                    onDismissError = viewModel::dismissError
                )

                AppTab.HISTORY -> HistoryScreen(
                    conversations = conversations,
                    activeId = activeId,
                    onSelect = { id ->
                        viewModel.selectConversation(id)
                        currentTab = AppTab.CHAT
                    },
                    onCreate = {
                        viewModel.newConversation()
                        currentTab = AppTab.CHAT
                    },
                    onDelete = viewModel::deleteConversation
                )

                AppTab.MEMORY -> MemoryScreen(
                    entries = memoryEntries,
                    onSave = viewModel::saveMemory,
                    onDelete = viewModel::deleteMemory,
                    onSync = viewModel::syncMemory
                )

                AppTab.SETTINGS -> SettingsScreen(
                    prefs = prefs,
                    healthStatus = healthStatus,
                    onSave = { url, token, model, name, dark, autoSpeak ->
                        viewModel.updatePrefs(url, token, model, name, dark, autoSpeak)
                    },
                    onTestConnection = viewModel::checkBackendHealth,
                    onOpenAccessibilitySettings = viewModel::openAccessibilitySettings,
                    onRequestContactsPermission = {
                        contactsPermission.launch(Manifest.permission.READ_CONTACTS)
                    },
                    onRequestCallPermission = {
                        callPermission.launch(Manifest.permission.CALL_PHONE)
                    },
                    accessibilityEnabled = accessibilityEnabled
                )
            }
        }
    }
}

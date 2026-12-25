package com.marklviii.assistant.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.marklviii.assistant.data.preferences.AssistantPrefs

@Composable
fun SettingsScreen(
    prefs: AssistantPrefs,
    healthStatus: String?,
    onSave: (
        backendUrl: String,
        authToken: String,
        selectedModel: String,
        assistantName: String,
        darkTheme: Boolean,
        autoSpeak: Boolean
    ) -> Unit,
    onTestConnection: (String) -> Unit,
    onOpenAccessibilitySettings: () -> Unit = {},
    onRequestContactsPermission: () -> Unit = {},
    onRequestCallPermission: () -> Unit = {},
    accessibilityEnabled: Boolean = false
) {
    var backendUrl by remember(prefs.backendUrl) { mutableStateOf(prefs.backendUrl) }
    var authToken by remember(prefs.authToken) { mutableStateOf(prefs.authToken) }
    var selectedModel by remember(prefs.selectedModel) { mutableStateOf(prefs.selectedModel) }
    var assistantName by remember(prefs.assistantName) { mutableStateOf(prefs.assistantName) }
    var darkTheme by remember(prefs.darkTheme) { mutableStateOf(prefs.darkTheme) }
    var autoSpeak by remember(prefs.autoSpeakReplies) { mutableStateOf(prefs.autoSpeakReplies) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Settings", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(
            "The Gemini API key stays strictly on your FastAPI server and is never stored inside this APK.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        OutlinedTextField(
            value = backendUrl,
            onValueChange = { backendUrl = it },
            label = { Text("Backend Server URL (HTTPS recommended)") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        OutlinedTextField(
            value = authToken,
            onValueChange = { authToken = it },
            label = { Text("Backend Bearer Auth Token") },
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        OutlinedTextField(
            value = selectedModel,
            onValueChange = { selectedModel = it },
            label = { Text("Gemini Model (e.g. gemini-2.5-flash, gemini-2.5-flash-lite)") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        OutlinedTextField(
            value = assistantName,
            onValueChange = { assistantName = it },
            label = { Text("Assistant Name") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Dark theme", style = MaterialTheme.typography.bodyMedium)
            Switch(checked = darkTheme, onCheckedChange = { darkTheme = it })
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Speak replies automatically (TTS)", style = MaterialTheme.typography.bodyMedium)
            Switch(checked = autoSpeak, onCheckedChange = { autoSpeak = it })
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(
                onClick = { onSave(backendUrl, authToken, selectedModel, assistantName, darkTheme, autoSpeak) }
            ) {
                Text("Save Settings")
            }
            OutlinedButton(onClick = { onTestConnection(backendUrl) }) {
                Text("Test Backend")
            }
        }

        if (!healthStatus.isNullOrBlank()) {
            Text(
                healthStatus,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Text(
            "Hands-Free Agent Permissions",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(top = 12.dp)
        )
        Text(
            "Enable Accessibility Agent so Ninja can type searches, tap buttons, and press Send inside YouTube, WhatsApp, and other apps without touching the screen.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        OutlinedButton(onClick = onOpenAccessibilitySettings, modifier = Modifier.fillMaxWidth()) {
            Text(
                if (accessibilityEnabled) "Accessibility Agent: Active (Manage)"
                else "Enable Accessibility Agent"
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(onClick = onRequestContactsPermission, modifier = Modifier.weight(1f)) {
                Text("Allow Contacts")
            }
            OutlinedButton(onClick = onRequestCallPermission, modifier = Modifier.weight(1f)) {
                Text("Allow Calls")
            }
        }
    }
}

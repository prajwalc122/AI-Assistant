package com.marklviii.assistant.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val VoidBg = Color(0xFF00060A)
val PanelBg = Color(0xFF010D14)
val PanelElevated = Color(0xFF03141E)
val BorderLine = Color(0xFF0D3347)
val ArcCyan = Color(0xFF00D4FF)
val ArcWhite = Color(0xFFD8F8FF)
val ArcMuted = Color(0xFF6B93A8)
val ArcAmber = Color(0xFFFFB547)
val ArcGreen = Color(0xFF00FF88)
val ArcRed = Color(0xFFFF3355)

private val DarkColors = darkColorScheme(
    primary = ArcCyan,
    onPrimary = VoidBg,
    secondary = ArcAmber,
    onSecondary = VoidBg,
    background = VoidBg,
    onBackground = ArcWhite,
    surface = PanelBg,
    onSurface = ArcWhite,
    surfaceVariant = PanelElevated,
    onSurfaceVariant = ArcMuted,
    outline = BorderLine,
    error = ArcRed,
    onError = Color.White
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF007EA7),
    onPrimary = Color.White,
    secondary = Color(0xFFD97706),
    onSecondary = Color.White,
    background = Color(0xFFF5F8FA),
    onBackground = Color(0xFF0B1C26),
    surface = Color.White,
    onSurface = Color(0xFF0B1C26),
    surfaceVariant = Color(0xFFE9F1F5),
    onSurfaceVariant = Color(0xFF4B6877),
    outline = Color(0xFFCADAE3),
    error = Color(0xFFDC2626),
    onError = Color.White
)

@Composable
fun MarkLviiiTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}

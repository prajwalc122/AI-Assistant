package com.marklviii.assistant.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

@Composable
fun ArcCoreOrb(
    listening: Boolean,
    thinking: Boolean,
    modifier: Modifier = Modifier,
    size: Dp = 56.dp,
    onClick: (() -> Unit)? = null
) {
    val primary = MaterialTheme.colorScheme.primary
    val secondary = MaterialTheme.colorScheme.secondary
    val ringColor = if (listening) secondary else primary

    val transition = rememberInfiniteTransition(label = "arc_core")
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (listening || thinking) 2200 else 9000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "arc_rotation"
    )
    val pulse by transition.animateFloat(
        initialValue = 0.88f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (listening) 650 else 1800),
            repeatMode = RepeatMode.Reverse
        ),
        label = "arc_pulse"
    )

    val boxModifier = if (onClick != null) modifier.size(size).clickable(onClick = onClick) else modifier.size(size)

    Box(modifier = boxModifier, contentAlignment = Alignment.Center) {
        Canvas(modifier = Modifier.size(size)) {
            val strokeOuter = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
            val strokeInner = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
            val pad = 4.dp.toPx()
            val arcSize = Size(this.size.width - pad * 2, this.size.height - pad * 2)

            drawArc(
                color = ringColor.copy(alpha = 0.22f),
                startAngle = 0f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = Offset(pad, pad),
                size = arcSize,
                style = strokeInner
            )
            drawArc(
                color = ringColor,
                startAngle = angle,
                sweepAngle = 110f,
                useCenter = false,
                topLeft = Offset(pad, pad),
                size = arcSize,
                style = strokeOuter
            )
            drawArc(
                color = ringColor.copy(alpha = 0.75f),
                startAngle = angle + 180f,
                sweepAngle = 70f,
                useCenter = false,
                topLeft = Offset(pad, pad),
                size = arcSize,
                style = strokeOuter
            )
            drawCircle(
                color = ringColor.copy(alpha = if (listening) 0.28f else 0.14f),
                radius = (this.size.minDimension / 2f - 10.dp.toPx()) * pulse
            )
        }
        Icon(
            imageVector = if (listening) Icons.Filled.Stop else Icons.Filled.Mic,
            contentDescription = if (listening) "Stop listening" else "Start voice input",
            tint = ringColor
        )
    }
}

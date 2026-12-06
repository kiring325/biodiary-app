package jp.morinote.app

import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// テーマのメインの色（primary）は背景と同じ深緑なので、Material の部品が既定で使う primary の文字や線は
// 背景に溶けて読めない。文字色を決めていない部品には、ここの白の配色を付ける。
private val ReadableBackground = Color(0xFF203620)

@Composable
internal fun readableTextButtonColors() = ButtonDefaults.textButtonColors(contentColor = Color.White)

@Composable
internal fun readableOutlinedButtonColors() = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)

@Composable
internal fun readableTextFieldColors() = TextFieldDefaults.colors(
    focusedLabelColor = Color.White,
    focusedIndicatorColor = Color.White,
    cursorColor = Color.White,
)

@Composable
internal fun readableOutlinedTextFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedLabelColor = Color.White,
    focusedBorderColor = Color.White,
    cursorColor = Color.White,
)

@Composable
internal fun readableCheckboxColors() = CheckboxDefaults.colors(
    checkedColor = Color.White,
    uncheckedColor = Color.White,
    checkmarkColor = ReadableBackground,
)

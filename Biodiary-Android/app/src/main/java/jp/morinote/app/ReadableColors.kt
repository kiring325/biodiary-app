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

// 塗りのボタン：背景の深緑より明るい緑で塗り、ボタンの形が分かるようにする
private val ReadableButtonGreen = Color(0xFF3B663B)

@Composable
internal fun readableButtonColors() = ButtonDefaults.buttonColors(
    containerColor = ReadableButtonGreen,
    contentColor = Color.White,
    disabledContainerColor = ReadableButtonGreen.copy(alpha = .38f),
    disabledContentColor = Color.White.copy(alpha = .45f),
)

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

// 削除など取り消せない操作の塗りのボタン：ほかの「削除」の文字と同じ系統の赤
private val DangerButtonRed = Color(0xFF9E3A40)

@Composable
internal fun dangerButtonColors() = ButtonDefaults.buttonColors(
    containerColor = DangerButtonRed,
    contentColor = Color.White,
    disabledContainerColor = DangerButtonRed.copy(alpha = .38f),
    disabledContentColor = Color.White.copy(alpha = .45f),
)

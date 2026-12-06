package jp.morinote.app

import java.io.ByteArrayOutputStream

// 共有する写真から、撮影情報（位置・日時・機種・持ち主の名前など）を外すための処理。
// JPEG は画像の部分には手を付けずに、情報の部分（APP1〜APP15・コメント）だけを取り除くので、画質は落ちない。
// 写真の向きだけは表示に必要なので、向きだけを書いた小さな撮影情報を入れ直す。
internal object PhotoPrivacy {
    // 残す部分：APP0（JFIF）、APP2（色の情報 ICC）、APP14（Adobe の色の並び）。ほかの APPn とコメントは外す
    private fun keepSegment(marker: Int): Boolean = when (marker) {
        0xE0, 0xE2, 0xEE -> true
        in 0xE1..0xEF, 0xFE -> false
        else -> true
    }

    /**
     * JPEG から撮影情報を取り除いたものを返す。JPEG でない・壊れているときは null（呼ぶ側で描き直す）。
     * orientation は EXIF の向き（1〜8）。2〜8 のときだけ、向きを書いた撮影情報を入れ直す。
     * 画像の終わり（EOI）より後ろに付いているデータ（動く写真の動画など）も外す。
     */
    fun jpegWithoutMetadata(bytes: ByteArray, orientation: Int): ByteArray? {
        fun u8(index: Int) = bytes[index].toInt() and 0xFF
        if (bytes.size < 4 || u8(0) != 0xFF || u8(1) != 0xD8) return null
        val out = ByteArrayOutputStream(bytes.size)
        out.write(0xFF); out.write(0xD8)
        if (orientation in 2..8) out.write(orientationSegment(orientation))
        var pos = 2
        while (pos + 1 < bytes.size) {
            if (u8(pos) != 0xFF) return null
            val marker = u8(pos + 1)
            when {
                marker == 0xFF -> pos += 1 // 埋め草
                marker == 0xD9 -> { out.write(0xFF); out.write(0xD9); return out.toByteArray() }
                marker == 0x01 || marker in 0xD0..0xD7 -> { out.write(bytes, pos, 2); pos += 2 }
                else -> {
                    if (pos + 3 >= bytes.size) return null
                    val length = (u8(pos + 2) shl 8) or u8(pos + 3)
                    if (length < 2 || pos + 2 + length > bytes.size) return null
                    if (keepSegment(marker)) out.write(bytes, pos, 2 + length)
                    pos += 2 + length
                    if (marker == 0xDA) {
                        // 画像の本体：次の印（0xFF のあとに 00・RSTn・埋め草以外が来るところ）までをそのまま写す
                        val start = pos
                        while (pos + 1 < bytes.size) {
                            if (u8(pos) == 0xFF) {
                                val next = u8(pos + 1)
                                if (next == 0x00 || next in 0xD0..0xD7) { pos += 2; continue }
                                if (next == 0xFF) { pos += 1; continue }
                                break
                            }
                            pos += 1
                        }
                        out.write(bytes, start, pos - start)
                    }
                }
            }
        }
        return null
    }

    // 向き（Orientation）だけを書いた EXIF（APP1）
    private fun orientationSegment(orientation: Int): ByteArray = byteArrayOf(
        0xFF.toByte(), 0xE1.toByte(), 0x00, 0x22,
        'E'.code.toByte(), 'x'.code.toByte(), 'i'.code.toByte(), 'f'.code.toByte(), 0, 0,
        'M'.code.toByte(), 'M'.code.toByte(), 0x00, 0x2A, 0, 0, 0, 8,
        0, 1,
        0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation.toByte(), 0, 0,
        0, 0, 0, 0,
    )
}

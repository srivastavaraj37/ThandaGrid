package expo.modules.talkaudio

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import java.io.ByteArrayOutputStream
import java.nio.ByteOrder

/** 16 kHz mono speech to AAC (ADTS): about ten times smaller, so it is sent quickly on a slow connection. */
internal object Aac {
  fun encode(pcm: ShortArray, rate: Int): ByteArray {
    val out = ByteArrayOutputStream(pcm.size / 4)
    val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    try {
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 32_000)
      }
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
      val info = MediaCodec.BufferInfo()
      var at = 0
      var fed = false
      var idle = 0
      while (idle < 200) {
        if (!fed) {
          val i = codec.dequeueInputBuffer(10_000)
          if (i >= 0) {
            val buffer = codec.getInputBuffer(i)!!.order(ByteOrder.nativeOrder()).asShortBuffer()
            val n = minOf(buffer.remaining(), pcm.size - at)
            buffer.put(pcm, at, n)
            val time = at * 1_000_000L / rate
            at += n
            fed = at >= pcm.size
            codec.queueInputBuffer(i, 0, n * 2, time, if (fed) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
          }
        }
        val o = codec.dequeueOutputBuffer(info, 10_000)
        if (o < 0) {
          idle++
          continue
        }
        idle = 0
        if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
          val frame = ByteArray(info.size)
          codec.getOutputBuffer(o)!!.apply {
            position(info.offset)
            get(frame)
          }
          out.write(adtsHeader(frame.size + 7))
          out.write(frame)
        }
        codec.releaseOutputBuffer(o, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
      codec.stop()
    } finally {
      codec.release()
    }
    return out.toByteArray()
  }

  /** AAC-LC, 16 kHz (index 8), one channel. */
  private fun adtsHeader(length: Int): ByteArray = byteArrayOf(
    0xFF.toByte(),
    0xF1.toByte(),
    ((1 shl 6) or (8 shl 2)).toByte(),
    ((1 shl 6) or (length shr 11)).toByte(),
    ((length shr 3) and 0xFF).toByte(),
    (((length and 7) shl 5) or 0x1F).toByte(),
    0xFC.toByte()
  )
}

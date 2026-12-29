package expo.modules.talkaudio

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * A conversation with Saathi: the microphone stays open while Saathi speaks, and the phone's echo cancelling takes
 * Saathi's own voice out of it. The sound is only kept in memory (the last half minute) and never written to a file.
 */
class TalkAudioModule : Module() {
  private var mic: OpenMic? = null
  private var voice: Voice? = null
  private var focus: AudioFocusRequest? = null

  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("no context")
  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("TalkAudio")
    Events("level", "voice")

    /** Opens the microphone. False when another app holds it or the permission is missing. */
    AsyncFunction("start") {
      closeMic()
      if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        return@AsyncFunction false
      }
      val opened = OpenMic.open { level, tone -> sendEvent("level", mapOf("level" to level, "tone" to tone)) } ?: return@AsyncFunction false
      mic = opened
      takeFocus()
      true
    }

    Function("stop") {
      closeMic()
      closeVoice()
      dropFocus()
    }

    /** The last `ms` milliseconds from the microphone, as AAC in base64. */
    AsyncFunction("take") { ms: Int ->
      val pcm = mic?.last(ms) ?: ShortArray(0)
      if (pcm.isEmpty()) "" else Base64.encodeToString(Aac.encode(pcm, RATE_IN), Base64.NO_WRAP)
    }

    /** Plays the voice from our server while it still arrives. "voice" events: start, end or error, with this id. */
    Function("speak") { id: Int, url: String, text: String ->
      closeVoice()
      voice = Voice(url, text) { state, message -> sendEvent("voice", mapOf("id" to id, "state" to state, "message" to message)) }.also { it.start() }
    }
    Function("pauseVoice") { voice?.pause() }
    Function("resumeVoice") { voice?.resume() }
    Function("stopVoice") { closeVoice() }

    OnDestroy {
      closeMic()
      closeVoice()
      dropFocus()
    }
  }

  private fun closeMic() {
    mic?.close()
    mic = null
  }

  private fun closeVoice() {
    voice?.close()
    voice = null
  }

  /** Music from another app stops while the family talks with Saathi. */
  private fun takeFocus() {
    dropFocus()
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .setOnAudioFocusChangeListener { }
      .build()
    audioManager.requestAudioFocus(request)
    focus = request
  }

  private fun dropFocus() {
    focus?.let { audioManager.abandonAudioFocusRequest(it) }
    focus = null
  }

  companion object {
    const val RATE_IN = 16_000
  }
}

/** The open microphone: every 100 ms how loud it is and how much it sounds like a voice, and the last half minute of sound in memory. */
private class OpenMic private constructor(private val record: AudioRecord, private val onLevel: (Double, Double) -> Unit) {
  private val ring = ShortArray(TalkAudioModule.RATE_IN * 30)
  private var written = 0L
  private val effects = listOfNotNull(
    if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(record.audioSessionId) else null,
    if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(record.audioSessionId) else null
  )

  // The phone's own volume control lifts a far TV to the level of a near voice: off, so near and far stay apart.
  private val gain = if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(record.audioSessionId) else null

  @Volatile
  private var open = true

  private val reader = thread(start = false, name = "saathi-mic") {
    val block = ShortArray(TalkAudioModule.RATE_IN / 10)
    while (open) {
      var got = 0
      while (open && got < block.size) {
        val n = record.read(block, got, block.size - got)
        if (n <= 0) {
          open = false
          break
        }
        got += n
      }
      if (!open) break
      var peak = 0
      synchronized(ring) {
        for (s in block) {
          ring[(written % ring.size).toInt()] = s
          written++
          peak = maxOf(peak, abs(s.toInt()))
        }
      }
      onLevel(if (peak == 0) -160.0 else 20 * log10(peak / 32767.0), tone(block))
    }
  }

  /**
   * How clear a tone between 80 and 400 Hz is in this sound, 0 to 1: a voice repeats itself that often, a bang, a tap
   * or a fan does not. Measured in the two halves, because a voice moves up and down.
   */
  private fun tone(block: ShortArray): Double {
    val half = FloatArray(block.size / 4) // 50 ms at 8 kHz
    var best = 0.0
    for (part in 0..1) {
      val from = part * block.size / 2
      var mean = 0f
      for (i in half.indices) {
        half[i] = (block[from + 2 * i] + block[from + 2 * i + 1]) / 2f
        mean += half[i]
      }
      mean /= half.size
      for (i in half.indices) half[i] -= mean
      for (lag in 20..100) {
        var both = 0.0
        var a = 1.0
        var b = 1.0
        for (i in 0 until half.size - lag) {
          both += half[i] * half[i + lag]
          a += half[i] * half[i]
          b += half[i + lag] * half[i + lag]
        }
        best = maxOf(best, both / sqrt(a * b))
      }
    }
    return best
  }

  fun last(ms: Int): ShortArray = synchronized(ring) {
    val n = minOf(TalkAudioModule.RATE_IN.toLong() * ms.coerceAtLeast(0) / 1000, written, ring.size.toLong()).toInt()
    ShortArray(n) { i -> ring[((written - n + i) % ring.size).toInt()] }
  }

  fun close() {
    open = false
    try {
      record.stop()
    } catch (_: IllegalStateException) {
    }
    reader.join(500)
    effects.forEach { it.release() }
    gain?.release()
    record.release()
  }

  companion object {
    @SuppressLint("MissingPermission")
    fun open(onLevel: (Double, Double) -> Unit): OpenMic? {
      val mono = AudioFormat.CHANNEL_IN_MONO
      val pcm = AudioFormat.ENCODING_PCM_16BIT
      val size = maxOf(AudioRecord.getMinBufferSize(TalkAudioModule.RATE_IN, mono, pcm), TalkAudioModule.RATE_IN)
      // "voice communication" is the microphone setting for calls: with echo cancelling
      val record = try {
        AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, TalkAudioModule.RATE_IN, mono, pcm, size)
      } catch (_: IllegalArgumentException) {
        return null
      }
      if (record.state != AudioRecord.STATE_INITIALIZED) {
        record.release()
        return null
      }
      val mic = OpenMic(record, onLevel)
      mic.effects.forEach { it.enabled = true }
      mic.gain?.enabled = false
      return try {
        record.startRecording()
        if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw IllegalStateException("busy")
        mic.reader.start()
        mic
      } catch (_: IllegalStateException) {
        mic.effects.forEach { it.release() }
        mic.gain?.release()
        record.release()
        null
      }
    }
  }
}

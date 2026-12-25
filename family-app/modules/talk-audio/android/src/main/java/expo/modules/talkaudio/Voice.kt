package expo.modules.talkaudio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.util.Base64
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Saathi's voice from our server (24 kHz WAV of unknown length), played while it arrives. It knows exactly when it is over. */
internal class Voice(private val url: String, private val text: String, private val report: (String, String?) -> Unit) {
  @Volatile
  private var closed = false

  @Volatile
  private var paused = false
  private val lock = Any()
  private var track: AudioTrack? = null

  @Volatile
  private var connection: HttpURLConnection? = null

  fun start() {
    thread(name = "saathi-voice") {
      try {
        play()
        if (!closed) report("end", null)
      } catch (e: Exception) {
        if (!closed) report("error", e.message ?: e.javaClass.simpleName)
      } finally {
        connection?.disconnect()
        synchronized(lock) {
          track?.release()
          track = null
        }
      }
    }
  }

  fun pause() = synchronized(lock) {
    paused = true
    track?.pause()
  }

  fun resume() = synchronized(lock) {
    paused = false
    if (!closed) track?.play()
  }

  fun close() {
    synchronized(lock) {
      closed = true
      track?.pause()
    }
    // closing a connection can touch the network: not on the app's own thread
    connection?.let { c -> thread { c.disconnect() } }
  }

  private fun play() {
    val http = URL(url).openConnection() as HttpURLConnection
    connection = http
    http.connectTimeout = 6_000
    http.readTimeout = 10_000
    http.setRequestProperty("x-saathi-text", Base64.encodeToString(text.toByteArray(Charsets.UTF_8), Base64.NO_WRAP))
    if (http.responseCode != 200) throw IllegalStateException("voice ${http.responseCode}")
    val input = http.inputStream
    if (!input.readFully(ByteArray(44))) throw IllegalStateException("no sound")

    val chunk = ByteArray(RATE / 25 * 2) // 40 ms
    var frames = 0L
    var first = true
    while (!closed) {
      val n = input.readEven(chunk)
      if (n <= 0) break
      if (first) {
        first = false
        synchronized(lock) {
          if (closed) return
          track = newTrack().also { if (!paused) it.play() }
        }
        report("start", null)
      }
      write(chunk, n)
      frames += n / 2
    }
    if (first) throw IllegalStateException("no sound")
    // a little silence behind it pushes the last word out of the phone's buffer
    val silence = ByteArray(chunk.size)
    repeat(TAIL_MS / 40) { write(silence, silence.size) }
    while (!closed && (synchronized(lock) { track?.playbackHeadPosition ?: 0 }) < frames) Thread.sleep(10)
  }

  private fun write(bytes: ByteArray, size: Int) {
    var at = 0
    while (!closed && at < size) {
      val n = synchronized(lock) { track?.write(bytes, at, size - at, AudioTrack.WRITE_NON_BLOCKING) ?: return }
      if (n < 0) throw IllegalStateException("speaker $n")
      if (n == 0) Thread.sleep(10) else at += n
    }
  }

  private fun newTrack(): AudioTrack {
    val format = AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
    val min = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val made = AudioTrack.Builder()
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .setAudioFormat(format)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(maxOf(min, RATE)) // half a second
      .build()
    // begin after 0.2 s of sound: soon, and still enough for a short hiccup in the network
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) made.setStartThresholdInFrames(RATE / 5)
    return made
  }

  private fun InputStream.readFully(into: ByteArray): Boolean {
    var at = 0
    while (at < into.size) {
      val n = read(into, at, into.size - at)
      if (n < 0) return false
      at += n
    }
    return true
  }

  /** Reads what is there, but always whole samples (2 bytes). */
  private fun InputStream.readEven(into: ByteArray): Int {
    val n = read(into, 0, into.size)
    if (n <= 0 || n % 2 == 0) return n
    val last = read()
    if (last < 0) return n - 1
    into[n] = last.toByte()
    return n + 1
  }

  companion object {
    const val RATE = 24_000
    const val TAIL_MS = 520
  }
}

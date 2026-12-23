package org.communitydisplay.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceResponse
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.text.InputType
import android.view.Gravity
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Full-screen WebView that shows a Community Display server's page.
 * The first time it opens it asks which display to show (any organization's server).
 * Back exits (so the TV goes straight back to being a TV). Hold OK, or press Menu, to change the address.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var message: TextView
    private val handler = Handler(Looper.getMainLooper())
    private val retry = Runnable { web.reload() }
    private val probe = Runnable { checkServerBack() }
    private var offline = false   // showing the built-in copy because the server can't be reached
    private lateinit var setup: View
    private lateinit var addr: EditText
    private lateinit var setupStatus: TextView
    private var okDownAt = 0L
    private var failed = false
    private var checking = false

    private val prefs by lazy { getSharedPreferences("display", MODE_PRIVATE) }
    private val url: String get() = prefs.getString("url", null) ?: BuildConfig.DISPLAY_URL
    private val setupOpen get() = setup.visibility == View.VISIBLE

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Keeps Android TV / Fire TV screensavers (Daydream, Ambient) away while the display is open.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#071226"))
            isFocusable = false
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            webChromeClient = WebChromeClient()
            addJavascriptInterface(CacheBridge(), "CDHost")
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    if (!failed) message.visibility = View.GONE
                }

                override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                    if (req.isForMainFrame) serverUnreachable()
                }

                // Cloudflare answers 502/521/522 with its own page when the server is down.
                override fun onReceivedHttpError(view: WebView, req: WebResourceRequest, res: WebResourceResponse) {
                    if (req.isForMainFrame && res.statusCode >= 500) serverUnreachable()
                }

                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    failed = false
                }
            }
        }
        message = TextView(this).apply {
            setTextColor(Color.parseColor("#f4ede0"))
            setBackgroundColor(Color.parseColor("#071226"))
            textSize = 22f
            gravity = android.view.Gravity.CENTER
            visibility = View.GONE
        }
        setup = buildSetup()
        setContentView(FrameLayout(this).apply {
            addView(web, FrameLayout.LayoutParams(-1, -1))
            addView(message, FrameLayout.LayoutParams(-1, -1))
            addView(setup, FrameLayout.LayoutParams(-1, -1))
        })
        hideSystemBars()
        if (url.isBlank()) openSetup() else web.loadUrl(url)
    }

    // ---------- first-run setup: which display server this TV shows ----------

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun host(u: String) = u.removePrefix("https://").removePrefix("http://").trimEnd('/')

    private fun buildSetup(): View {
        val gold = Color.parseColor("#d8b46e")
        val title = TextView(this).apply {
            text = "Connect this TV"
            textSize = 40f
            setTextColor(Color.parseColor("#f0d59c"))
            gravity = Gravity.CENTER
        }
        val hint = TextView(this).apply {
            text = "Type your display's web address, for example tv.yourorg.org.\nYour administrator can tell you what it is."
            textSize = 20f
            setTextColor(Color.parseColor("#9eabc4"))
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(24))
        }
        addr = EditText(this).apply {
            setHint("tv.yourorg.org")
            setSingleLine()
            textSize = 28f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#56627c"))
            setBackgroundColor(Color.parseColor("#0d1f3f"))
            setPadding(dp(16), dp(12), dp(16), dp(12))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            setOnEditorActionListener { _, _, _ -> connect(); true }
        }
        val button = Button(this).apply {
            text = "Connect"
            textSize = 22f
            setTextColor(Color.parseColor("#071226"))
            setBackgroundColor(gold)
            setPadding(dp(40), dp(10), dp(40), dp(10))
            setOnClickListener { connect() }
        }
        setupStatus = TextView(this).apply {
            textSize = 20f
            setTextColor(gold)
            gravity = Gravity.CENTER
            setPadding(0, dp(20), 0, 0)
        }
        val help = TextView(this).apply {
            text = "To change it later, hold OK for two seconds or press Menu."
            textSize = 15f
            setTextColor(Color.parseColor("#6f7c96"))
            gravity = Gravity.CENTER
            setPadding(0, dp(18), 0, 0)
        }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            addView(title)
            addView(hint)
            addView(addr, LinearLayout.LayoutParams(dp(560), -2))
            addView(button, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(20) })
            addView(setupStatus, LinearLayout.LayoutParams(dp(640), -2))
            addView(help)
        }
        return FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#071226"))
            visibility = View.GONE
            addView(column, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
        }
    }

    private fun openSetup() {
        if (setupOpen) return
        handler.removeCallbacks(retry)
        handler.removeCallbacks(probe)
        offline = false
        web.loadUrl("about:blank")
        message.visibility = View.GONE
        addr.setText(if (url.isBlank()) "" else host(url))
        addr.setSelection(addr.text.length)
        setupStatus.text = ""
        setup.visibility = View.VISIBLE
        addr.requestFocus()
    }

    private fun closeSetup() {
        setup.visibility = View.GONE
        hideSystemBars()
        if (url.isNotBlank()) web.loadUrl(url)
    }

    /** "TV.MyShul.org/api/feed.json" → "https://tv.myshul.org/" */
    private fun normalize(text: String): String {
        var s = text.replace(Regex("\\s+"), "")
        if (s.isEmpty()) return ""
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) s = "https://$s"
        s = s.replace(Regex("[?#].*$"), "")
            .replace(Regex("/(api/[^/]*|index\\.html|admin/?)$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(https?://[^/]+)", RegexOption.IGNORE_CASE)) { it.value.lowercase() }
        return if (s.endsWith("/")) s else "$s/"
    }

    /** Returns the organization's name, or null with a reason in [err]. */
    private fun ask(base: String, err: Array<String>): String? = try {
        val c = URL(base + "api/info").openConnection() as HttpURLConnection
        c.connectTimeout = 10_000
        c.readTimeout = 10_000
        try {
            val body = c.inputStream.bufferedReader().use { it.readText() }
            val info = JSONObject(body)
            if (info.optString("app") == "chabad-display") info.optString("org").ifBlank { host(base) }
            else { err[0] = "notdisplay"; null }
        } finally { c.disconnect() }
    } catch (e: java.io.IOException) {
        err[0] = if (e is java.io.FileNotFoundException) "notdisplay" else "unreachable"; null
    } catch (e: Exception) {
        err[0] = "notdisplay"; null
    }

    private fun connect() {
        if (checking) return
        val typed = addr.text.toString()
        val first = normalize(typed)
        if (first.isEmpty()) { setupStatus.text = "Please type the address first."; return }
        val typedScheme = typed.trim().lowercase().let { it.startsWith("http://") || it.startsWith("https://") }
        checking = true
        setupStatus.setTextColor(Color.parseColor("#d8b46e"))
        setupStatus.text = "Checking ${host(first)}…"
        Thread {
            val err = arrayOf("")
            var base = first
            var org = ask(base, err)
            // A server on the local network may not have HTTPS; try plain HTTP if no scheme was typed.
            if (org == null && err[0] == "unreachable" && !typedScheme) {
                base = first.replaceFirst("https:", "http:")
                org = ask(base, err)
            }
            runOnUiThread {
                checking = false
                if (org == null) {
                    setupStatus.setTextColor(Color.parseColor("#ff9b85"))
                    setupStatus.text = if (err[0] == "notdisplay")
                        "${host(base)} is a website, but not a display. Check the address with your administrator."
                    else "Could not reach ${host(first)}. Check the spelling and the TV's internet connection."
                } else {
                    if (base != url) CacheBridge().clear()
                    prefs.edit().putString("url", base).apply()
                    setupStatus.text = "Connected to $org ✓"
                    handler.postDelayed({ closeSetup() }, 1200)
                }
            }
        }.start()
    }

    // ---------- when the server or internet is down ----------

    /** Shows the copy of the display built into the app, running on the saved data and its look-ahead. */
    private fun serverUnreachable() {
        if (setupOpen || offline) return
        handler.removeCallbacks(retry)
        handler.removeCallbacks(probe)
        if (CacheBridge().load("chabad-display-feed").isNotEmpty()) {
            offline = true
            failed = false
            message.visibility = View.GONE
            web.loadUrl("file:///android_asset/display/index.html?server=" + android.net.Uri.encode(url))
            handler.postDelayed(probe, 60_000)
        } else {
            failed = true
            showMessage("Can't reach ${host(url)}.\nTrying again in 30 seconds…\n\nHold OK to change the address.")
            handler.postDelayed(retry, 30_000)
        }
    }

    /** While offline, checks every minute whether the server is back, then switches to it. */
    private fun checkServerBack() {
        val base = url
        Thread {
            val up = try {
                val c = URL(base + "healthz").openConnection() as HttpURLConnection
                c.connectTimeout = 10_000
                c.readTimeout = 10_000
                try { c.responseCode == 200 } finally { c.disconnect() }
            } catch (e: Exception) { false }
            runOnUiThread {
                if (!offline || setupOpen) return@runOnUiThread
                if (up) { offline = false; web.loadUrl(base) } else handler.postDelayed(probe, 60_000)
            }
        }.start()
    }

    /** Saved display data, shared by the server's page and the built-in copy (window.CDHost in app.js). */
    inner class CacheBridge {
        private fun file(key: String) = java.io.File(filesDir, "$key.json")
        private fun ok(key: String) = key in setOf("chabad-display-feed", "chabad-display-ahead", "chabad-display-portrait")

        @JavascriptInterface
        fun save(key: String, value: String) {
            if (!ok(key) || value.length > 3_000_000) return
            val tmp = java.io.File(filesDir, "$key.tmp")
            tmp.writeText(value)
            tmp.renameTo(file(key))
        }

        @JavascriptInterface
        fun load(key: String): String = if (ok(key)) runCatching { file(key).readText() }.getOrDefault("") else ""

        fun clear() = listOf("chabad-display-feed", "chabad-display-ahead", "chabad-display-portrait").forEach { file(it).delete() }
    }

    private fun showMessage(text: String) {
        message.text = text
        message.visibility = View.VISIBLE
    }

    @Suppress("DEPRECATION")
    private fun hideSystemBars() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        web.resumeTimers()
    }

    override fun onPause() {
        web.onPause()
        web.pauseTimers()
        super.onPause()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        web.destroy()
        super.onDestroy()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (setupOpen) {
            if (keyCode == KeyEvent.KEYCODE_BACK) {
                if (url.isNotBlank()) closeSetup() else finish()
                return true
            }
            // Swallow the repeats of the OK press that opened setup.
            if ((keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) && event.repeatCount > 0) return true
            return super.onKeyDown(keyCode, event)
        }
        when (keyCode) {
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS, KeyEvent.KEYCODE_PROG_RED -> { openSetup(); return true }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                if (event.repeatCount == 0) okDownAt = event.eventTime
                else if (event.eventTime - okDownAt > 1500) { okDownAt = Long.MAX_VALUE; openSetup() }
                return true
            }
            KeyEvent.KEYCODE_BACK -> { finish(); return true }
        }
        return super.onKeyDown(keyCode, event)
    }
}

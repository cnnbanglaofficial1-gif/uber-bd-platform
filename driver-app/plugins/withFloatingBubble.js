const { withAndroidManifest, withMainApplication, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

function addPermission(manifest, permName) {
  if (!manifest['uses-permission']) manifest['uses-permission'] = [];
  const exists = manifest['uses-permission'].some((p) => p.$ && p.$['android:name'] === permName);
  if (!exists) manifest['uses-permission'].push({ $: { 'android:name': permName } });
}

const withFloatingBubble = (config) => {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    addPermission(manifest, 'android.permission.SYSTEM_ALERT_WINDOW');
    addPermission(manifest, 'android.permission.FOREGROUND_SERVICE');
    addPermission(manifest, 'android.permission.FOREGROUND_SERVICE_LOCATION');
    addPermission(manifest, 'android.permission.WAKE_LOCK');

    const app = manifest.application && manifest.application[0];
    if (app) {
      if (!app.service) app.service = [];
      app.service = app.service.filter((s) => !(s.$ && s.$['android:name'] === '.FloatingBubbleService'));
      app.service.push({
        $: {
          'android:name': '.FloatingBubbleService',
          'android:enabled': 'true',
          'android:exported': 'false',
          'android:foregroundServiceType': 'location'
        }
      });
    }
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    const pkg = (cfg.android && cfg.android.package) || 'com.zoddir.driver';
    let src = cfg.modResults.contents;
    if (!src.includes('FloatingBubblePackage')) {
      src = src.replace(
        new RegExp(`(package\\s+${pkg.replace(/\./g, '\\.')})`),
        `$1\nimport ${pkg}.FloatingBubblePackage`
      );
      if (src.includes('PackageList(this).packages.apply {')) {
        src = src.replace(
          'PackageList(this).packages.apply {',
          'PackageList(this).packages.apply {\n              add(FloatingBubblePackage())'
        );
      } else if (src.includes('return packages')) {
        src = src.replace('return packages', 'packages.add(FloatingBubblePackage())\n      return packages');
      }
      cfg.modResults.contents = src;
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkg = (cfg.android && cfg.android.package) || 'com.zoddir.driver';
      const targetDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'java', ...pkg.split('.'));
      fs.mkdirSync(targetDir, { recursive: true });

      const pkgKt = `package ${pkg}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class FloatingBubblePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(FloatingBubbleModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

      const modKt = `package ${pkg}

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.WindowManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class FloatingBubbleModule(private val reactCtx: ReactApplicationContext) : ReactContextBaseJavaModule(reactCtx) {

  init {
    activeReactContext = reactCtx
  }

  override fun getName(): String = "FloatingBubbleModule"

  @ReactMethod
  fun setKeepScreenOn(enable: Boolean) {
    try {
      val act = reactCtx.currentActivity ?: return
      act.runOnUiThread {
        try {
          if (enable) act.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          else act.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Exception) {}
      }
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun canDrawOverlays(promise: Promise) {
    try {
      promise.resolve(Settings.canDrawOverlays(reactCtx))
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun requestOverlayPermission() {
    try {
      if (!Settings.canDrawOverlays(reactCtx)) {
        val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + reactCtx.packageName))
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactCtx.startActivity(intent)
      }
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun showBubble() {
    try {
      if (!Settings.canDrawOverlays(reactCtx)) return
      FloatingBubbleService.isAppInForeground = false
      val intent = Intent(reactCtx, FloatingBubbleService::class.java)
      intent.action = FloatingBubbleService.ACTION_SHOW_BUBBLE
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactCtx.startForegroundService(intent)
      } else {
        reactCtx.startService(intent)
      }
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun hideBubble() {
    try {
      FloatingBubbleService.hideImmediate()
      val intent = Intent(reactCtx, FloatingBubbleService::class.java)
      reactCtx.stopService(intent)
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun showRideOffer(
    rideId: String,
    fareText: String,
    serviceLabel: String,
    metaLine: String,
    surgeText: String,
    pickupText: String,
    dropText: String,
    seconds: Int
  ) {
    try {
      if (!Settings.canDrawOverlays(reactCtx)) return
      FloatingBubbleService.isAppInForeground = false
      val intent = Intent(reactCtx, FloatingBubbleService::class.java)
      intent.action = FloatingBubbleService.ACTION_SHOW_OFFER
      intent.putExtra("rideId", rideId)
      intent.putExtra("fareText", fareText)
      intent.putExtra("serviceLabel", serviceLabel)
      intent.putExtra("metaLine", metaLine)
      intent.putExtra("surgeText", surgeText)
      intent.putExtra("pickupText", pickupText)
      intent.putExtra("dropText", dropText)
      intent.putExtra("seconds", seconds)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactCtx.startForegroundService(intent)
      } else {
        reactCtx.startService(intent)
      }
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun hideRideOffer() {
    try {
      FloatingBubbleService.hideOfferImmediate()
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun consumePendingAction(promise: Promise) {
    val act = FloatingBubbleService.pendingAction
    val rid = FloatingBubbleService.pendingRideId
    FloatingBubbleService.pendingAction = null
    FloatingBubbleService.pendingRideId = null
    if (act != null && rid != null) {
      val map = Arguments.createMap()
      map.putString("action", act)
      map.putString("rideId", rid)
      promise.resolve(map)
    } else {
      promise.resolve(null)
    }
  }

  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}

  companion object {
    @Volatile
    var activeReactContext: ReactApplicationContext? = null

    fun emitAction(action: String, rideId: String) {
      try {
        val ctx = activeReactContext ?: return
        if (ctx.hasActiveReactInstance()) {
          val map = Arguments.createMap()
          map.putString("action", action)
          map.putString("rideId", rideId)
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onOverlayRideAction", map)
        }
      } catch (_: Exception) {}
    }
  }
}
`;

      const svcKt = `package ${pkg}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

class FloatingBubbleService : Service() {

  companion object {
    const val ACTION_SHOW_BUBBLE = "ZODDIR_SHOW_BUBBLE"
    const val ACTION_HIDE_ALL = "ZODDIR_HIDE_ALL"
    const val ACTION_SHOW_OFFER = "ZODDIR_SHOW_OFFER"
    const val ACTION_HIDE_OFFER = "ZODDIR_HIDE_OFFER"
    private const val CHANNEL_ID = "zoddir_bubble_channel"
    private const val NOTIF_ID = 9091

    @Volatile var isAppInForeground: Boolean = true
    @Volatile var instance: FloatingBubbleService? = null
    @Volatile var pendingAction: String? = null
    @Volatile var pendingRideId: String? = null

    fun hideImmediate() {
      isAppInForeground = true
      Handler(Looper.getMainLooper()).post {
        instance?.let { svc ->
          svc.removeOffer()
          svc.removeBubble()
          svc.stopSelf()
        }
      }
    }

    fun hideOfferImmediate() {
      Handler(Looper.getMainLooper()).post {
        instance?.removeOffer()
      }
    }
  }

  private lateinit var windowManager: WindowManager
  private var bubbleView: View? = null
  private var offerView: View? = null
  private var bubbleParams: WindowManager.LayoutParams? = null
  private val handler = Handler(Looper.getMainLooper())
  private var countdownRunnable: Runnable? = null

  private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    startForegroundSafe()
  }

  private fun startForegroundSafe() {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val ch = NotificationChannel(CHANNEL_ID, "Zoddir Online Bubble", NotificationManager.IMPORTANCE_LOW)
      nm.createNotificationChannel(ch)
    }
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pi = PendingIntent.getActivity(this, 0, launchIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
    val notif = builder
      .setContentTitle("Zoddir Driver Online")
      .setContentText("Tap floating bubble to return to Zoddir")
      .setSmallIcon(applicationInfo.icon)
      .setContentIntent(pi)
      .setOngoing(true)
      .build()

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      } else {
        startForeground(NOTIF_ID, notif)
      }
    } catch (_: Exception) {
      startForeground(NOTIF_ID, notif)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!Settings.canDrawOverlays(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    when (intent?.action) {
      ACTION_HIDE_ALL -> {
        removeOffer()
        removeBubble()
        stopSelf()
      }
      ACTION_HIDE_OFFER -> removeOffer()
      ACTION_SHOW_OFFER -> {
        isAppInForeground = false
        showBubbleView()
        showOfferOverlay(
          intent.getStringExtra("rideId") ?: "",
          intent.getStringExtra("fareText") ?: "0",
          intent.getStringExtra("serviceLabel") ?: "Z Ride",
          intent.getStringExtra("metaLine") ?: "Verified Rider",
          intent.getStringExtra("surgeText") ?: "",
          intent.getStringExtra("pickupText") ?: "",
          intent.getStringExtra("dropText") ?: "",
          intent.getIntExtra("seconds", 10)
        )
      }
      else -> {
        if (isAppInForeground) {
          removeOffer()
          removeBubble()
          stopSelf()
          return START_NOT_STICKY
        }
        showBubbleView()
      }
    }
    return START_STICKY
  }

  private fun overlayType(): Int {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
  }

  private fun bringAppToFront() {
    try {
      isAppInForeground = true
      removeOffer()
      removeBubble()
      val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
      }
      if (launch != null) startActivity(launch)
      stopSelf()
    } catch (_: Exception) {}
  }

  private fun showBubbleView() {
    if (bubbleView != null) return
    val sizePx = dp(64)
    val wrap = FrameLayout(this)
    val bg = GradientDrawable().apply {
      shape = GradientDrawable.OVAL
      setColor(Color.parseColor("#0F172A"))
      setStroke(dp(3), Color.parseColor("#00D2B8"))
    }
    wrap.background = bg
    wrap.elevation = dp(10).toFloat()

    val iconView = ImageView(this).apply {
      setImageDrawable(packageManager.getApplicationIcon(packageName))
      scaleType = ImageView.ScaleType.CENTER_CROP
      outlineProvider = object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) {
          outline.setOval(0, 0, view.width, view.height)
        }
      }
      clipToOutline = true
    }
    wrap.addView(iconView, FrameLayout.LayoutParams(dp(52), dp(52), Gravity.CENTER))

    val params = WindowManager.LayoutParams(
      sizePx, sizePx, overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = resources.displayMetrics.widthPixels - sizePx - dp(12)
      y = dp(180)
    }

    var initX = 0; var initY = 0; var touchX = 0f; var touchY = 0f; var moved = false
    wrap.setOnTouchListener { _, ev ->
      when (ev.action) {
        MotionEvent.ACTION_DOWN -> { initX = params.x; initY = params.y; touchX = ev.rawX; touchY = ev.rawY; moved = false; true }
        MotionEvent.ACTION_MOVE -> {
          val dx = (ev.rawX - touchX).toInt(); val dy = (ev.rawY - touchY).toInt()
          if (kotlin.math.abs(dx) > 12 || kotlin.math.abs(dy) > 12) moved = true
          params.x = initX + dx; params.y = initY + dy
          try { windowManager.updateViewLayout(wrap, params) } catch (_: Exception) {}
          true
        }
        MotionEvent.ACTION_UP -> { if (!moved) bringAppToFront(); true }
        else -> false
      }
    }

    bubbleParams = params
    bubbleView = wrap
    try { windowManager.addView(wrap, params) } catch (_: Exception) { bubbleView = null }
  }

  private fun showOfferOverlay(
    rideId: String, fareText: String, serviceLabel: String,
    metaLine: String, surgeText: String, pickupText: String, dropText: String, seconds: Int
  ) {
    removeOffer()
    val cardW = (resources.displayMetrics.widthPixels * 0.90).toInt()
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(18), dp(16), dp(18), dp(16))
      background = GradientDrawable().apply {
        cornerRadius = dp(22).toFloat()
        setColor(Color.parseColor("#0F172A"))
        setStroke(dp(2), Color.parseColor("#00D2B8"))
      }
      elevation = dp(16).toFloat()
    }

    val topRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
    val leftBadges = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f) }
    val svcBadge = TextView(this).apply {
      text = serviceLabel; setTextColor(Color.parseColor("#0F172A")); textSize = 12f; setTypeface(null, Typeface.BOLD)
      setPadding(dp(10), dp(4), dp(10), dp(4))
      background = GradientDrawable().apply { cornerRadius = dp(8).toFloat(); setColor(Color.parseColor("#A3E635")) }
    }
    val excBadge = TextView(this).apply {
      text = "Exclusive"; setTextColor(Color.parseColor("#00D2B8")); textSize = 12f; setTypeface(null, Typeface.BOLD)
      setPadding(dp(10), dp(4), dp(10), dp(4))
      background = GradientDrawable().apply { cornerRadius = dp(8).toFloat(); setColor(Color.parseColor("#1E293B")) }
      layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(8) }
    }
    leftBadges.addView(svcBadge); leftBadges.addView(excBadge)

    val closeBtn = TextView(this).apply {
      text = "✕"; setTextColor(Color.parseColor("#CBD5E1")); textSize = 16f; setTypeface(null, Typeface.BOLD)
      gravity = Gravity.CENTER; width = dp(34); height = dp(34)
      background = GradientDrawable().apply { cornerRadius = dp(10).toFloat(); setColor(Color.parseColor("#1E293B")) }
      setOnClickListener {
        pendingAction = "DECLINE"; pendingRideId = rideId
        FloatingBubbleModule.emitAction("DECLINE", rideId)
        removeOffer()
      }
    }
    topRow.addView(leftBadges); topRow.addView(closeBtn)
    card.addView(topRow)

    card.addView(TextView(this).apply {
      text = "৳ " + fareText + " BDT"; setTextColor(Color.WHITE); textSize = 30f; setTypeface(null, Typeface.BOLD); setPadding(0, dp(8), 0, dp(2))
    })
    card.addView(TextView(this).apply {
      text = metaLine; setTextColor(Color.parseColor("#94A3B8")); textSize = 12f; setTypeface(null, Typeface.BOLD)
    })
    if (surgeText.isNotEmpty()) {
      card.addView(TextView(this).apply {
        text = "⚡ " + surgeText; setTextColor(Color.parseColor("#A3E635")); textSize = 12f; setTypeface(null, Typeface.BOLD); setPadding(0, dp(4), 0, 0)
      })
    }

    val routeBox = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL; setPadding(dp(12), dp(10), dp(12), dp(10))
      background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(Color.parseColor("#1E293B")) }
      layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10); bottomMargin = dp(12) }
    }
    routeBox.addView(TextView(this).apply { text = "● Pickup: " + pickupText; setTextColor(Color.parseColor("#00D2B8")); textSize = 13f; setTypeface(null, Typeface.BOLD); maxLines = 2 })
    routeBox.addView(TextView(this).apply { text = "■ Dropoff: " + dropText; setTextColor(Color.parseColor("#E2E8F0")); textSize = 13f; setPadding(0, dp(6), 0, 0); maxLines = 2 })
    card.addView(routeBox)

    var secLeft = seconds
    val acceptBtn = TextView(this).apply {
      text = "ACCEPT (" + secLeft + "s)"; setTextColor(Color.parseColor("#0F172A")); textSize = 16f; setTypeface(null, Typeface.BOLD)
      gravity = Gravity.CENTER; setPadding(0, dp(14), 0, dp(14))
      background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Color.parseColor("#A3E635"), Color.parseColor("#00D2B8"))).apply { cornerRadius = dp(14).toFloat() }
      setOnClickListener {
        pendingAction = "ACCEPT"; pendingRideId = rideId
        FloatingBubbleModule.emitAction("ACCEPT", rideId)
        bringAppToFront()
      }
    }
    card.addView(acceptBtn)

    val params = WindowManager.LayoutParams(
      cardW, WindowManager.LayoutParams.WRAP_CONTENT, overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
      PixelFormat.TRANSLUCENT
    ).apply { gravity = Gravity.CENTER }

    offerView = card
    try { windowManager.addView(card, params) } catch (_: Exception) { offerView = null }

    countdownRunnable = object : Runnable {
      override fun run() {
        secLeft -= 1
        if (secLeft <= 0) removeOffer()
        else { acceptBtn.text = "ACCEPT (" + secLeft + "s)"; handler.postDelayed(this, 1000) }
      }
    }
    handler.postDelayed(countdownRunnable!!, 1000)
  }

  fun removeOffer() {
    countdownRunnable?.let { handler.removeCallbacks(it) }
    countdownRunnable = null
    offerView?.let { try { windowManager.removeView(it) } catch (_: Exception) {} }
    offerView = null
  }

  fun removeBubble() {
    bubbleView?.let { try { windowManager.removeView(it) } catch (_: Exception) {} }
    bubbleView = null
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    removeOffer()
    removeBubble()
    super.onDestroy()
  }
}
`;

      fs.writeFileSync(path.join(targetDir, 'FloatingBubblePackage.kt'), pkgKt);
      fs.writeFileSync(path.join(targetDir, 'FloatingBubbleModule.kt'), modKt);
      fs.writeFileSync(path.join(targetDir, 'FloatingBubbleService.kt'), svcKt);
      return cfg;
    }
  ]);

  return config;
};

module.exports = withFloatingBubble;
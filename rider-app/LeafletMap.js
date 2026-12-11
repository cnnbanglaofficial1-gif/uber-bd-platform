import React, { useRef, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

function getLeafletHtml(pickup, dark = false) {
  const initLat = pickup?.lat || 23.8103;
  const initLng = pickup?.lng || 90.4125;
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    body, html, #map { margin:0; padding:0; width:100%; height:100%; background:#f8fafc; }
    .center-crosshair {
      position: absolute; top: 50%; left: 50%;
      transform: translate(-50%, -100%);
      z-index: 1000; pointer-events: none;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div id="crosshair" class="center-crosshair" style="display:none;">
    <svg width="40" height="40" viewBox="0 0 24 24" fill="#e11d48">
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
    </svg>
  </div>
  <script>
    const map = L.map('map', { zoomControl: false }).setView([${initLat}, ${initLng}], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);

    let pickupMarker = null, dropMarker = null, driverMarker = null;
    let stopsLayer = L.layerGroup().addTo(map);
    let nearbyLayer = L.layerGroup().addTo(map);
    let routeLayer = null;

    function getVehicleIconHtml(vType) {
      const vt = String(vType || '').toUpperCase();
      if (vt.startsWith('AMB_') || vt.includes('AMBULANCE')) {
        return '<div style="background:#e11d48;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(225,29,72,0.5);border:2px solid #fff;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><path d="M18 18.5a1.5 1.5 0 0 1-1.5-1.5 1.5 1.5 0 0 1 1.5-1.5 1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 1-1.5 1.5m1.5-9 1.96 2.5H18V9.5M6 18.5A1.5 1.5 0 0 1 4.5 17 1.5 1.5 0 0 1 6 15.5 1.5 1.5 0 0 1 7.5 17 1.5 1.5 0 0 1 6 18.5M20 7h-4V4H2v13h2a3 3 0 0 0 6 0h4a3 3 0 0 0 6 0h2v-6l-2-4zM8 6h2v2H8v2H6V8H4V6h2V4h2v2z"/></svg></div>';
      }
      if (vt.startsWith('TRK_') || vt.includes('TRUCK')) {
        return '<div style="background:#f59e0b;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(245,158,11,0.5);border:2px solid #0F172A;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#0F172A"><path d="M18 18.5a1.5 1.5 0 0 1-1.5-1.5 1.5 1.5 0 0 1 1.5-1.5 1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 1-1.5 1.5m1.5-9 1.96 2.5H18V9.5M6 18.5A1.5 1.5 0 0 1 4.5 17 1.5 1.5 0 0 1 6 15.5 1.5 1.5 0 0 1 7.5 17 1.5 1.5 0 0 1 6 18.5M20 8h-3V4H1v13h2a3 3 0 0 0 6 0h6a3 3 0 0 0 6 0h2v-5l-3-4z"/></svg></div>';
      }
      if (vt === 'BIKE' || vt === 'BIKE_IC') {
        return '<div style="background:#00D2B8;width:32px;height:32px;border-radius:16px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,210,184,0.5);border:2px solid #0F172A;"><svg width="18" height="18" viewBox="0 0 24 24" fill="#0F172A"><path d="M5 20.5A3.5 3.5 0 0 1 1.5 17 3.5 3.5 0 0 1 5 13.5a3.5 3.5 0 0 1 3.5 3.5A3.5 3.5 0 0 1 5 20.5M5 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4m14 5.5a3.5 3.5 0 0 1-3.5-3.5 3.5 3.5 0 0 1 3.5-3.5 3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m0-5.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-7.2-2.3L9.5 7.9 11 6.5l2.4 2.4-2.8 2.8 1.2 1.3h4V11h2v4h-6.7l-1.9-2m-2-4.2-1.7 1.7L6.8 9.5l2-2.1 1.2 1.4-1.2 1.4M15 4h3v2h-3z"/></svg></div>';
      }
      if (vt === 'CNG' || vt === 'CNG_IC') {
        return '<div style="background:#10b981;width:32px;height:32px;border-radius:16px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(16,185,129,0.5);border:2px solid #fff;"><svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M19 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0M7 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10-7h2.5l1.5 3v2h-1.2a3.5 3.5 0 0 0-6.6 0H8.8a3.5 3.5 0 0 0-6.6 0H1v-5l2-4h11v4M5 6l-1 2h10V6H5m11 2v2h3.5l-1-2H16z"/></svg></div>';
      }
      return '<div style="background:#0F172A;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(15,23,42,0.6);border:2px solid #00D2B8;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#00D2B8"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17zM7.5 15a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg></div>';
    }

    map.on('moveend', () => {
      const c = map.getCenter();
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type:'CENTER_CHANGE', lat: c.lat, lng: c.lng }));
    });

    window.updateMapData = function(data) {
      if (!data) return;
      document.getElementById('crosshair').style.display = data.confirmMode ? 'block' : 'none';

      if (data.pickup && !data.confirmMode) {
        if (!pickupMarker) {
          pickupMarker = L.circleMarker([data.pickup.lat, data.pickup.lng], { radius: 8, color: '#00D2B8', fillColor: '#0F172A', fillOpacity: 1, weight: 3 }).addTo(map);
        } else { pickupMarker.setLatLng([data.pickup.lat, data.pickup.lng]); }
      } else if (pickupMarker) { map.removeLayer(pickupMarker); pickupMarker = null; }

      if (data.drop) {
        if (!dropMarker) {
          dropMarker = L.circleMarker([data.drop.lat, data.drop.lng], { radius: 8, color: '#A3E635', fillColor: '#0F172A', fillOpacity: 1, weight: 3 }).addTo(map);
        } else { dropMarker.setLatLng([data.drop.lat, data.drop.lng]); }
      } else if (dropMarker) { map.removeLayer(dropMarker); dropMarker = null; }

      stopsLayer.clearLayers();
      (data.stops || []).forEach((st, i) => {
        if (st.lat && st.lng) {
          const m = L.circleMarker([st.lat, st.lng], { radius: 6, color: '#00D2B8', fillColor: '#A3E635', fillOpacity: 1, weight: 2 }).addTo(stopsLayer);
          m.bindTooltip(String(i + 1), { permanent: true, direction: 'top' });
        }
      });

      nearbyLayer.clearLayers();
      (data.nearbyDrivers || []).forEach(dr => {
        if (dr.lat && dr.lng) {
          const icon = L.divIcon({ html: getVehicleIconHtml(dr.vehicle_type), className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
          L.marker([dr.lat, dr.lng], { icon }).addTo(nearbyLayer);
        }
      });

      if (data.driverLoc && data.driverLoc.lat) {
        const dIcon = L.divIcon({ html: getVehicleIconHtml(data.vehicle_type || 'CAR'), className: '', iconSize: [36, 36], iconAnchor: [18, 18] });
        if (!driverMarker) driverMarker = L.marker([data.driverLoc.lat, data.driverLoc.lng], { icon: dIcon }).addTo(map);
        else driverMarker.setLatLng([data.driverLoc.lat, data.driverLoc.lng]);
      } else if (driverMarker) { map.removeLayer(driverMarker); driverMarker = null; }

      if (data.routeCoords && data.routeCoords.length >= 2) {
        if (!routeLayer) {
          routeLayer = L.polyline(data.routeCoords, { color: '#0F172A', weight: 5, opacity: 0.85 }).addTo(map);
        } else { routeLayer.setLatLngs(data.routeCoords); }
        if (data.fitRoute) map.fitBounds(routeLayer.getBounds(), { padding: [60, 60] });
      } else if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }

      if (data.recenter && data.pickup) {
        map.setView([data.pickup.lat, data.pickup.lng], 15);
      }
    };
  </script>
</body>
</html>`;
}

export default function LeafletMap({
  pickup, drop, stops = [], driverLoc, nearbyDrivers = [], routeCoords = [],
  routeFitKey, recenterCount = 0, confirmMode = false, etaText = '', vehicle_type = 'CAR',
  onCenterChange
}) {
  const webRef = useRef(null);
  const lastFitKeyRef = useRef('');

  useEffect(() => {
    if (!webRef.current) return;
    const shouldFit = !!(routeFitKey && routeFitKey !== lastFitKeyRef.current);
    if (shouldFit) lastFitKeyRef.current = routeFitKey;

    const payload = JSON.stringify({
      pickup, drop, stops, driverLoc, nearbyDrivers, routeCoords,
      fitRoute: shouldFit, confirmMode, vehicle_type,
      recenter: recenterCount > 0
    });
    webRef.current.injectJavaScript(`window.updateMapData && window.updateMapData(${payload}); true;`);
  }, [pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, stops?.length, driverLoc?.lat, driverLoc?.lng, nearbyDrivers?.length, routeCoords?.length, routeFitKey, recenterCount, confirmMode, vehicle_type]);

  const handleMessage = (e) => {
    try {
      const data = JSON.parse(e.nativeEvent.data);
      if (data.type === 'CENTER_CHANGE' && onCenterChange) {
        onCenterChange({ lat: Number(data.lat), lng: Number(data.lng) });
      }
    } catch {}
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: getLeafletHtml(pickup) }}
        onMessage={handleMessage}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        style={styles.map}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  map: { flex: 1 }
});
import React, { useRef, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

function getMapLibreHtml(pickup) {
  const initLat = pickup?.lat || 23.8103;
  const initLng = pickup?.lng || 90.4125;
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.css" rel="stylesheet" />
  <script src="https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.js"></script>
  <style>
    body, html, #map { margin:0; padding:0; width:100%; height:100%; background:#0F172A; }
    .center-pin { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -100%); z-index: 1000; pointer-events: none; }
    .pulse-dot { width: 18px; height: 18px; background: #00D2B8; border: 3px solid #0F172A; border-radius: 50%; box-shadow: 0 0 12px #00D2B8; }
    .drop-pin { width: 18px; height: 18px; background: #A3E635; border: 3px solid #0F172A; border-radius: 50%; box-shadow: 0 0 12px #A3E635; }
    .stop-badge { background: #0F172A; border: 2px solid #00D2B8; color: #A3E635; font-size: 11px; font-weight: 900; width: 22px; height: 22px; border-radius: 11px; display: flex; align-items: center; justify-content: center; }
  </style>
</head>
<body>
  <style>.maplibregl-ctrl-attrib,.maplibregl-ctrl-logo{display:none!important;}</style>
  <div id="map"></div>
  <div id="pin" class="center-pin" style="display:none;">
    <svg width="44" height="44" viewBox="0 0 24 24" fill="#00D2B8"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
  </div>
  <script>
    const map = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [${initLng}, ${initLat}],
      zoom: 15,
      pitch: 35,
      attributionControl: false
    });

    let pickupMarker = null, dropMarker = null, driverMarker = null;
    let stopsMarkers = [], nearbyMarkers = [];

    function getVehIconHtml(vType) {
      const vt = String(vType || '').toUpperCase();
      if (vt.startsWith('AMB_') || vt.includes('AMBULANCE')) {
        return '<div style="background:#e11d48;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(225,29,72,0.6);border:2px solid #fff;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><path d="M18 18.5a1.5 1.5 0 0 1-1.5-1.5 1.5 1.5 0 0 1 1.5-1.5 1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 1-1.5 1.5m1.5-9 1.96 2.5H18V9.5M6 18.5A1.5 1.5 0 0 1 4.5 17 1.5 1.5 0 0 1 6 15.5 1.5 1.5 0 0 1 7.5 17 1.5 1.5 0 0 1 6 18.5M20 7h-4V4H2v13h2a3 3 0 0 0 6 0h4a3 3 0 0 0 6 0h2v-6l-2-4zM8 6h2v2H8v2H6V8H4V6h2V4h2v2z"/></svg></div>';
      }
      if (vt.startsWith('TRK_') || vt.includes('TRUCK')) {
        return '<div style="background:#f59e0b;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(245,158,11,0.6);border:2px solid #0F172A;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#0F172A"><path d="M18 18.5a1.5 1.5 0 0 1-1.5-1.5 1.5 1.5 0 0 1 1.5-1.5 1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 1-1.5 1.5m1.5-9 1.96 2.5H18V9.5M6 18.5A1.5 1.5 0 0 1 4.5 17 1.5 1.5 0 0 1 6 15.5 1.5 1.5 0 0 1 7.5 17 1.5 1.5 0 0 1 6 18.5M20 8h-3V4H1v13h2a3 3 0 0 0 6 0h6a3 3 0 0 0 6 0h2v-5l-3-4z"/></svg></div>';
      }
      if (vt === 'BIKE' || vt === 'BIKE_IC') {
        return '<div style="background:#00D2B8;width:32px;height:32px;border-radius:16px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,210,184,0.6);border:2px solid #0F172A;"><svg width="18" height="18" viewBox="0 0 24 24" fill="#0F172A"><path d="M5 20.5A3.5 3.5 0 0 1 1.5 17 3.5 3.5 0 0 1 5 13.5a3.5 3.5 0 0 1 3.5 3.5A3.5 3.5 0 0 1 5 20.5M5 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4m14 5.5a3.5 3.5 0 0 1-3.5-3.5 3.5 3.5 0 0 1 3.5-3.5 3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m0-5.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-7.2-2.3L9.5 7.9 11 6.5l2.4 2.4-2.8 2.8 1.2 1.3h4V11h2v4h-6.7l-1.9-2m-2-4.2-1.7 1.7L6.8 9.5l2-2.1 1.2 1.4-1.2 1.4M15 4h3v2h-3z"/></svg></div>';
      }
      if (vt === 'CNG' || vt === 'CNG_IC') {
        return '<div style="background:#10b981;width:32px;height:32px;border-radius:16px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(16,185,129,0.6);border:2px solid #fff;"><svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M19 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0M7 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10-7h2.5l1.5 3v2h-1.2a3.5 3.5 0 0 0-6.6 0H8.8a3.5 3.5 0 0 0-6.6 0H1v-5l2-4h11v4M5 6l-1 2h10V6H5m11 2v2h3.5l-1-2H16z"/></svg></div>';
      }
      return '<div style="background:#0F172A;width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,210,184,0.5);border:2px solid #00D2B8;"><svg width="20" height="20" viewBox="0 0 24 24" fill="#00D2B8"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17zM7.5 15a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg></div>';
    }

    map.on('moveend', () => {
      const c = map.getCenter();
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type:'CENTER_CHANGE', lat: c.lat, lng: c.lng }));
    });

    map.on('load', () => {
      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({
        id: 'route-line', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 5, 'line-opacity': 0.88 }
      });
      window.mapLoaded = true;
      if (window.pendingData) window.updateMapData(window.pendingData);
    });

    window.updateMapData = function(data) {
      if (!window.mapLoaded) { window.pendingData = data; return; }
      if (!data) return;

      document.getElementById('pin').style.display = data.confirmMode ? 'block' : 'none';

      if (data.pickup && !data.confirmMode) {
        if (!pickupMarker) {
          const el = document.createElement('div'); el.className = 'pulse-dot';
          pickupMarker = new maplibregl.Marker({ element: el }).setLngLat([data.pickup.lng, data.pickup.lat]).addTo(map);
        } else { pickupMarker.setLngLat([data.pickup.lng, data.pickup.lat]); }
      } else if (pickupMarker) { pickupMarker.remove(); pickupMarker = null; }

      if (data.drop) {
        if (!dropMarker) {
          const el = document.createElement('div'); el.className = 'drop-pin';
          dropMarker = new maplibregl.Marker({ element: el }).setLngLat([data.drop.lng, data.drop.lat]).addTo(map);
        } else { dropMarker.setLngLat([data.drop.lng, data.drop.lat]); }
      } else if (dropMarker) { dropMarker.remove(); dropMarker = null; }

      stopsMarkers.forEach(m => m.remove()); stopsMarkers = [];
      (data.stops || []).forEach((st, i) => {
        if (st.lat && st.lng) {
          const el = document.createElement('div'); el.className = 'stop-badge'; el.innerText = String(i + 1);
          stopsMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([st.lng, st.lat]).addTo(map));
        }
      });

      nearbyMarkers.forEach(m => m.remove()); nearbyMarkers = [];
      (data.nearbyDrivers || []).forEach(dr => {
        if (dr.lat && dr.lng) {
          const el = document.createElement('div'); el.innerHTML = getVehIconHtml(dr.vehicle_type);
          nearbyMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([dr.lng, dr.lat]).addTo(map));
        }
      });

      if (data.driverLoc && Number(data.driverLoc.lat) && Number(data.driverLoc.lng)) {
          const dLat = Number(data.driverLoc.lat), dLng = Number(data.driverLoc.lng);
          if (!driverMarker) {
            const el = document.createElement('div');
            el.innerHTML = getVehIconHtml(data.vehicle_type || 'CAR');
            driverMarker = new maplibregl.Marker({ element: el }).setLngLat([dLng, dLat]).addTo(map);
          } else {
            driverMarker.setLngLat([dLng, dLat]);
          }
        } else if (driverMarker) {
          driverMarker.remove();
          driverMarker = null;
        }

      if (data.routeCoords && data.routeCoords.length >= 2) {
        const lineCoords = data.routeCoords.map(c => [c[1], c[0]]);
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords } });
        if (data.fitRoute) {
          const bounds = lineCoords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(lineCoords[0], lineCoords[0]));
          map.fitBounds(bounds, { padding: 60, maxZoom: 16 });
        }
      } else {
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
      }

      if (data.recenter && data.pickup) {
        map.flyTo({ center: [data.pickup.lng, data.pickup.lat], zoom: 15 });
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
      fitRoute: shouldFit, confirmMode, vehicle_type, recenter: recenterCount > 0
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
        source={{ html: getMapLibreHtml(pickup) }}
        onMessage={handleMessage}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        style={styles.map}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  map: { flex: 1 }
});
import React, { useRef, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

const MAP_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet" />
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #0F172A; overflow: hidden; }
    .maplibregl-ctrl-attrib, .maplibregl-ctrl-logo { display: none !important; }
    
    /* Uber-style Sleek Center Pin */
    #centerPinWrap {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%, -100%);
      pointer-events: none; z-index: 99; display: none; flex-direction: column; align-items: center;
    }
    .uber-pin-pill {
      background: #0F172A; color: #fff; padding: 5px 12px; border-radius: 20px;
      font-family: system-ui, -apple-system, sans-serif; font-size: 11px; font-weight: 900;
      letter-spacing: 0.5px; border: 1.5px solid #00D2B8; box-shadow: 0 4px 14px rgba(0,0,0,0.4);
      white-space: nowrap; margin-bottom: 3px;
    }
    .uber-pin-pole {
      width: 3px; height: 18px; background: #0F172A; border-radius: 2px;
    }
    .uber-pin-ground {
      width: 14px; height: 6px; background: rgba(0,0,0,0.35); border-radius: 50%;
      box-shadow: 0 0 8px rgba(0,210,184,0.7); margin-top: -2px;
    }
    
    /* Pickup & Drop Markers */
    .pickup-halo {
      width: 22px; height: 22px; border-radius: 50%; background: rgba(0,210,184,0.25);
      border: 2px solid #00D2B8; display: flex; align-items: center; justify-content: center;
      animation: pulseGlow 1.8s infinite ease-out;
    }
    .pickup-core { width: 8px; height: 8px; border-radius: 50%; background: #0F172A; }
    .drop-square {
      width: 14px; height: 14px; background: #E11D48; border: 2.5px solid #fff;
      border-radius: 3px; box-shadow: 0 3px 8px rgba(225,29,72,0.5);
    }
    @keyframes pulseGlow { 0% { transform: scale(0.9); opacity: 0.9; } 70% { transform: scale(1.4); opacity: 0; } 100% { opacity: 0; } }

    /* Moving Vehicle Marker Smooth Transition */
    .veh-container {
      width: 44px; height: 44px; display: flex; align-items: center; justify-content: center;
      filter: drop-shadow(0 4px 8px rgba(0,0,0,0.45));
      transition: transform 0.45s cubic-bezier(0.25, 1, 0.5, 1);
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div id="centerPinWrap">
    <div class="uber-pin-pill">PICKUP SPOT</div>
    <div class="uber-pin-pole"></div>
    <div class="uber-pin-ground"></div>
  </div>

  <script>
    function getVehSvg(type) {
      const t = String(type || '').toUpperCase();
      // 1. BIKE: Top-down aerodynamic sport bike silhouette
      if (t.includes('BIKE')) {
        return '<svg width="28" height="42" viewBox="0 0 28 42" fill="none"><path d="M12 2C12 0.9 12.9 0 14 0C15.1 0 16 0.9 16 2V7H12V2Z" fill="#1E293B"/><ellipse cx="14" cy="5" rx="2" ry="4" fill="#00D2B8"/><rect x="6" y="9" width="16" height="3" rx="1.5" fill="#334155"/><ellipse cx="14" cy="18" rx="5" ry="7" fill="#0F172A"/><path d="M10 15L14 11L18 15V22H10V15Z" fill="#00D2B8"/><circle cx="14" cy="17" r="3.2" fill="#fff"/><ellipse cx="14" cy="35" rx="3.5" ry="6" fill="#020617"/><circle cx="14" cy="35" r="1.5" fill="#94A3B8"/></svg>';
      }
      // 2. CNG: Green top-view auto-rickshaw silhouette
      if (t.includes('CNG')) {
        return '<svg width="30" height="40" viewBox="0 0 30 40" fill="none"><rect x="5" y="10" width="20" height="26" rx="6" fill="#15803D" stroke="#166534" stroke-width="1.5"/><rect x="8" y="4" width="14" height="8" rx="4" fill="#22C55E"/><rect x="9" y="13" width="12" height="4" rx="1" fill="#0284C7"/><ellipse cx="15" cy="5" rx="2" ry="4" fill="#0F172A"/><rect x="3" y="16" width="2" height="5" rx="1" fill="#0F172A"/><rect x="25" y="16" width="2" height="5" rx="1" fill="#0F172A"/></svg>';
      }
      // 3. AMBULANCE (6 types): Sleek emergency van with roof cross & beacons
      if (t.startsWith('AMB_') || t.includes('AMBULANCE')) {
        return '<svg width="34" height="48" viewBox="0 0 34 48" fill="none"><rect x="4" y="3" width="26" height="42" rx="7" fill="#FFFFFF" stroke="#E11D48" stroke-width="2"/><rect x="6" y="10" width="22" height="6" rx="2" fill="#0284C7" opacity="0.85"/><rect x="14" y="22" width="6" height="14" fill="#E11D48"/><rect x="10" y="26" width="14" height="6" fill="#E11D48"/><circle cx="8" cy="8" r="2.5" fill="#38BDF8"/><circle cx="26" cy="8" r="2.5" fill="#EF4444"/><rect x="2" y="10" width="2" height="5" rx="1" fill="#1E293B"/><rect x="30" y="10" width="2" height="5" rx="1" fill="#1E293B"/></svg>';
      }
      // 4. TRUCK (9 types): Heavy commercial cargo vehicle
      if (t.startsWith('TRK_') || t.includes('TRUCK')) {
        return '<svg width="34" height="52" viewBox="0 0 34 52" fill="none"><rect x="5" y="18" width="24" height="32" rx="3" fill="#D97706" stroke="#B45309" stroke-width="1.5"/><rect x="6" y="2" width="22" height="15" rx="4" fill="#0F172A"/><rect x="8" y="5" width="18" height="4" rx="1.5" fill="#38BDF8"/><rect x="2" y="8" width="3" height="6" rx="1" fill="#0F172A"/><rect x="29" y="8" width="3" height="6" rx="1" fill="#0F172A"/></svg>';
      }
      // 5. LOCAL BUS: Transit City Bus
      if (t.includes('BUS')) {
        return '<svg width="32" height="54" viewBox="0 0 32 54" fill="none"><rect x="4" y="2" width="24" height="50" rx="6" fill="#0F172A" stroke="#00D2B8" stroke-width="2"/><rect x="7" y="6" width="18" height="4" rx="1.5" fill="#A3E635"/><rect x="7" y="13" width="18" height="32" rx="3" fill="#1E293B"/><circle cx="8" cy="4" r="1.5" fill="#FACC15"/><circle cx="24" cy="4" r="1.5" fill="#FACC15"/></svg>';
      }
      // 6. CAR / PREMIUM / XL (Default Sedan / Uber Silhouette)
      const isPrem = t.includes('PREMIUM'), isXL = t.includes('XL');
      const bodyCol = isPrem ? '#0F172A' : isXL ? '#1E293B' : '#0F172A';
      const trimCol = isPrem ? '#F59E0B' : '#00D2B8';
      return '<svg width="32" height="48" viewBox="0 0 32 48" fill="none"><rect x="4" y="3" width="24" height="42" rx="8" fill="' + bodyCol + '" stroke="' + trimCol + '" stroke-width="1.8"/><rect x="7" y="11" width="18" height="6" rx="2" fill="#0284C7" opacity="0.85"/><rect x="8" y="21" width="16" height="12" rx="3" fill="#1E293B"/><rect x="7" y="34" width="18" height="4" rx="1.5" fill="#0284C7" opacity="0.7"/><circle cx="7" cy="5" r="1.8" fill="#F8FAFC"/><circle cx="25" cy="5" r="1.8" fill="#F8FAFC"/><circle cx="6" cy="43" r="1.8" fill="#EF4444"/><circle cx="26" cy="43" r="1.8" fill="#EF4444"/><rect x="2" y="12" width="2" height="4" rx="1" fill="' + trimCol + '"/><rect x="28" y="12" width="2" height="4" rx="1" fill="' + trimCol + '"/></svg>';
    }

    function calcBearing(lat1, lon1, lat2, lon2) {
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(lat2 * Math.PI / 180);
      const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) - Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos(dLon);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }
    let map = null, pickupMarker = null, dropMarker = null, driverMarker = null;
    let stopsMarkers = [], nearbyMarkers = [];
    let prevDriverLoc = null, animFrame = null, dashStep = 0;
    let userTouched = false;

    map = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [90.4125, 23.8103],
      zoom: 15,
      pitch: 35,
      attributionControl: false
    });

    map.on('touchstart', () => { userTouched = true; });
    map.on('mousedown', () => { userTouched = true; });
    map.on('moveend', () => {
      const c = map.getCenter();
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'CENTER_CHANGE', lat: c.lat, lng: c.lng }));
    });

    map.on('load', () => {
      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      // 1. Sleek Deep Obsidian Base Line
      map.addLayer({
        id: 'route-base', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 6.5, 'line-opacity': 0.95 }
      });
      // 2. Uber-style Glowing Cyan Stream Pulse
      map.addLayer({
        id: 'route-pulse', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#00D2B8', 'line-width': 3, 'line-dasharray': [0, 4, 3] }
      });

      function animateDash() {
        dashStep = (dashStep + 0.15) % 7;
        const d0 = Math.max(0, dashStep);
        if (map.getLayer('route-pulse')) {
          map.setPaintProperty('route-pulse', 'line-dasharray', [d0, 4, Math.max(0, 3 - d0)]);
        }
        animFrame = requestAnimationFrame(animateDash);
      }
      animateDash();

      window.mapLoaded = true;
      if (window.pendingData) window.updateMapData(window.pendingData);
    });

    window.updateMapData = function(data) {
      if (!window.mapLoaded) { window.pendingData = data; return; }
      if (!data) return;

      document.getElementById('centerPinWrap').style.display = data.confirmMode ? 'flex' : 'none';

      // Pickup Marker
      if (data.pickup && !data.confirmMode) {
        if (!pickupMarker) {
          const el = document.createElement('div'); el.className = 'pickup-halo';
          el.innerHTML = '<div class="pickup-core"></div>';
          pickupMarker = new maplibregl.Marker({ element: el }).setLngLat([data.pickup.lng, data.pickup.lat]).addTo(map);
        } else { pickupMarker.setLngLat([data.pickup.lng, data.pickup.lat]); }
      } else if (pickupMarker) { pickupMarker.remove(); pickupMarker = null; }

      // Drop Marker
      if (data.drop) {
        if (!dropMarker) {
          const el = document.createElement('div'); el.className = 'drop-square';
          dropMarker = new maplibregl.Marker({ element: el }).setLngLat([data.drop.lng, data.drop.lat]).addTo(map);
        } else { dropMarker.setLngLat([data.drop.lng, data.drop.lat]); }
      } else if (dropMarker) { dropMarker.remove(); dropMarker = null; }

      // Nearby Vehicles
      nearbyMarkers.forEach(m => m.remove()); nearbyMarkers = [];
      (data.nearbyDrivers || []).forEach(dr => {
        if (dr.lat && dr.lng) {
          const el = document.createElement('div'); el.className = 'veh-container';
          el.innerHTML = getVehSvg(dr.vehicle_type);
          nearbyMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([dr.lng, dr.lat]).addTo(map));
        }
      });

      // Moving Driver Marker with Smooth Heading
      if (data.driverLoc && Number(data.driverLoc.lat) && Number(data.driverLoc.lng)) {
        const dLat = Number(data.driverLoc.lat), dLng = Number(data.driverLoc.lng);
        let heading = 0;
        if (prevDriverLoc) heading = calcBearing(prevDriverLoc.lat, prevDriverLoc.lng, dLat, dLng);
        prevDriverLoc = { lat: dLat, lng: dLng };

        if (!driverMarker) {
          const el = document.createElement('div'); el.className = 'veh-container';
          el.id = 'driverVehMarker';
          el.innerHTML = getVehSvg(data.vehicle_type || 'CAR');
          driverMarker = new maplibregl.Marker({ element: el }).setLngLat([dLng, dLat]).addTo(map);
        } else {
          driverMarker.setLngLat([dLng, dLat]);
          const el = document.getElementById('driverVehMarker');
          if (el && heading) el.style.transform = 'rotate(' + Math.round(heading) + 'deg)';
        }
      } else if (driverMarker) { driverMarker.remove(); driverMarker = null; prevDriverLoc = null; }

      // Animated Polyline Coordinates
      if (data.routeCoords && data.routeCoords.length >= 2) {
        const lineCoords = data.routeCoords.map(c => [c[1], c[0]]);
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords } });
        if (data.fitRoute && !userTouched) {
          const bounds = lineCoords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(lineCoords[0], lineCoords[0]));
          map.fitBounds(bounds, { padding: 60, maxZoom: 16 });
        }
      } else {
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
      }

      if (data.recenter && data.pickup) {
        userTouched = false;
        map.flyTo({ center: [data.pickup.lng, data.pickup.lat], zoom: 15.5 });
      }
    };
  </script>
</body>
</html>`;

export default function LeafletMap({
  pickup, drop, stops = [], driverLoc, nearbyDrivers = [], routeCoords = [],
  routeFitKey, recenterCount = 0, confirmMode = false, vehicle_type = 'CAR', onCenterChange
}) {
  const webRef = useRef(null);
  const lastFitKeyRef = useRef('');

  useEffect(() => {
    if (!webRef.current) return;
    const shouldFit = Boolean(routeFitKey && routeFitKey !== lastFitKeyRef.current);
    if (shouldFit) lastFitKeyRef.current = routeFitKey;

    const payload = JSON.stringify({
      pickup, drop, stops, driverLoc, nearbyDrivers, routeCoords,
      fitRoute: shouldFit, confirmMode, vehicle_type, recenter: recenterCount > 0
    });
    webRef.current.injectJavaScript(`window.updateMapData && window.updateMapData(${payload}); true;`);
  }, [
    pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, stops?.length,
    driverLoc?.lat, driverLoc?.lng, nearbyDrivers?.length, routeCoords?.length,
    routeFitKey, recenterCount, confirmMode, vehicle_type
  ]);

  const handleMessage = (e) => {
    try {
      const data = JSON.parse(e.nativeEvent.data);
      if (data.type === 'CENTER_CHANGE' && onCenterChange) onCenterChange({ lat: data.lat, lng: data.lng });
    } catch {}
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: MAP_HTML }}
        onMessage={handleMessage}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  webview: { flex: 1, backgroundColor: 'transparent' }
});
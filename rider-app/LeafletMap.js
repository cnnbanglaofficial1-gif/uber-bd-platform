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
    
    /* Uber-style Perfect Floating Pickup Pin (Clean above bottom sheet) */
    #centerPinWrap {
      position: absolute; top: 38%; left: 50%; transform: translate(-50%, -100%);
      pointer-events: none; z-index: 99; display: none; flex-direction: column; align-items: center;
    }
    .uber-pin-pill {
      background: #090D16; color: #FFFFFF; padding: 6px 14px; border-radius: 20px;
      font-family: system-ui, -apple-system, sans-serif; font-size: 11px; font-weight: 900;
      letter-spacing: 0.6px; border: 2px solid #00D2B8; box-shadow: 0 4px 16px rgba(0,0,0,0.5);
      white-space: nowrap; margin-bottom: 2px;
    }
    .uber-pin-pole { width: 3.5px; height: 16px; background: #090D16; border-radius: 2px; }
    .uber-pin-shadow {
      width: 14px; height: 6px; background: rgba(0,0,0,0.4); border-radius: 50%;
      box-shadow: 0 0 10px rgba(0,210,184,0.8); margin-top: -2px;
    }
    
    /* Pickup & Drop Spot Markers */
    .pickup-dot {
      width: 18px; height: 18px; border-radius: 50%; background: #00D2B8;
      border: 3.5px solid #FFFFFF; box-shadow: 0 0 12px rgba(0,210,184,0.9);
    }
    .drop-pin {
      width: 16px; height: 16px; background: #E11D48; border: 3px solid #FFFFFF;
      border-radius: 4px; box-shadow: 0 3px 10px rgba(225,29,72,0.6);
    }

    /* Top-Down Realistic Vehicles */
    .veh-marker {
      width: 48px; height: 48px; display: flex; align-items: center; justify-content: center;
      filter: drop-shadow(0 4px 10px rgba(0,0,0,0.55));
      transition: transform 0.4s ease-out;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div id="centerPinWrap">
    <div class="uber-pin-pill">PICKUP SPOT</div>
    <div class="uber-pin-pole"></div>
    <div class="uber-pin-shadow"></div>
  </div>

  <script>
    function getVehSvg(type) {
      const t = String(type || '').toUpperCase();
      // BIKE
      if (t.includes('BIKE')) {
        return '<svg width="30" height="46" viewBox="0 0 30 46" fill="none"><rect x="13" y="1" width="4" height="6" rx="2" fill="#334155"/><ellipse cx="15" cy="6" rx="2.5" ry="4" fill="#00D2B8"/><rect x="6" y="10" width="18" height="3" rx="1.5" fill="#1E293B"/><ellipse cx="15" cy="20" rx="5.5" ry="8" fill="#0F172A" stroke="#00D2B8" stroke-width="1.5"/><path d="M10 16L15 12L20 16V24H10V16Z" fill="#00D2B8"/><circle cx="15" cy="18" r="3.5" fill="#FFFFFF"/><ellipse cx="15" cy="38" rx="3.5" ry="6" fill="#020617"/><circle cx="15" cy="38" r="1.5" fill="#94A3B8"/></svg>';
      }
      // CNG
      if (t.includes('CNG')) {
        return '<svg width="32" height="42" viewBox="0 0 32 42" fill="none"><rect x="5" y="11" width="22" height="27" rx="6" fill="#15803D" stroke="#22C55E" stroke-width="2"/><rect x="8" y="4" width="16" height="9" rx="4" fill="#22C55E"/><rect x="9" y="14" width="14" height="4" rx="1.5" fill="#38BDF8"/><ellipse cx="16" cy="5" rx="2.5" ry="4" fill="#0F172A"/><rect x="3" y="17" width="2" height="6" rx="1" fill="#0F172A"/><rect x="27" y="17" width="2" height="6" rx="1" fill="#0F172A"/></svg>';
      }
      // AMBULANCE
      if (t.startsWith('AMB_') || t.includes('AMBULANCE')) {
        return '<svg width="34" height="50" viewBox="0 0 34 50" fill="none"><rect x="4" y="3" width="26" height="44" rx="7" fill="#FFFFFF" stroke="#E11D48" stroke-width="2.5"/><rect x="6" y="11" width="22" height="6" rx="2" fill="#0284C7"/><rect x="14" y="24" width="6" height="14" fill="#E11D48"/><rect x="10" y="28" width="14" height="6" fill="#E11D48"/><circle cx="8" cy="8" r="3" fill="#38BDF8"/><circle cx="26" cy="8" r="3" fill="#EF4444"/><rect x="2" y="11" width="2" height="5" rx="1" fill="#0F172A"/><rect x="30" y="11" width="2" height="5" rx="1" fill="#0F172A"/></svg>';
      }
      // TRUCK
      if (t.startsWith('TRK_') || t.includes('TRUCK')) {
        return '<svg width="34" height="52" viewBox="0 0 34 52" fill="none"><rect x="5" y="19" width="24" height="31" rx="3" fill="#D97706" stroke="#F59E0B" stroke-width="2"/><rect x="6" y="3" width="22" height="15" rx="4" fill="#0F172A" stroke="#CBD5E1" stroke-width="1.2"/><rect x="8" y="6" width="18" height="4" rx="1.5" fill="#38BDF8"/><rect x="2" y="9" width="3" height="6" rx="1" fill="#0F172A"/><rect x="29" y="9" width="3" height="6" rx="1" fill="#0F172A"/></svg>';
      }
      // LOCAL BUS
      if (t.includes('BUS')) {
        return '<svg width="34" height="56" viewBox="0 0 34 56" fill="none"><rect x="4" y="2" width="26" height="52" rx="6" fill="#0F172A" stroke="#00D2B8" stroke-width="2.5"/><rect x="7" y="6" width="20" height="4" rx="1.5" fill="#A3E635"/><rect x="7" y="14" width="20" height="33" rx="3" fill="#1E293B"/><circle cx="8" cy="4" r="1.8" fill="#FACC15"/><circle cx="26" cy="4" r="1.8" fill="#FACC15"/></svg>';
      }
      // CAR / PREMIUM / XL (Default Sedan)
      const isPrem = t.includes('PREMIUM'), isXL = t.includes('XL');
      const body = isPrem ? '#0F172A' : isXL ? '#1E293B' : '#0F172A';
      const trim = isPrem ? '#F59E0B' : '#00D2B8';
      return '<svg width="32" height="50" viewBox="0 0 32 50" fill="none"><rect x="4" y="3" width="24" height="44" rx="8" fill="' + body + '" stroke="' + trim + '" stroke-width="2"/><rect x="7" y="12" width="18" height="6" rx="2" fill="#38BDF8"/><rect x="8" y="22" width="16" height="13" rx="3" fill="#1E293B"/><rect x="7" y="36" width="18" height="4" rx="1.5" fill="#38BDF8" opacity="0.8"/><circle cx="7" cy="5" r="2" fill="#FFFFFF"/><circle cx="25" cy="5" r="2" fill="#FFFFFF"/><circle cx="6" cy="45" r="2" fill="#EF4444"/><circle cx="26" cy="45" r="2" fill="#EF4444"/><rect x="2" y="13" width="2" height="5" rx="1" fill="' + trim + '"/><rect x="28" y="13" width="2" height="5" rx="1" fill="' + trim + '"/></svg>';
    }

    function calcBearing(lat1, lon1, lat2, lon2) {
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(lat2 * Math.PI / 180);
      const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) - Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos(dLon);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }
    let map = null, pickupMarker = null, dropMarker = null, driverMarker = null;
    let stopsMarkers = [], nearbyMarkers = [];
    let prevDriverLoc = null, userTouched = false;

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
      
      // 1. Solid Deep Obsidian Base Casing
      map.addLayer({
        id: 'route-base', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#090D16', 'line-width': 8.5, 'line-opacity': 0.98 }
      });
      // 2. Permanent Vibrant Solid Electric Cyan Core (Never disappears, Never flickers)
      map.addLayer({
        id: 'route-core', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#00D2B8', 'line-width': 5.0, 'line-opacity': 1.0 }
      });

      window.mapLoaded = true;
      if (window.pendingData) window.updateMapData(window.pendingData);
    });

    window.updateMapData = function(data) {
      if (!window.mapLoaded) { window.pendingData = data; return; }
      if (!data) return;

      // Center Pin Display
      document.getElementById('centerPinWrap').style.display = data.confirmMode ? 'flex' : 'none';

      // Pickup Marker (Only if coordinates are valid and not in confirmMode)
      if (data.pickup && Number(data.pickup.lat) && Number(data.pickup.lng) && !data.confirmMode) {
        if (!pickupMarker) {
          const el = document.createElement('div'); el.className = 'pickup-dot';
          pickupMarker = new maplibregl.Marker({ element: el }).setLngLat([data.pickup.lng, data.pickup.lat]).addTo(map);
        } else { pickupMarker.setLngLat([data.pickup.lng, data.pickup.lat]); }
      } else if (pickupMarker) { pickupMarker.remove(); pickupMarker = null; }

      // Drop Marker
      if (data.drop && Number(data.drop.lat) && Number(data.drop.lng)) {
        if (!dropMarker) {
          const el = document.createElement('div'); el.className = 'drop-pin';
          dropMarker = new maplibregl.Marker({ element: el }).setLngLat([data.drop.lng, data.drop.lat]).addTo(map);
        } else { dropMarker.setLngLat([data.drop.lng, data.drop.lat]); }
      } else if (dropMarker) { dropMarker.remove(); dropMarker = null; }

      // Nearby Vehicles
      nearbyMarkers.forEach(m => m.remove()); nearbyMarkers = [];
      (data.nearbyDrivers || []).forEach(dr => {
        if (Number(dr.lat) && Number(dr.lng)) {
          const el = document.createElement('div'); el.className = 'veh-marker';
          el.innerHTML = getVehSvg(dr.vehicle_type);
          nearbyMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([dr.lng, dr.lat]).addTo(map));
        }
      });

      // Moving Driver Vehicle Marker with Smooth Heading
      if (data.driverLoc && Number(data.driverLoc.lat) && Number(data.driverLoc.lng)) {
        const dLat = Number(data.driverLoc.lat), dLng = Number(data.driverLoc.lng);
        let heading = 0;
        if (prevDriverLoc) heading = calcBearing(prevDriverLoc.lat, prevDriverLoc.lng, dLat, dLng);
        prevDriverLoc = { lat: dLat, lng: dLng };

        if (!driverMarker) {
          const el = document.createElement('div'); el.className = 'veh-marker';
          el.id = 'activeDriverMarker';
          el.innerHTML = getVehSvg(data.vehicle_type || 'CAR');
          driverMarker = new maplibregl.Marker({ element: el }).setLngLat([dLng, dLat]).addTo(map);
        } else {
          driverMarker.setLngLat([dLng, dLat]);
          const el = document.getElementById('activeDriverMarker');
          if (el && heading) el.style.transform = 'rotate(' + Math.round(heading) + 'deg)';
        }
      } else if (driverMarker) { driverMarker.remove(); driverMarker = null; prevDriverLoc = null; }

      // Route Line Drawing (Permanent Solid Highlight)
      if (data.routeCoords && data.routeCoords.length >= 2) {
        const lineCoords = data.routeCoords.map(c => [c[1], c[0]]);
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords } });
        if (data.fitRoute && !userTouched) {
          const bounds = lineCoords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(lineCoords[0], lineCoords[0]));
          map.fitBounds(bounds, { padding: 65, maxZoom: 16 });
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
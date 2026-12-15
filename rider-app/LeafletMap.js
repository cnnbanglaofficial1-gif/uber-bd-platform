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
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #E2E8F0; overflow: hidden; }
    .maplibregl-ctrl-attrib, .maplibregl-ctrl-logo { display: none !important; }
    #centerPinWrap {
      position: absolute; top: 38%; left: 50%; transform: translate(-50%, -100%);
      pointer-events: none; z-index: 99; display: none; flex-direction: column; align-items: center;
    }
    .uber-pin-pill {
      background: #0F172A; color: #FFFFFF; padding: 6px 14px; border-radius: 20px;
      font-family: system-ui, -apple-system, sans-serif; font-size: 11px; font-weight: 900;
      letter-spacing: 0.5px; border: 2px solid #00D2B8; box-shadow: 0 4px 14px rgba(0,0,0,0.4);
      white-space: nowrap; margin-bottom: 2px;
    }
    .uber-pin-pole { width: 3px; height: 18px; background: #0F172A; border-radius: 2px; }
    .uber-pin-shadow { width: 12px; height: 5px; background: rgba(0,0,0,0.45); border-radius: 50%; margin-top: -2px; }
    .pickup-dot {
      width: 16px; height: 16px; border-radius: 50%; background: #00D2B8;
      border: 3px solid #0F172A; box-shadow: 0 2px 8px rgba(0,0,0,0.4);
    }
    .drop-pin {
      width: 15px; height: 15px; background: #0F172A; border: 3px solid #FFFFFF;
      border-radius: 3px; box-shadow: 0 3px 10px rgba(0,0,0,0.45);
    }
    .veh-sprite {
      display: flex; align-items: center; justify-content: center;
      filter: drop-shadow(0 5px 6px rgba(0,0,0,0.45));
      transition: transform 0.45s ease-out;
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
      if (t.includes('BIKE')) {
        return '<svg width="24" height="44" viewBox="0 0 24 44"><rect x="10" y="1" width="4" height="9" rx="2" fill="#1E293B"/><rect x="4" y="9" width="16" height="3" rx="1.5" fill="#334155"/><rect x="8" y="11" width="8" height="20" rx="4" fill="#0F172A"/><path d="M9 12L12 9L15 12V19H9Z" fill="#00D2B8"/><ellipse cx="12" cy="20" rx="5.5" ry="6.5" fill="#1E293B"/><circle cx="12" cy="18" r="4" fill="#F8FAFC"/><path d="M9 16.5C9.8 15 14.2 15 15 16.5" stroke="#0F172A" stroke-width="1.5" fill="none"/><rect x="10" y="33" width="4" height="10" rx="2" fill="#0F172A"/></svg>';
      }
      if (t.includes('CNG')) {
        return '<svg width="28" height="42" viewBox="0 0 28 42"><rect x="12" y="1" width="4" height="7" rx="2" fill="#0F172A"/><path d="M5 10C5 6 23 6 23 10L24 36C24 39 4 39 4 36Z" fill="#15803D" stroke="#064E3B" stroke-width="1"/><path d="M7 10C7 7.5 21 7.5 21 10L21 14H7Z" fill="#0F172A"/><rect x="6" y="17" width="16" height="17" rx="3" fill="#16A34A"/><line x1="6" y1="25" x2="22" y2="25" stroke="#14532D" stroke-width="1.2"/><rect x="2" y="12" width="2.5" height="4" rx="1" fill="#0F172A"/><rect x="23.5" y="12" width="2.5" height="4" rx="1" fill="#0F172A"/></svg>';
      }
      if (t.startsWith('AMB_') || t.includes('AMBULANCE')) {
        const pod = t.includes('FREEZ') ? '#38BDF8' : t.includes('NICU') ? '#F59E0B' : t.includes('VIP') ? '#B91C1C' : '#0284C7';
        return '<svg width="30" height="52" viewBox="0 0 30 52"><rect x="3" y="2" width="24" height="48" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2"/><rect x="5" y="9" width="20" height="7" rx="2" fill="#0F172A"/><rect x="7" y="18" width="16" height="4" rx="1.5" fill="' + pod + '"/><rect x="13" y="27" width="4" height="12" fill="#E11D48"/><rect x="9" y="31" width="12" height="4" fill="#E11D48"/><rect x="8" y="14" width="6" height="2" rx="1" fill="#EF4444"/><rect x="16" y="14" width="6" height="2" rx="1" fill="#3B82F6"/><rect x="1" y="11" width="2" height="4" rx="1" fill="#94A3B8"/><rect x="27" y="11" width="2" height="4" rx="1" fill="#94A3B8"/></svg>';
      }
      if (t.startsWith('TRK_') || t.includes('TRUCK')) {
        const isLong = t.includes('15T') || t.includes('HVY');
        const h = isLong ? 62 : 52;
        const boxCol = t.includes('FREEZ') ? '#E0F2FE' : t.includes('DUMP') ? '#F59E0B' : t.includes('COV') ? '#F1F5F9' : '#B45309';
        const cabCol = t.includes('DUMP') ? '#1E293B' : '#0F172A';
        return '<svg width="32" height="' + h + '" viewBox="0 0 32 ' + h + '"><rect x="4" y="2" width="24" height="14" rx="4" fill="' + cabCol + '"/><rect x="6" y="5" width="20" height="5" rx="1.5" fill="#334155"/><rect x="3" y="17" width="26" height="' + (h - 19) + '" rx="2.5" fill="' + boxCol + '" stroke="#64748B" stroke-width="1.2"/><line x1="6" y1="24" x2="26" y2="24" stroke="#94A3B8" stroke-width="1"/><line x1="6" y1="34" x2="26" y2="34" stroke="#94A3B8" stroke-width="1"/><rect x="1" y="7" width="2" height="5" rx="1" fill="#334155"/><rect x="29" y="7" width="2" height="5" rx="1" fill="#334155"/></svg>';
      }
      if (t.includes('BUS')) {
        return '<svg width="32" height="62" viewBox="0 0 32 62"><rect x="3" y="2" width="26" height="58" rx="5" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.4"/><rect x="5" y="4" width="22" height="6" rx="2" fill="#0F172A"/><rect x="8" y="16" width="16" height="10" rx="2" fill="#CBD5E1"/><rect x="8" y="34" width="16" height="12" rx="2" fill="#CBD5E1"/><rect x="5" y="53" width="22" height="4" rx="1.5" fill="#1E293B"/></svg>';
      }
      if (t.includes('XL')) {
        return '<svg width="30" height="54" viewBox="0 0 30 54"><rect x="3" y="2" width="24" height="50" rx="7" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.2"/><path d="M5 10C5 8 25 8 25 10L24 17H6Z" fill="#0F172A"/><rect x="6" y="19" width="18" height="25" rx="3" fill="#F8FAFC"/><rect x="6" y="45" width="18" height="4" rx="1.5" fill="#1E293B"/><rect x="1" y="12" width="2" height="4" rx="1" fill="#64748B"/><rect x="27" y="12" width="2" height="4" rx="1" fill="#64748B"/></svg>';
      }
      const isPrem = t.includes('PREMIUM');
      const body = isPrem ? '#0F172A' : '#F8FAFC';
      const stroke = isPrem ? '#334155' : '#94A3B8';
      const roof = isPrem ? '#1E293B' : '#FFFFFF';
      return '<svg width="28" height="50" viewBox="0 0 28 50"><rect x="3" y="2" width="22" height="46" rx="8" fill="' + body + '" stroke="' + stroke + '" stroke-width="1.2"/><path d="M5 12C5 9 23 9 23 12L21 19H7Z" fill="#0F172A"/><rect x="6" y="20" width="16" height="14" rx="3" fill="' + roof + '"/><path d="M7 35H21L22 41C22 43 6 43 6 41Z" fill="#0F172A"/><rect x="1" y="13" width="2" height="4" rx="1" fill="' + stroke + '"/><rect x="25" y="13" width="2" height="4" rx="1" fill="' + stroke + '"/></svg>';
    }

    function calcBearing(lat1, lon1, lat2, lon2) {
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(lat2 * Math.PI / 180);
      const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) - Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos(dLon);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }
    let map = null, pickupMarker = null, dropMarker = null, driverMarker = null;
    let nearbyMarkers = [], prevDriverLoc = null, userTouched = false, pulseOffset = 0, wasConfirm = false;
    window._confirmMode = false;

    map = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [90.4125, 23.8103],
      zoom: 15.5,
      pitch: 35,
      attributionControl: false
    });

    map.on('touchstart', () => { userTouched = true; });
    map.on('mousedown', () => { userTouched = true; });
    map.on('moveend', () => {
      let c = map.getCenter();
      if (window._confirmMode) {
        const rect = document.getElementById('map').getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) c = map.unproject([rect.width / 2, rect.height * 0.38]);
      }
      window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'CENTER_CHANGE', lat: c.lat, lng: c.lng }));
    });

    map.on('load', () => {
      map.addSource('walk-route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({
        id: 'walk-dots', type: 'line', source: 'walk-route',
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 4, 'line-dasharray': [0.5, 2.2] }
      });

      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({
        id: 'route-base', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 7.5, 'line-opacity': 0.96 }
      });
      map.addLayer({
        id: 'route-core', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#00D2B8', 'line-width': 4.5, 'line-opacity': 1.0 }
      });
      map.addLayer({
        id: 'route-pulse', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': 2.6, 'line-opacity': 0.9, 'line-dasharray': [1, 3] }
      });

      setInterval(() => {
        pulseOffset = (pulseOffset + 1) % 8;
        if (map.getLayer('route-pulse')) {
          map.setPaintProperty('route-pulse', 'line-dasharray', [pulseOffset * 0.4 + 0.2, 3, (8 - pulseOffset) * 0.4 + 0.2, 3]);
        }
      }, 60);

      window.mapLoaded = true;
      if (window.pendingData) window.updateMapData(window.pendingData);
    });

    window.updateMapData = function(data) {
      if (!window.mapLoaded) { window.pendingData = data; return; }
      if (!data) return;

      window._confirmMode = Boolean(data.confirmMode);
      document.getElementById('centerPinWrap').style.display = data.confirmMode ? 'flex' : 'none';

      if (data.confirmMode && !wasConfirm && data.pickup && Number(data.pickup.lat) && Number(data.pickup.lng)) {
        const rect = document.getElementById('map').getBoundingClientRect();
        const p = map.project([data.pickup.lng, data.pickup.lat]);
        map.jumpTo({ center: map.unproject([p.x, p.y + rect.height * 0.12]) });
      }
      wasConfirm = Boolean(data.confirmMode);

      if (data.pickup && Number(data.pickup.lat) && Number(data.pickup.lng) && !data.confirmMode) {
        if (!pickupMarker) {
          const el = document.createElement('div'); el.className = 'pickup-dot';
          pickupMarker = new maplibregl.Marker({ element: el }).setLngLat([data.pickup.lng, data.pickup.lat]).addTo(map);
        } else { pickupMarker.setLngLat([data.pickup.lng, data.pickup.lat]); }
      } else if (pickupMarker) { pickupMarker.remove(); pickupMarker = null; }

      if (data.drop && Number(data.drop.lat) && Number(data.drop.lng)) {
        if (!dropMarker) {
          const el = document.createElement('div'); el.className = 'drop-pin';
          dropMarker = new maplibregl.Marker({ element: el }).setLngLat([data.drop.lng, data.drop.lat]).addTo(map);
        } else { dropMarker.setLngLat([data.drop.lng, data.drop.lat]); }
      } else if (dropMarker) { dropMarker.remove(); dropMarker = null; }

      nearbyMarkers.forEach(m => m.remove()); nearbyMarkers = [];
      (data.nearbyDrivers || []).forEach(dr => {
        if (Number(dr.lat) && Number(dr.lng)) {
          const el = document.createElement('div'); el.className = 'veh-sprite';
          el.innerHTML = getVehSvg(dr.vehicle_type);
          nearbyMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([dr.lng, dr.lat]).addTo(map));
        }
      });

      if (data.driverLoc && Number(data.driverLoc.lat) && Number(data.driverLoc.lng)) {
        const dLat = Number(data.driverLoc.lat), dLng = Number(data.driverLoc.lng);
        let heading = 0;
        if (prevDriverLoc) heading = calcBearing(prevDriverLoc.lat, prevDriverLoc.lng, dLat, dLng);
        prevDriverLoc = { lat: dLat, lng: dLng };
        if (!driverMarker) {
          const el = document.createElement('div'); el.className = 'veh-sprite';
          el.innerHTML = '<div id="activeDriverSvg" style="transition:transform 0.4s ease-out">' + getVehSvg(data.vehicle_type || 'CAR') + '</div>';
          driverMarker = new maplibregl.Marker({ element: el }).setLngLat([dLng, dLat]).addTo(map);
        } else {
          driverMarker.setLngLat([dLng, dLat]);
          const svgWrap = document.getElementById('activeDriverSvg');
          if (svgWrap && heading) svgWrap.style.transform = 'rotate(' + Math.round(heading) + 'deg)';
        }
      } else if (driverMarker) { driverMarker.remove(); driverMarker = null; prevDriverLoc = null; }

      if (data.routeCoords && data.routeCoords.length >= 2) {
        const lineCoords = data.routeCoords.map(c => [c[1], c[0]]);
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: lineCoords } });
        if (data.pickup && Number(data.pickup.lat) && !data.confirmMode) {
          const pk = [data.pickup.lng, data.pickup.lat];
          const d0 = Math.hypot(pk[0] - lineCoords[0][0], pk[1] - lineCoords[0][1]);
          const d1 = Math.hypot(pk[0] - lineCoords[lineCoords.length - 1][0], pk[1] - lineCoords[lineCoords.length - 1][1]);
          const nearestEnd = d0 <= d1 ? lineCoords[0] : lineCoords[lineCoords.length - 1];
          map.getSource('walk-route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [pk, nearestEnd] } });
        } else {
          map.getSource('walk-route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
        }
        if (data.fitRoute && !userTouched) {
          const bounds = lineCoords.reduce((b, coord) => b.extend(coord), new maplibregl.LngLatBounds(lineCoords[0], lineCoords[0]));
          map.fitBounds(bounds, { padding: 65, maxZoom: 16 });
        }
      } else {
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
        map.getSource('walk-route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
      }

      if (data.recenter && data.pickup && Number(data.pickup.lat)) {
        userTouched = false;
        if (data.confirmMode) {
          const rect = document.getElementById('map').getBoundingClientRect();
          const p = map.project([data.pickup.lng, data.pickup.lat]);
          map.jumpTo({ center: map.unproject([p.x, p.y + rect.height * 0.12]) });
        } else {
          map.flyTo({ center: [data.pickup.lng, data.pickup.lat], zoom: 15.5 });
        }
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
      <WebView ref={webRef} originWhitelist={['*']} source={{ html: MAP_HTML }} onMessage={handleMessage} style={styles.webview} javaScriptEnabled domStorageEnabled scrollEnabled={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#E2E8F0' },
  webview: { flex: 1, backgroundColor: 'transparent' }
});
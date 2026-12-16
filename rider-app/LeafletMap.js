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
      background: #0B0F17; color: #FFFFFF; padding: 6px 14px; border-radius: 20px;
      font-family: system-ui, -apple-system, sans-serif; font-size: 11px; font-weight: 900;
      letter-spacing: 0.5px; border: 1.5px solid #00D2B8; box-shadow: 0 4px 14px rgba(0,0,0,0.45);
      white-space: nowrap; margin-bottom: 2px;
    }
    .uber-pin-pole { width: 3px; height: 18px; background: #0B0F17; border-radius: 2px; }
    .uber-pin-shadow { width: 12px; height: 5px; background: rgba(0,0,0,0.45); border-radius: 50%; margin-top: -2px; }
    .pickup-ring {
      width: 20px; height: 20px; border-radius: 50%; background: rgba(11,15,23,0.16);
      display: flex; align-items: center; justify-content: center;
    }
    .pickup-core {
      width: 12px; height: 12px; border-radius: 50%; background: #FFFFFF;
      border: 4px solid #0B0F17; box-shadow: 0 2px 6px rgba(0,0,0,0.4);
    }
    .drop-sq {
      width: 14px; height: 14px; background: #0B0F17; border: 2.5px solid #FFFFFF;
      border-radius: 2px; box-shadow: 0 3px 8px rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center;
    }
    .drop-sq-in { width: 4px; height: 4px; background: #FFFFFF; }
    .veh-sprite {
      display: flex; align-items: center; justify-content: center;
      filter: drop-shadow(0 5px 6px rgba(0,0,0,0.42));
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
        return '<svg width="24" height="46" viewBox="0 0 24 46"><defs><linearGradient id="bk" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#334155"/><stop offset="50%" stop-color="#0F172A"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><rect x="10" y="1" width="4" height="10" rx="2" fill="#0B0F17"/><rect x="3" y="9" width="18" height="3" rx="1.5" fill="#475569"/><rect x="8" y="11" width="8" height="22" rx="4" fill="url(#bk)"/><path d="M9 12L12 9L15 12V19H9Z" fill="#00D2B8"/><ellipse cx="12" cy="21" rx="6" ry="7" fill="#1E293B"/><circle cx="12" cy="19" r="4.3" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="0.6"/><path d="M9 16.5C10.5 14.8 13.5 14.8 15 16.5" stroke="#0B0F17" stroke-width="1.8" fill="none"/><rect x="10" y="34" width="4" height="11" rx="2" fill="#0B0F17"/></svg>';
      }
      if (t.includes('CNG')) {
        return '<svg width="28" height="44" viewBox="0 0 28 44"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#14532D"/><stop offset="50%" stop-color="#22C55E"/><stop offset="100%" stop-color="#14532D"/></linearGradient></defs><rect x="12" y="1" width="4" height="8" rx="2" fill="#0B0F17"/><path d="M5 10C5 5.5 23 5.5 23 10L24 38C24 41 4 41 4 38Z" fill="url(#cg)" stroke="#052E16" stroke-width="0.8"/><path d="M7 10.5C7 8 21 8 21 10.5L21 15H7Z" fill="#0B0F17"/><path d="M8.5 10.5L13 10.5L10.5 14.5H8.5Z" fill="#475569" opacity="0.5"/><rect x="6.5" y="18" width="15" height="18" rx="3" fill="#16A34A" opacity="0.7"/><line x1="6.5" y1="24" x2="21.5" y2="24" stroke="#052E16" stroke-width="1"/><line x1="6.5" y1="30" x2="21.5" y2="30" stroke="#052E16" stroke-width="1"/><rect x="1.5" y="12" width="2.5" height="4.5" rx="1" fill="#0B0F17"/><rect x="24" y="12" width="2.5" height="4.5" rx="1" fill="#0B0F17"/></svg>';
      }
      if (t.startsWith('AMB_') || t.includes('AMBULANCE')) {
        const pod = t.includes('FREEZ') ? '#38BDF8' : t.includes('NICU') ? '#F59E0B' : t.includes('VIP') ? '#B91C1C' : '#0284C7';
        return '<svg width="30" height="54" viewBox="0 0 30 54"><defs><linearGradient id="am" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#E2E8F0"/><stop offset="50%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#E2E8F0"/></linearGradient></defs><rect x="3" y="2" width="24" height="50" rx="6" fill="url(#am)" stroke="#94A3B8" stroke-width="0.9"/><path d="M5 11C5 8 25 8 25 11L23.5 17H6.5Z" fill="#0B0F17"/><rect x="7" y="19" width="16" height="4" rx="1.5" fill="' + pod + '"/><rect x="13" y="28" width="4" height="13" fill="#DC2626"/><rect x="8.5" y="32.5" width="13" height="4" fill="#DC2626"/><rect x="8" y="15" width="6" height="2" rx="1" fill="#EF4444"/><rect x="16" y="15" width="6" height="2" rx="1" fill="#3B82F6"/><rect x="1" y="12" width="2" height="4" rx="1" fill="#64748B"/><rect x="27" y="12" width="2" height="4" rx="1" fill="#64748B"/></svg>';
      }
      if (t.startsWith('TRK_') || t.includes('TRUCK')) {
        const isLong = t.includes('15T') || t.includes('HVY');
        const h = isLong ? 64 : 54;
        const boxCol = t.includes('FREEZ') ? '#E0F2FE' : t.includes('DUMP') ? '#F59E0B' : t.includes('COV') ? '#F8FAFC' : '#92400E';
        return '<svg width="32" height="' + h + '" viewBox="0 0 32 ' + h + '"><rect x="4" y="2" width="24" height="14" rx="4" fill="#0F172A"/><path d="M6 6C6 4.5 26 4.5 26 6L24.5 11H7.5Z" fill="#334155"/><rect x="3" y="17" width="26" height="' + (h - 19) + '" rx="2.5" fill="' + boxCol + '" stroke="#475569" stroke-width="1"/><line x1="5" y1="24" x2="27" y2="24" stroke="#64748B" stroke-width="0.9"/><line x1="5" y1="33" x2="27" y2="33" stroke="#64748B" stroke-width="0.9"/><line x1="5" y1="42" x2="27" y2="42" stroke="#64748B" stroke-width="0.9"/><rect x="1" y="7" width="2" height="5" rx="1" fill="#1E293B"/><rect x="29" y="7" width="2" height="5" rx="1" fill="#1E293B"/></svg>';
      }
      if (t.includes('BUS')) {
        return '<svg width="32" height="64" viewBox="0 0 32 64"><rect x="3" y="2" width="26" height="60" rx="5" fill="#F8FAFC" stroke="#0B0F17" stroke-width="1.2"/><rect x="5" y="4" width="22" height="7" rx="2" fill="#0B0F17"/><rect x="8" y="16" width="16" height="11" rx="2" fill="#CBD5E1"/><rect x="8" y="34" width="16" height="13" rx="2" fill="#CBD5E1"/><rect x="5" y="55" width="22" height="4" rx="1.5" fill="#1E293B"/></svg>';
      }
      if (t.includes('XL')) {
        return '<svg width="30" height="56" viewBox="0 0 30 56"><defs><linearGradient id="xl" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#CBD5E1"/><stop offset="50%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient></defs><rect x="3" y="2" width="24" height="52" rx="7" fill="url(#xl)" stroke="#64748B" stroke-width="0.9"/><path d="M5 11C5 8 25 8 25 11L23.5 18H6.5Z" fill="#0B0F17"/><rect x="6" y="20" width="18" height="25" rx="3" fill="#F8FAFC"/><rect x="6" y="46" width="18" height="4.5" rx="1.5" fill="#0B0F17"/><rect x="1" y="12" width="2" height="4" rx="1" fill="#475569"/><rect x="27" y="12" width="2" height="4" rx="1" fill="#475569"/></svg>';
      }
      const isPrem = t.includes('PREMIUM');
      const g1 = isPrem ? '#090D16' : '#CBD5E1', g2 = isPrem ? '#1E293B' : '#FFFFFF', str = isPrem ? '#334155' : '#94A3B8', rf = isPrem ? '#0F172A' : '#F8FAFC';
      return '<svg width="28" height="52" viewBox="0 0 28 52"><defs><linearGradient id="cr_' + (isPrem ? 'p' : 'g') + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="' + g1 + '"/><stop offset="50%" stop-color="' + g2 + '"/><stop offset="100%" stop-color="' + g1 + '"/></linearGradient></defs><rect x="3" y="2" width="22" height="48" rx="9" fill="url(#cr_' + (isPrem ? 'p' : 'g') + ')" stroke="' + str + '" stroke-width="0.9"/><path d="M7 5L8 12M21 5L20 12" stroke="' + str + '" stroke-width="0.7" opacity="0.55"/><path d="M5 13C5 9.5 23 9.5 23 13L21 20H7Z" fill="#0B0F17"/><path d="M8 13.5L13 13.5L10.5 19H7.5Z" fill="#64748B" opacity="0.35"/><rect x="6.5" y="21" width="15" height="14" rx="3" fill="' + rf + '"/><path d="M7 36H21L22 42.5C22 44.5 6 44.5 6 42.5Z" fill="#0B0F17"/><rect x="6" y="47" width="3.5" height="1.5" rx="0.5" fill="#EF4444"/><rect x="18.5" y="47" width="3.5" height="1.5" rx="0.5" fill="#EF4444"/><rect x="1" y="14" width="2.2" height="4.5" rx="1" fill="' + str + '"/><rect x="24.8" y="14" width="2.2" height="4.5" rx="1" fill="' + str + '"/></svg>';
    }

    function calcBearing(lat1, lon1, lat2, lon2) {
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(lat2 * Math.PI / 180);
      const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) - Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos(dLon);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }
    let map = null, pickupMarker = null, dropMarker = null, driverMarker = null;
    let nearbyMarkers = [], prevDriverLoc = null, userTouched = false, wasConfirm = false;
    let shimmerT = 0;
    window._confirmMode = false;
    window._lineCoords = [];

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
        paint: { 'line-color': '#0B0F17', 'line-width': 3.5, 'line-dasharray': [0.5, 2.2] }
      });

      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({
        id: 'route-base', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0B0F17', 'line-width': 5.8, 'line-opacity': 0.96 }
      });

      map.addSource('route-shimmer', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({
        id: 'route-shimmer-layer', type: 'line', source: 'route-shimmer',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#00D2B8', 'line-width': 4.0, 'line-opacity': 0.72, 'line-blur': 1.2 }
      });

      setInterval(() => {
        const pts = window._lineCoords;
        if (!pts || pts.length < 2) return;
        shimmerT = (shimmerT + 0.035) % 1.25;
        const total = pts.length;
        const startRatio = Math.max(0, shimmerT - 0.22);
        const endRatio = Math.min(1, shimmerT);
        const i0 = Math.floor(startRatio * (total - 1));
        const i1 = Math.max(i0 + 1, Math.ceil(endRatio * (total - 1)));
        const slice = shimmerT <= 1.05 ? pts.slice(i0, i1 + 1) : [];
        map.getSource('route-shimmer')?.setData({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: slice.length >= 2 ? slice : [] }
        });
      }, 45);

      window.mapLoaded = true;
      if (window.pendingData) window.updateMapData(window.pendingData);
    });

    window.updateMapData = function(data) {
      if (!window.mapLoaded) { window.pendingData = data; return; }
      if (!data) return;

      window._confirmMode = Boolean(data.confirmMode);
      document.getElementById('centerPinWrap').style.display = data.confirmMode ? 'flex' : 'none';
      if (data.pinLabel) document.querySelector('.uber-pin-pill').textContent = data.pinLabel;

      if (data.confirmMode && !wasConfirm && data.pickup && Number(data.pickup.lat) && Number(data.pickup.lng)) {
        const rect = document.getElementById('map').getBoundingClientRect();
        const p = map.project([data.pickup.lng, data.pickup.lat]);
        map.jumpTo({ center: map.unproject([p.x, p.y + rect.height * 0.12]) });
      }
      wasConfirm = Boolean(data.confirmMode);

      if (data.pickup && Number(data.pickup.lat) && Number(data.pickup.lng) && !data.confirmMode) {
        if (!pickupMarker) {
          const el = document.createElement('div'); el.className = 'pickup-ring';
          el.innerHTML = '<div class="pickup-core"></div>';
          pickupMarker = new maplibregl.Marker({ element: el }).setLngLat([data.pickup.lng, data.pickup.lat]).addTo(map);
        } else { pickupMarker.setLngLat([data.pickup.lng, data.pickup.lat]); }
      } else if (pickupMarker) { pickupMarker.remove(); pickupMarker = null; }

      if (data.drop && Number(data.drop.lat) && Number(data.drop.lng)) {
        if (!dropMarker) {
          const el = document.createElement('div'); el.className = 'drop-sq';
          el.innerHTML = '<div class="drop-sq-in"></div>';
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
        window._lineCoords = lineCoords;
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
        window._lineCoords = [];
        map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
        map.getSource('route-shimmer')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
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
  routeFitKey, recenterCount = 0, confirmMode = false, pinLabel = 'PICKUP SPOT', vehicle_type = 'CAR', onCenterChange
}) {
  const webRef = useRef(null);
  const lastFitKeyRef = useRef('');
  const lastRecenterRef = useRef(0);

  useEffect(() => {
    if (!webRef.current) return;
    const shouldFit = Boolean(routeFitKey && routeFitKey !== lastFitKeyRef.current);
    if (shouldFit) lastFitKeyRef.current = routeFitKey;
    const didRecenter = recenterCount !== lastRecenterRef.current;
    if (didRecenter) lastRecenterRef.current = recenterCount;
    const payload = JSON.stringify({
      pickup, drop, stops, driverLoc, nearbyDrivers, routeCoords,
      fitRoute: shouldFit, confirmMode, pinLabel, vehicle_type, recenter: didRecenter
    });
    webRef.current.injectJavaScript(`window.updateMapData && window.updateMapData(${payload}); true;`);
  }, [
    pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, stops?.length,
    driverLoc?.lat, driverLoc?.lng, nearbyDrivers?.length, routeCoords?.length,
    routeFitKey, recenterCount, confirmMode, pinLabel, vehicle_type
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
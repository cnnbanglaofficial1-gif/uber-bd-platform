const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');
require('dotenv').config();

const { pool, redis } = require('./db');
const { haversineKm, calculateActualDistanceKm } = require('./fareCalculator');
const DISTRICTS_64 = require('./districts64');

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

const DEFAULT_DOCS_CONFIG = {
  BIKE: ['Vehicle Registration', 'National ID (NID)', 'Driving License', 'Tax Token'],
  CNG: ['Vehicle Registration', 'National ID (NID)', 'Driving License', 'Route Permit'],
  CAR: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'National ID (NID)', 'Enlistment Certificate'],
  XL: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'National ID (NID)', 'Enlistment Certificate'],
  TRUCK: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'Route Permit']
};

const DEFAULT_REFERRALS_CONFIG = {
  BIKE: { bonus: 300, target_trips: 15, days_limit: 30 },
  CNG: { bonus: 400, target_trips: 15, days_limit: 30 },
  CAR: { bonus: 600, target_trips: 20, days_limit: 30 },
  XL: { bonus: 800, target_trips: 20, days_limit: 30 }
};

const BD_PLACES = [
  { name: 'Mirpur 10 Metro Station', sub: 'Mirpur, Dhaka', lat: 23.8069, lng: 90.3687, kw: 'mirpur 10' },
  { name: 'Mirpur 11 Bus Stand', sub: 'Mirpur, Dhaka', lat: 23.8190, lng: 90.3652, kw: 'mirpur 11' },
  { name: 'Mirpur 12 Pallabi', sub: 'Pallabi, Dhaka', lat: 23.8286, lng: 90.3642, kw: 'mirpur 12 pallabi' },
  { name: 'Mirpur 1 Sony Square', sub: 'Mirpur 1, Dhaka', lat: 23.7956, lng: 90.3537, kw: 'mirpur 1 sony' },
  { name: 'Uttara North Metro Station', sub: 'Diabari, Uttara, Dhaka', lat: 23.8691, lng: 90.3676, kw: 'uttara north diabari' },
  { name: 'Uttara House Building', sub: 'Sector 7, Uttara, Dhaka', lat: 23.8744, lng: 90.4002, kw: 'uttara house building' },
  { name: 'Hazrat Shahjalal International Airport', sub: 'Airport Road, Dhaka', lat: 23.8433, lng: 90.3978, kw: 'airport dhaka dac' },
  { name: 'Bashundhara R/A Main Gate', sub: 'Bashundhara, Dhaka', lat: 23.8135, lng: 90.4252, kw: 'bashundhara jamuna future park' },
  { name: 'Gulshan 2 Circle', sub: 'Gulshan 2, Dhaka', lat: 23.7946, lng: 90.4143, kw: 'gulshan 2' },
  { name: 'Dhanmondi 27', sub: 'Dhanmondi, Dhaka', lat: 23.7512, lng: 90.3712, kw: 'dhanmondi 27' },
  { name: 'Mohammadpur Bus Stand', sub: 'Mohammadpur, Dhaka', lat: 23.7604, lng: 90.3623, kw: 'mohammadpur' },
  { name: 'Komolapur Railway Station', sub: 'Komolapur, Dhaka', lat: 23.7314, lng: 90.4262, kw: 'komolapur' },
  { name: 'Mymensingh Town', sub: 'Mymensingh Division', lat: 24.7471, lng: 90.4203, kw: 'mymensingh meymensingh' },
  { name: 'Sylhet Ambarkhana', sub: 'Sylhet Division', lat: 24.8949, lng: 91.8687, kw: 'sylhet' },
  { name: 'Kushtia NS Road', sub: 'Kushtia, Khulna', lat: 23.9013, lng: 89.1204, kw: 'kushtia kustia' },
  { name: 'Chattogram GEC Circle', sub: 'Chattogram Division', lat: 22.3569, lng: 91.8325, kw: 'chattogram chittagong' },
  { name: 'Gazipur Chowrasta', sub: 'Gazipur', lat: 23.9905, lng: 90.3820, kw: 'gazipur' },
  { name: 'Narayanganj Chashara', sub: 'Narayanganj', lat: 23.6238, lng: 90.5000, kw: 'narayanganj' }
];

(async () => {
  try {
    await pool.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_key;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS vehicle_key VARCHAR(20) DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS bkash_number VARCHAR(20);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS nagad_number VARCHAR(20);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(120);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by_id INT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_bonus_paid BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_target_trips INT DEFAULT 15;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_bonus_amount NUMERIC(10,2) DEFAULT 500;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_deadline TIMESTAMP;
      CREATE UNIQUE INDEX IF NOT EXISTS users_phone_role_vkey_idx ON users (phone, role, vehicle_key);

      ALTER TABLE driver_profiles DROP CONSTRAINT IF EXISTS driver_profiles_vehicle_type_check;
      ALTER TABLE driver_profiles ADD CONSTRAINT driver_profiles_vehicle_type_check CHECK (vehicle_type IN ('BIKE', 'CNG', 'CAR', 'XL', 'TRUCK'));
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS docs_json JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20) DEFAULT 'PENDING';
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS allow_go BOOLEAN DEFAULT TRUE;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS allow_premium BOOLEAN DEFAULT FALSE;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS allow_xl BOOLEAN DEFAULT FALSE;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS qr_photo TEXT;

      ALTER TABLE rides DROP CONSTRAINT IF EXISTS rides_payment_method_check;
      ALTER TABLE rides ADD CONSTRAINT rides_payment_method_check CHECK (payment_method IN ('CASH', 'BANGLA_QR', 'BKASH', 'NAGAD', 'CARD'));
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS ride_type VARCHAR(20) DEFAULT 'RIDE';
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS meta_json JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS ride_pin VARCHAR(10);
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS surge_multiplier NUMERIC(4,2) DEFAULT 1.00;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS surge_label VARCHAR(100);
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS ride_scope VARCHAR(20) DEFAULT 'LOCAL';
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS driver_arrived_at TIMESTAMP;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS waiting_minutes NUMERIC(6,2) DEFAULT 0;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS waiting_charge NUMERIC(10,2) DEFAULT 0;

      ALTER TABLE rider_promos ADD COLUMN IF NOT EXISTS district_name VARCHAR(60) DEFAULT 'ALL';
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS district_name VARCHAR(60) DEFAULT 'ALL';
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS min_trip_fare NUMERIC(10,2) DEFAULT 0;
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS duration_days INT DEFAULT 1;
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS auto_repeat BOOLEAN DEFAULT FALSE;
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS cycle_number INT DEFAULT 1;

      CREATE TABLE IF NOT EXISTS driver_quest_progress (
        id SERIAL PRIMARY KEY,
        quest_id INT REFERENCES driver_quests(id) ON DELETE CASCADE,
        driver_id INT REFERENCES users(id) ON DELETE CASCADE,
        cycle_number INT DEFAULT 1,
        completed_trips INT DEFAULT 0,
        is_claimed BOOLEAN DEFAULT FALSE,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (quest_id, driver_id, cycle_number)
      );
      ALTER TABLE driver_quest_progress ADD COLUMN IF NOT EXISTS cycle_number INT DEFAULT 1;
      ALTER TABLE driver_quest_progress DROP CONSTRAINT IF EXISTS driver_quest_progress_quest_id_driver_id_key;
      CREATE UNIQUE INDEX IF NOT EXISTS dqp_quest_driver_cycle_idx ON driver_quest_progress (quest_id, driver_id, cycle_number);

      CREATE TABLE IF NOT EXISTS promo_usages (
        id SERIAL PRIMARY KEY, promo_id INT REFERENCES rider_promos(id) ON DELETE CASCADE,
        user_id INT REFERENCES users(id) ON DELETE CASCADE, ride_id INT REFERENCES rides(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE (promo_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS district_zones (
        id SERIAL PRIMARY KEY, country VARCHAR(60) DEFAULT 'Bangladesh', division VARCHAR(60),
        name_bn VARCHAR(60), name_en VARCHAR(60), center_desc TEXT,
        center_lat DOUBLE PRECISION, center_lng DOUBLE PRECISION, tier VARCHAR(60),
        radius_km NUMERIC(5,2), polygon_json JSONB DEFAULT '[]'::jsonb, coverage TEXT, is_active BOOLEAN DEFAULT TRUE
      );
      ALTER TABLE district_zones ADD COLUMN IF NOT EXISTS polygon_json JSONB DEFAULT '[]'::jsonb;
    `);

    const countRes = await pool.query('SELECT COUNT(*) FROM district_zones');
    if (Number(countRes.rows[0].count) === 0) {
      for (const d of DISTRICTS_64) {
        await pool.query(
          `INSERT INTO district_zones (country, division, name_bn, name_en, center_desc, center_lat, center_lng, tier, radius_km, coverage) VALUES ('Bangladesh',$1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [d.division, d.name_bn, d.name_en, d.center_desc, d.lat, d.lng, d.tier, d.radius_km, d.coverage]
        );
      }
    }
  } catch (e) {
    console.error('Migration note:', e.message);
  }
})();

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

function getBDHHMM() {
  return new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(11, 16);
}
function isTimeInRange(nowHHMM, start, end) {
  if (!start || !end) return true;
  return start <= end ? nowHHMM >= start && nowHHMM <= end : nowHHMM >= start || nowHHMM <= end;
}

async function getSettingsMap() {
  const res = await pool.query('SELECT key, value FROM app_settings');
  const map = {};
  res.rows.forEach((r) => {
    map[r.key] = r.value;
  });
  try {
    map.required_docs = JSON.parse(map.required_docs_json || '{}');
  } catch {
    map.required_docs = DEFAULT_DOCS_CONFIG;
  }
  try {
    map.referrals_config = JSON.parse(map.referrals_config_json || '{}');
  } catch {
    map.referrals_config = DEFAULT_REFERRALS_CONFIG;
  }
  return map;
}

function isPointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][1],
      yi = polygon[i][0],
      xj = polygon[j][1],
      yj = polygon[j][0];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

async function detectTripScope(pLat, pLng, dLat, dLng) {
  const zones = (await pool.query('SELECT * FROM district_zones WHERE is_active = TRUE')).rows;
  if (!zones.length || !dLat || !dLng) return { scope: 'LOCAL', district: null };
  let nearest = zones[0],
    minDist = Infinity;
  for (const z of zones) {
    const d = haversineKm(pLat, pLng, z.center_lat, z.center_lng);
    if (d < minDist) {
      minDist = d;
      nearest = z;
    }
  }
  const poly = Array.isArray(nearest.polygon_json) ? nearest.polygon_json : [];
  const isInside =
    poly.length >= 3
      ? isPointInPolygon([dLat, dLng], poly)
      : haversineKm(dLat, dLng, nearest.center_lat, nearest.center_lng) <= Number(nearest.radius_km);
  return { scope: isInside ? 'LOCAL' : 'INTERCITY', district: nearest };
}

async function computeSurgeAt(lat, lng) {
  const now = getBDHHMM();
  let mult = 1.0,
    label = null;
  for (const pk of (await pool.query('SELECT * FROM peak_hours WHERE is_active = TRUE')).rows) {
    if (isTimeInRange(now, pk.start_time, pk.end_time) && Number(pk.multiplier) > mult) {
      mult = Number(pk.multiplier);
      label = `${pk.title} (${mult}x)`;
    }
  }
  for (const z of (await pool.query('SELECT * FROM surge_zones WHERE is_active = TRUE')).rows) {
    if (!isTimeInRange(now, z.start_time, z.end_time)) continue;
    const dist = haversineKm(lat, lng, z.center_lat, z.center_lng);
    if (dist <= Number(z.radius_1_km) && Number(z.mult_1) > mult) {
      mult = Number(z.mult_1);
      label = `${z.name} (${mult}x)`;
    } else if (dist <= Number(z.radius_2_km) && Number(z.mult_2) > mult) {
      mult = Number(z.mult_2);
      label = `${z.name} (${mult}x)`;
    }
  }
  return { multiplier: Number(mult.toFixed(2)), label };
}

function normalizePhoneCandidates(rawPhone, dialCode = '+880') {
  const clean = String(rawPhone || '').replace(/[\s-]/g, '');
  const list = new Set([clean]);
  if (clean.startsWith('+')) {
    list.add(clean.replace(/^\+880/, '0'));
    list.add(clean.replace(/^\+880/, ''));
  } else {
    const noZero = clean.replace(/^0+/, '');
    list.add(`${dialCode}${noZero}`);
    list.add(`0${noZero}`);
    list.add(noZero);
  }
  return Array.from(list);
}

// Helper: চেক করবে ড্রাইভারের কোনো রানিং ট্রিপ বা আনপেইড পেমেন্ট পপআপ বাকি আছে কিনা
async function driverHasActiveRide(driverId) {
  const r = await pool.query(
    `SELECT id FROM rides WHERE driver_id = $1 AND (status IN ('ACCEPTED','ARRIVED','STARTED') OR (status = 'COMPLETED' AND payment_status = 'PENDING')) LIMIT 1`,
    [driverId]
  );
  return r.rows.length > 0;
}

// Helper: যদি কোনো কোয়েস্টে auto_repeat চালু থাকে এবং মেয়াদ শেষ হয়, তবে নির্দিষ্ট duration_days পর রিনিউ করবে
async function syncAutoRepeatQuests() {
  try {
    const expiredRepeats = (
      await pool.query(`SELECT * FROM driver_quests WHERE is_active = TRUE AND auto_repeat = TRUE AND end_time < NOW()`)
    ).rows;
    for (const q of expiredRepeats) {
      const days = Math.max(1, Number(q.duration_days || 1));
      await pool.query(
        `UPDATE driver_quests SET start_time = NOW(), end_time = NOW() + ($1 || ' days')::INTERVAL, cycle_number = COALESCE(cycle_number, 1) + 1 WHERE id = $2`,
        [String(days), q.id]
      );
    }
  } catch {}
}

// Helper: ফুল রাইড ডিটেইলস (ড্রাইভারের bKash, Nagad, QR সহ) ফেচ করা
async function getFullRideById(rideId) {
  const res = await pool.query(
    `SELECT r.*,
            ru.name AS rider_name, ru.phone AS rider_phone,
            du.name AS driver_name, du.phone AS driver_phone, du.avatar_url AS driver_avatar,
            du.bkash_number AS driver_bkash, du.nagad_number AS driver_nagad,
            dp.plate_number, dp.vehicle_model, dp.rating AS driver_rating, dp.qr_photo AS driver_qr,
            (SELECT COUNT(*) FROM rides WHERE driver_id = r.driver_id AND status = 'COMPLETED') AS driver_trips
     FROM rides r
     LEFT JOIN users ru ON r.rider_id = ru.id
     LEFT JOIN users du ON r.driver_id = du.id
     LEFT JOIN driver_profiles dp ON r.driver_id = dp.user_id
     WHERE r.id = $1`,
    [rideId]
  );
  return res.rows[0] || null;
}

function auth(roles = []) {
  return async (req, res, next) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Token missing' });
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (roles.length && !roles.includes(decoded.role)) return res.status(403).json({ error: 'Access denied' });
      const uRes = await pool.query('SELECT is_active FROM users WHERE id = $1', [decoded.id]);
      if (!uRes.rows.length || !uRes.rows[0].is_active) return res.status(403).json({ error: 'Account suspended' });
      req.user = decoded;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid token' });
    }
  };
}

app.get('/', (req, res) => res.json({ status: 'Zoddir Enterprise Platform Running', time: new Date() }));
app.get('/api/settings/public', async (req, res) => res.json(await getSettingsMap()));

// বিল্ট-ইন রিংটোন WAV
app.get('/api/ringtone.wav', (req, res) => {
  const sr = 16000,
    totalSamples = Math.floor(sr * 1.1),
    buf = Buffer.alloc(44 + totalSamples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + totalSamples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(totalSamples * 2, 40);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    let s = 0;
    if (t < 0.18) s = (Math.sin(2 * Math.PI * 880 * t) + 0.5 * Math.sin(2 * Math.PI * 1760 * t)) * Math.exp(-t * 6);
    else if (t < 0.36) {
      const lt = t - 0.18;
      s = (Math.sin(2 * Math.PI * 1108.73 * lt) + 0.5 * Math.sin(2 * Math.PI * 2217.46 * lt)) * Math.exp(-lt * 6);
    } else if (t < 0.9) {
      const lt = t - 0.36;
      s = (Math.sin(2 * Math.PI * 1318.51 * lt) + 0.5 * Math.sin(2 * Math.PI * 2637.02 * lt)) * Math.exp(-lt * 3.5);
    }
    buf.writeInt16LE(Math.max(-1, Math.min(1, s * 0.98)) * 32767, 44 + i * 2);
  }
  res.setHeader('Content-Type', 'audio/wav');
  res.send(buf);
});

app.get('/api/surge/active', async (req, res) => {
  const now = getBDHHMM();
  const zones = (await pool.query('SELECT * FROM surge_zones WHERE is_active = TRUE')).rows.filter((z) => isTimeInRange(now, z.start_time, z.end_time));
  const peaks = (await pool.query('SELECT * FROM peak_hours WHERE is_active = TRUE')).rows.filter((p) => isTimeInRange(now, p.start_time, p.end_time));
  res.json({ zones, peak_hours: peaks, peak_hour: peaks[0] || null });
});

app.get('/api/places/search', async (req, res) => {
  const q = String(req.query.q || '').trim(),
    lat = Number(req.query.lat || 23.8103),
    lng = Number(req.query.lng || 90.4125);
  if (q.length < 2) return res.json({ places: [] });
  const low = q.toLowerCase(),
    results = [];
  BD_PLACES.forEach((p) => {
    if (p.name.toLowerCase().includes(low) || p.kw.includes(low) || p.sub.toLowerCase().includes(low))
      results.push({ name: p.name, subtitle: p.sub, lat: p.lat, lng: p.lng });
  });
  DISTRICTS_64.forEach((d) => {
    if (d.name_en.toLowerCase().includes(low) || d.name_bn.includes(q))
      results.push({ name: `${d.name_en} (${d.name_bn})`, subtitle: `${d.center_desc}, ${d.division}`, lat: d.lat, lng: d.lng });
  });
  const [phRes, nomRes] = await Promise.allSettled([
    axios.get(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lat=${lat}&lon=${lng}&lang=en`, { timeout: 2200 }),
    axios.get(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&countrycodes=bd&format=json&limit=6`, {
      headers: { 'User-Agent': 'ZoddirRideApp/2.0' },
      timeout: 2200
    })
  ]);
  if (phRes.status === 'fulfilled')
    (phRes.value.data?.features || []).forEach((f) => {
      const p = f.properties || {},
        [lon, la] = f.geometry.coordinates;
      if (la >= 20.5 && la <= 26.7 && lon >= 88.0 && lon <= 92.7)
        results.push({
          name: p.name || p.street || p.city || q,
          subtitle: [p.street, p.district, p.city, p.state].filter(Boolean).join(', ') || 'Bangladesh',
          lat: la,
          lng: lon
        });
    });
  if (nomRes.status === 'fulfilled' && Array.isArray(nomRes.value.data))
    nomRes.value.data.forEach((item) =>
      results.push({
        name: item.name || item.display_name.split(',')[0],
        subtitle: item.display_name.split(',').slice(0, 3).join(', '),
        lat: Number(item.lat),
        lng: Number(item.lon)
      })
    );
  const seen = new Set();
  res.json({
    places: results
      .filter((r) => {
        const k = `${String(r.name).toLowerCase()}_${Number(r.lat).toFixed(2)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 10)
  });
});

// লাইভ মুভমেন্টের সাথে সাথে বর্তমান পজিশন থেকে ডেস্টিনেশন পর্যন্ত ব্ল্যাক হাইলাইট রুট আপডেট API
app.get('/api/rides/live-route', async (req, res) => {
  const fromLat = Number(req.query.from_lat),
    fromLng = Number(req.query.from_lng),
    toLat = Number(req.query.to_lat),
    toLng = Number(req.query.to_lng);
  if (!fromLat || !fromLng || !toLat || !toLng) return res.json({ route_coords: [] });
  try {
    const osrm = await axios.get(
      `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`,
      { timeout: 3500 }
    );
    if (osrm.data.routes?.length) {
      const r = osrm.data.routes[0];
      return res.json({
        route_coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        distance_km: Number((r.distance / 1000).toFixed(2)),
        duration_min: Math.max(1, Math.round(r.duration / 60))
      });
    }
  } catch {}
  res.json({
    route_coords: [
      [fromLat, fromLng],
      [toLat, toLng]
    ],
    distance_km: Number(haversineKm(fromLat, fromLng, toLat, toLng).toFixed(2)),
    duration_min: Math.max(1, Math.round(haversineKm(fromLat, fromLng, toLat, toLng) * 3))
  });
});

app.post('/api/auth/register', async (req, res) => {
  const { name, phone, email, password, role, vehicle_type, vehicle_model, plate_number, license_number, referral_phone } = req.body;
  const userRole = role || 'RIDER',
    vKey = userRole === 'DRIVER' ? (vehicle_type || 'BIKE').toUpperCase() : '',
    cleanPhone = String(phone || '').replace(/[\s-]/g, '');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hash = await bcrypt.hash(password, 10),
      cfg = await getSettingsMap();
    const refCfg = cfg.referrals_config || DEFAULT_REFERRALS_CONFIG;
    const catCfg = refCfg[vKey] || refCfg['BIKE'] || { bonus: 500, target_trips: 15, days_limit: 30 };
    let refById = null;
    if (userRole === 'DRIVER' && referral_phone) {
      const refRes = await client.query(
        "SELECT id FROM users WHERE phone = ANY($1) AND role = 'DRIVER' AND vehicle_key = $2 AND phone != ANY($3) LIMIT 1",
        [normalizePhoneCandidates(referral_phone), vKey, normalizePhoneCandidates(cleanPhone)]
      );
      if (refRes.rows.length) refById = refRes.rows[0].id;
    }
    const user = (
      await client.query(
        `INSERT INTO users (name, phone, email, password_hash, role, vehicle_key, referred_by_id, referral_target_trips, referral_bonus_amount, referral_deadline) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW()+($10||' days')::INTERVAL) RETURNING id, name, phone, email, gender, role, vehicle_key, is_active, avatar_url, bkash_number, nagad_number, referred_by_id`,
        [
          name,
          cleanPhone,
          email ? email.trim().toLowerCase() : null,
          hash,
          userRole,
          vKey,
          refById,
          Number(catCfg.target_trips || 15),
          Number(catCfg.bonus || 500),
          String(catCfg.days_limit || 30)
        ]
      )
    ).rows[0];
    await client.query('INSERT INTO wallets (user_id) VALUES ($1)', [user.id]);
    let driverProfile = null;
    if (userRole === 'DRIVER')
      driverProfile = (
        await client.query(
          `INSERT INTO driver_profiles (user_id, vehicle_type, vehicle_model, plate_number, license_number, is_approved, verification_status, allow_go, allow_premium, allow_xl) VALUES ($1,$2,$3,$4,$5,FALSE,'PENDING',$6,FALSE,$7) RETURNING *`,
          [user.id, vKey, vehicle_model || '', plate_number || '', license_number || '', vKey === 'CAR', vKey === 'XL']
        )
      ).rows[0];
    await client.query('COMMIT');
    res.json({
      user: { ...user, driverProfile },
      token: jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '90d' })
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { phone, dial_code, password, role, vehicle_type } = req.body;
  try {
    let q = 'SELECT * FROM users WHERE phone = ANY($1)';
    const params = [normalizePhoneCandidates(phone, dial_code || '+880')];
    if (role) {
      q += ' AND role = $2';
      params.push(role);
    }
    if (role === 'DRIVER' && vehicle_type) {
      q += ' AND vehicle_key = $3';
      params.push(vehicle_type.toUpperCase());
    }
    const result = await pool.query(q, params);
    if (!result.rows.length) return res.status(401).json({ error: 'Account not found' });
    if (role === 'DRIVER' && !vehicle_type && result.rows.length > 1) {
      const validRows = [];
      for (const r of result.rows) if (await bcrypt.compare(password, r.password_hash)) validRows.push(r.vehicle_key);
      if (!validRows.length) return res.status(401).json({ error: 'Invalid password' });
      return res.json({ choose_vehicle: true, vehicles: validRows });
    }
    const user = result.rows[0];
    if (!(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
    if (!user.is_active) return res.status(403).json({ error: 'Account suspended' });
    let driverProfile = null;
    if (user.role === 'DRIVER')
      driverProfile = (await pool.query('SELECT * FROM driver_profiles WHERE user_id = $1', [user.id])).rows[0] || null;
    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        gender: user.gender,
        role: user.role,
        is_active: user.is_active,
        avatar_url: user.avatar_url,
        bkash_number: user.bkash_number,
        nagad_number: user.nagad_number,
        driverProfile
      },
      token: jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '90d' })
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(),
    role = req.body.role || 'RIDER';
  const uRes = await pool.query('SELECT id, name FROM users WHERE LOWER(email) = $1 AND role = $2', [email, role]);
  if (!uRes.rows.length) return res.status(404).json({ error: 'Email not found' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await pool.query("INSERT INTO password_resets (email, role, code, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL '2 hours')", [
    email,
    role,
    code
  ]);
  let emailSent = false;
  if (process.env.MJ_APIKEY_PUBLIC && process.env.MJ_APIKEY_PRIVATE && process.env.SENDER_EMAIL) {
    try {
      const htmlBody = `<div style="font-family:sans-serif;padding:24px;background:#0F172A;color:#fff;border-radius:14px;"><h2 style="color:#00D2B8;margin:0 0 10px 0;">Zoddir Password Reset</h2><p>Hi ${uRes.rows[0].name}, your 6-digit verification code is:</p><h1 style="color:#A3E635;letter-spacing:6px;font-size:34px;margin:14px 0;">${code}</h1><p style="color:#94a3b8;font-size:12px;">Valid for 2 hours. Do not share this code.</p></div>`;
      const mjAuth = Buffer.from(process.env.MJ_APIKEY_PUBLIC + ':' + process.env.MJ_APIKEY_PRIVATE).toString('base64');
      await axios.post(
        'https://api.mailjet.com/v3.1/send',
        {
          Messages: [
            {
              From: { Email: process.env.SENDER_EMAIL, Name: 'Zoddir' },
              To: [{ Email: email, Name: uRes.rows[0].name }],
              Subject: 'Zoddir Password Reset Code',
              TextPart: `Hi, your Zoddir 6-digit password reset code is: ${code}. Valid for 2 hours.`,
              HTMLPart: htmlBody
            }
          ]
        },
        { headers: { Authorization: 'Basic ' + mjAuth } }
      );
      emailSent = true;
    } catch {}
  }
  res.json({
    sent: true,
    email_sent: emailSent,
    message: emailSent ? 'Code sent to your email (Check Inbox/Spam, valid 2 hrs)' : 'Code generated (valid 2 hrs)',
    test_code: emailSent ? undefined : code
  });
});

app.post('/api/auth/reset-password', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(),
    role = req.body.role || 'RIDER';
  const r = await pool.query(
    'SELECT * FROM password_resets WHERE email = $1 AND role = $2 AND code = $3 AND expires_at > NOW() ORDER BY id DESC LIMIT 1',
    [email, role, String(req.body.code)]
  );
  if (!r.rows.length) return res.status(400).json({ error: 'Invalid or expired code' });
  await pool.query('UPDATE users SET password_hash = $1 WHERE LOWER(email) = $2 AND role = $3', [
    await bcrypt.hash(req.body.new_password, 10),
    email,
    role
  ]);
  await pool.query('DELETE FROM password_resets WHERE email = $1 AND role = $2', [email, role]);
  res.json({ success: true });
});

app.put('/api/auth/profile', auth(['RIDER', 'DRIVER', 'ADMIN']), async (req, res) => {
  const { name, phone, email, gender, avatar_url, bkash_number, nagad_number } = req.body;
  res.json({
    user: (
      await pool.query(
        `UPDATE users SET name = COALESCE($1, name), phone = COALESCE($2, phone), email = COALESCE($3, email), gender = COALESCE($4, gender), avatar_url = COALESCE($5, avatar_url), bkash_number = COALESCE($6, bkash_number), nagad_number = COALESCE($7, nagad_number) WHERE id = $8 RETURNING id, name, phone, email, gender, role, is_active, avatar_url, bkash_number, nagad_number`,
        [name || null, phone || null, email ?? null, gender ?? null, avatar_url || null, bkash_number ?? null, nagad_number ?? null, req.user.id]
      )
    ).rows[0]
  });
});

app.post('/api/auth/change-password', auth(['RIDER', 'DRIVER', 'ADMIN']), async (req, res) => {
  const resU = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(req.body.old_password, resU.rows[0].password_hash))) return res.status(400).json({ error: 'Wrong password' });
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(req.body.new_password, 10), req.user.id]);
  res.json({ success: true });
});

app.get('/api/drivers/nearby', async (req, res) => {
  const { lat, lng, vehicle_type } = req.query;
  if (!lat || !lng) return res.json({ drivers: [] });
  try {
    const cfg = await getSettingsMap(),
      radius = Number(cfg.driver_view_radius_km || 5),
      vt = (vehicle_type || '').toUpperCase();
    let types = ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL'];
    if (vt === 'BIKE' || vt === 'BIKE_IC') types = ['BIKE'];
    else if (vt === 'CNG' || vt === 'CNG_IC') types = ['CNG'];
    else if (vt === 'CAR') types = ['CAR'];
    else if (vt === 'PREMIUM') types = ['PREMIUM'];
    else if (vt === 'CAR_IC') types = ['CAR', 'PREMIUM'];
    else if (vt === 'XL' || vt === 'XL_IC') types = ['XL'];
    const all = [];
    for (const t of types)
      for (const item of await redis.georadius(`drivers:online:${t}`, Number(lng), Number(lat), radius, 'km', 'WITHCOORD'))
        all.push({ id: item[0], vehicle_type: t, lng: Number(item[1][0]), lat: Number(item[1][1]) });
    res.json({ drivers: all, radius_km: radius });
  } catch {
    res.json({ drivers: [] });
  }
});

app.get('/api/driver/profile', auth(['DRIVER']), async (req, res) => {
  const u = (
    await pool.query(
      'SELECT id, name, phone, email, gender, role, is_active, avatar_url, bkash_number, nagad_number, referred_by_id, referral_target_trips, referral_bonus_amount, referral_deadline, referral_bonus_paid FROM users WHERE id = $1',
      [req.user.id]
    )
  ).rows[0];
  res.json({ user: { ...u, driverProfile: (await pool.query('SELECT * FROM driver_profiles WHERE user_id = $1', [req.user.id])).rows[0] || null } });
});

app.get('/api/driver/referral-status', auth(['DRIVER']), async (req, res) => {
  const cfg = await getSettingsMap();
  const referred = (
    await pool.query(
      `SELECT u.id, u.name, u.phone, u.vehicle_key, u.referral_bonus_paid, u.referral_target_trips, u.referral_bonus_amount, (SELECT COUNT(*) FROM rides WHERE driver_id = u.id AND status = 'COMPLETED') AS completed_trips FROM users u WHERE u.referred_by_id = $1 ORDER BY u.id DESC`,
      [req.user.id]
    )
  ).rows;
  res.json({ config: cfg.referrals_config, referred_drivers: referred });
});

app.put('/api/driver/profile', auth(['DRIVER']), async (req, res) => {
  const { name, phone, avatar_url, bkash_number, nagad_number, vehicle_type, vehicle_model, plate_number, license_number, docs_json, qr_photo } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const uRes = await client.query(
      `UPDATE users SET name = COALESCE($1, name), phone = COALESCE($2, phone), avatar_url = COALESCE($3, avatar_url), bkash_number = COALESCE($4, bkash_number), nagad_number = COALESCE($5, nagad_number) WHERE id = $6 RETURNING id, name, phone, email, gender, role, is_active, avatar_url, bkash_number, nagad_number`,
      [name || null, phone || null, avatar_url || null, bkash_number ?? null, nagad_number ?? null, req.user.id]
    );
    const hasNewDocs = !!(docs_json && Object.keys(docs_json).length > 0);
    const dpRes = await client.query(
      `UPDATE driver_profiles SET vehicle_type = COALESCE($1, vehicle_type), vehicle_model = COALESCE($2, vehicle_model), plate_number = COALESCE($3, plate_number), license_number = COALESCE($4, license_number), docs_json = COALESCE(docs_json, '{}'::jsonb) || COALESCE($5::jsonb, '{}'::jsonb), qr_photo = COALESCE($6, qr_photo), verification_status = CASE WHEN $7 THEN 'PENDING' ELSE verification_status END, is_approved = CASE WHEN $7 THEN FALSE ELSE is_approved END WHERE user_id = $8 RETURNING *`,
      [vehicle_type || null, vehicle_model ?? null, plate_number ?? null, license_number ?? null, docs_json ? JSON.stringify(docs_json) : null, qr_photo || null, hasNewDocs, req.user.id]
    );
    await client.query('COMMIT');
    res.json({ user: { ...uRes.rows[0], driverProfile: dpRes.rows[0] } });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

async function computeRouteAndEstimates({ pickup_lat, pickup_lng, drop_lat, drop_lng, stops = [], promo_code, ride_type, rental_hours, rider_id = null }) {
  const waypoints = [[pickup_lng, pickup_lat], ...(stops || []).slice(0, 5).map((s) => [s.lng, s.lat])];
  if (drop_lat && drop_lng) waypoints.push([drop_lng, drop_lat]);
  let distanceKm = 0;
  for (let i = 1; i < waypoints.length; i++) distanceKm += haversineKm(waypoints[i - 1][1], waypoints[i - 1][0], waypoints[i][1], waypoints[i][0]) * 1.25;
  let durationMin = Math.max(5, Math.round(distanceKm * 3)),
    routeCoords = waypoints.map(([lng, lat]) => [lat, lng]);
  if (waypoints.length >= 2) {
    try {
      const osrm = await axios.get(
        `https://router.project-osrm.org/route/v1/driving/${waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';')}?overview=full&geometries=geojson`,
        { timeout: 4500 }
      );
      if (osrm.data.routes?.length) {
        const r = osrm.data.routes[0];
        distanceKm = Number((r.distance / 1000).toFixed(2));
        durationMin = Math.max(1, Math.round(r.duration / 60));
        routeCoords = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      }
    } catch {}
  }
  const geoInfo = ride_type === 'RENTAL' ? { scope: 'LOCAL', district: null } : await detectTripScope(pickup_lat, pickup_lng, drop_lat, drop_lng);
  const surge = await computeSurgeAt(pickup_lat, pickup_lng);
  const ratesRes = await pool.query('SELECT * FROM vehicle_rates');
  let promo = null;
  if (promo_code) {
    let pQ = 'SELECT * FROM rider_promos WHERE code = $1 AND is_active = TRUE AND used_count < usage_limit AND (expires_at IS NULL OR expires_at > NOW())';
    const params = [promo_code.toUpperCase()];
    if (geoInfo.district?.name_en) {
      pQ += " AND (district_name = 'ALL' OR district_name ILIKE $2)";
      params.push(`%${geoInfo.district.name_en}%`);
    }
    const pRes = await pool.query(pQ, params);
    if (pRes.rows.length) {
      promo = pRes.rows[0];
      if (rider_id && (await pool.query('SELECT 1 FROM promo_usages WHERE promo_id = $1 AND user_id = $2', [promo.id, rider_id])).rows.length > 0) promo = null;
    }
  }
  const wantTypes = geoInfo.scope === 'INTERCITY' ? ['BIKE_IC', 'CNG_IC', 'CAR_IC', 'XL_IC'] : ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL'];
  const hrs = Number(rental_hours || 1);
  const estimates = ratesRes.rows
    .filter((r) => wantTypes.includes(r.vehicle_type))
    .map((rate) => {
      let baseSub =
        ride_type === 'RENTAL'
          ? Math.round((Number(rate.base_fare) * 3 + 15 * Number(rate.per_km_rate)) * hrs * 0.85)
          : Math.max(Number(rate.min_fare), Math.round(Number(rate.base_fare) + distanceKm * Number(rate.per_km_rate) + durationMin * Number(rate.per_min_rate)));
      const subtotal = Math.round(baseSub * surge.multiplier);
      let discount = 0;
      if (promo)
        discount =
          promo.discount_type === 'FIXED'
            ? Number(promo.discount_value)
            : Math.min(Number(promo.max_discount), Math.round((subtotal * Number(promo.discount_value)) / 100));
      return { vehicle_type: rate.vehicle_type, original_fare: subtotal, discount, estimated_fare: Math.max(0, subtotal - discount) };
    });
  return {
    distance_km: Number(distanceKm.toFixed(2)),
    duration_min: durationMin,
    route_coords: routeCoords,
    promo_valid: !!promo,
    promo_id: promo?.id || null,
    surge_multiplier: surge.multiplier,
    surge_label: surge.label,
    ride_scope: geoInfo.scope,
    active_district: geoInfo.district?.name_en || '',
    estimates
  };
}

app.post('/api/rides/estimate', async (req, res) => {
  try {
    res.json(await computeRouteAndEstimates(req.body));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function getRedisKeysForRideVehicle(vt) {
  if (vt === 'BIKE_IC') return ['drivers:online:BIKE'];
  if (vt === 'CNG_IC') return ['drivers:online:CNG'];
  if (vt === 'CAR_IC') return ['drivers:online:CAR', 'drivers:online:PREMIUM'];
  if (vt === 'XL_IC') return ['drivers:online:XL'];
  return [`drivers:online:${vt}`];
}

// শুধুমাত্র ফ্রি (যাদের কোনো অ্যাক্টিভ ট্রিপ বা আনপেইড পেমেন্ট নেই) ড্রাইভারদের কাছেই ট্রিপ অফার যাবে
async function broadcastRideToNextDrivers(ride) {
  const cfg = await getSettingsMap(),
    radius = Number(cfg.dispatch_radius_km || 5);
  const declined = await redis.smembers(`ride:declined:${ride.id}`),
    targetSet = new Set();
  for (const key of getRedisKeysForRideVehicle(ride.vehicle_type)) {
    for (const id of await redis.georadius(key, ride.pickup_lng, ride.pickup_lat, radius, 'km')) {
      if (!declined.includes(id)) targetSet.add(id);
    }
  }
  const busyRes = await pool.query(
    `SELECT DISTINCT driver_id FROM rides WHERE driver_id IS NOT NULL AND (status IN ('ACCEPTED','ARRIVED','STARTED') OR (status = 'COMPLETED' AND payment_status = 'PENDING'))`
  );
  const busyDrivers = new Set(busyRes.rows.map((r) => String(r.driver_id)));
  let sentCount = 0;
  targetSet.forEach((driverId) => {
    if (!busyDrivers.has(String(driverId))) {
      io.to(`driver_${driverId}`).emit('new_ride_request', ride);
      sentCount++;
    }
  });
  return sentCount;
}

app.post('/api/rides/request', auth(['RIDER']), async (req, res) => {
  const { vehicle_type, pickup_lat, pickup_lng, pickup_address, drop_lat, drop_lng, drop_address, estimated_fare, payment_method, promo_code, ride_type, meta_json, ride_scope } = req.body;
  try {
    const existing = await pool.query(
      `SELECT id FROM rides WHERE rider_id = $1 AND (status IN ('SEARCHING','ACCEPTED','ARRIVED','STARTED') OR (status = 'COMPLETED' AND payment_status = 'PENDING')) LIMIT 1`,
      [req.user.id]
    );
    if (existing.rows.length) {
      return res.status(400).json({ error: 'Complete your current trip or payment confirmation first' });
    }
    const pm = (payment_method || 'CASH').toUpperCase();
    let validPromo = null,
      validPromoId = null;
    if (promo_code) {
      const pRes = await pool.query('SELECT id, code FROM rider_promos WHERE code = $1 AND is_active = TRUE AND used_count < usage_limit AND (expires_at IS NULL OR expires_at > NOW())', [
        promo_code.toUpperCase()
      ]);
      if (pRes.rows.length > 0 && (await pool.query('SELECT 1 FROM promo_usages WHERE promo_id = $1 AND user_id = $2', [pRes.rows[0].id, req.user.id])).rows.length === 0) {
        validPromo = pRes.rows[0].code;
        validPromoId = pRes.rows[0].id;
      }
    }
    const surge = await computeSurgeAt(pickup_lat, pickup_lng),
      scope = ride_scope || (String(vehicle_type).endsWith('_IC') ? 'INTERCITY' : 'LOCAL'),
      ridePin = String(Math.floor(1000 + Math.random() * 9000));
    const ride = (
      await pool.query(
        `INSERT INTO rides (rider_id, vehicle_type, pickup_lat, pickup_lng, pickup_address, drop_lat, drop_lng, drop_address, estimated_fare, payment_method, promo_code, ride_type, meta_json, ride_pin, surge_multiplier, surge_label, ride_scope) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
        [
          req.user.id,
          vehicle_type,
          pickup_lat,
          pickup_lng,
          pickup_address || 'Pickup',
          drop_lat || pickup_lat,
          drop_lng || pickup_lng,
          drop_address || 'Destination',
          estimated_fare || 0,
          pm,
          validPromo,
          ride_type || 'RIDE',
          JSON.stringify(meta_json || {}),
          ridePin,
          surge.multiplier,
          surge.label,
          scope
        ]
      )
    ).rows[0];
    if (validPromoId) await pool.query('INSERT INTO promo_usages (promo_id, user_id, ride_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [validPromoId, req.user.id, ride.id]);
    res.json({ ride, notified_drivers: await broadcastRideToNextDrivers(ride) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/rides/:id/edit-route', auth(['RIDER']), async (req, res) => {
  const { drop_lat, drop_lng, drop_address, stops = [], pickup_address } = req.body;
  try {
    const rRes = await pool.query("SELECT * FROM rides WHERE id = $1 AND rider_id = $2 AND status IN ('ACCEPTED','ARRIVED','STARTED')", [req.params.id, req.user.id]);
    if (!rRes.rows.length) return res.status(400).json({ error: 'Ride not in progress' });
    const currentRide = rRes.rows[0];
    const estResult = await computeRouteAndEstimates({
      pickup_lat: currentRide.pickup_lat,
      pickup_lng: currentRide.pickup_lng,
      drop_lat,
      drop_lng,
      stops,
      promo_code: currentRide.promo_code,
      ride_type: currentRide.ride_type,
      rider_id: req.user.id
    });
    let targetVt = currentRide.vehicle_type;
    if (estResult.ride_scope === 'INTERCITY') {
      if (targetVt === 'BIKE') targetVt = 'BIKE_IC';
      else if (targetVt === 'CNG') targetVt = 'CNG_IC';
      else if (targetVt === 'CAR' || targetVt === 'PREMIUM') targetVt = 'CAR_IC';
      else if (targetVt === 'XL') targetVt = 'XL_IC';
    } else targetVt = targetVt.replace('_IC', '');
    const chosen = estResult.estimates.find((e) => e.vehicle_type === targetVt) || estResult.estimates[0];
    const newFare = chosen ? chosen.estimated_fare : currentRide.estimated_fare;
    const updated = (
      await pool.query(
        `UPDATE rides SET drop_lat=$1, drop_lng=$2, drop_address=$3, pickup_address=COALESCE($4,pickup_address), estimated_fare=$5, meta_json=$6, ride_scope=$7, vehicle_type=$8 WHERE id=$9 RETURNING *`,
        [drop_lat, drop_lng, drop_address, pickup_address || null, newFare, JSON.stringify({ ...(currentRide.meta_json || {}), stops }), estResult.ride_scope, targetVt, currentRide.id]
      )
    ).rows[0];
    if (updated.driver_id) io.to(`driver_${updated.driver_id}`).emit('ride_route_updated', { ride: updated, route_coords: estResult.route_coords, stops, new_fare: newFare });
    io.to(`rider_${updated.rider_id}`).emit('ride_route_updated', { ride: updated, route_coords: estResult.route_coords, stops, new_fare: newFare });
    res.json({ ride: updated, route_coords: estResult.route_coords, new_fare: newFare });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rides/:id/retry', auth(['RIDER']), async (req, res) => {
  await redis.del(`ride:declined:${req.params.id}`);
  const rRes = await pool.query("UPDATE rides SET status = 'SEARCHING', created_at = NOW() WHERE id = $1 AND rider_id = $2 RETURNING *", [req.params.id, req.user.id]);
  if (!rRes.rows.length) return res.status(404).json({ error: 'Not found' });
  res.json({ ride: rRes.rows[0], notified_drivers: await broadcastRideToNextDrivers(rRes.rows[0]) });
});

app.post('/api/rides/:id/decline', auth(['DRIVER']), async (req, res) => {
  await redis.sadd(`ride:declined:${req.params.id}`, req.user.id.toString());
  await redis.expire(`ride:declined:${req.params.id}`, 3600);
  const rRes = await pool.query("SELECT * FROM rides WHERE id = $1 AND status = 'SEARCHING'", [req.params.id]);
  if (rRes.rows.length) await broadcastRideToNextDrivers(rRes.rows[0]);
  res.json({ declined: true });
});

// ড্রাইভার অ্যাক্টিভ ট্রিপে থাকলে নতুন রাইড লিস্ট খালি দেখাবে
app.get('/api/rides/available', auth(['DRIVER']), async (req, res) => {
  try {
    if (await driverHasActiveRide(req.user.id)) return res.json({ rides: [] });
    const prof = (
      await pool.query('SELECT vehicle_type, is_approved, is_online, allow_go, allow_premium, allow_xl FROM driver_profiles WHERE user_id = $1', [req.user.id])
    ).rows[0];
    if (!prof || !prof.is_approved || !prof.is_online) return res.json({ rides: [] });
    const allowedTypes = [];
    if (prof.vehicle_type === 'BIKE') allowedTypes.push('BIKE', 'BIKE_IC');
    if (prof.vehicle_type === 'CNG') allowedTypes.push('CNG', 'CNG_IC');
    if (prof.vehicle_type === 'CAR' || prof.vehicle_type === 'XL') {
      if (prof.allow_go) allowedTypes.push('CAR', 'CAR_IC');
      if (prof.allow_premium) allowedTypes.push('PREMIUM', 'CAR_IC');
      if (prof.allow_xl || prof.vehicle_type === 'XL') allowedTypes.push('XL', 'XL_IC');
    }
    if (!allowedTypes.length) allowedTypes.push(prof.vehicle_type);
    const rides = await pool.query(
      `SELECT r.*, u.name AS rider_name, u.phone AS rider_phone FROM rides r JOIN users u ON r.rider_id = u.id WHERE r.status = 'SEARCHING' AND r.vehicle_type = ANY($1) ORDER BY r.created_at DESC LIMIT 10`,
      [allowedTypes]
    );
    const cfg = await getSettingsMap(),
      maxRadius = Number(cfg.dispatch_radius_km || 5),
      dLat = Number(req.query.lat || 0),
      dLng = Number(req.query.lng || 0);
    const filtered = [];
    for (const r of rides.rows) {
      if (await redis.sismember(`ride:declined:${r.id}`, req.user.id.toString())) continue;
      if (dLat && dLng && haversineKm(dLat, dLng, r.pickup_lat, r.pickup_lng) > maxRadius) continue;
      filtered.push(r);
    }
    res.json({ rides: filtered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/rides/history', auth(['RIDER', 'DRIVER']), async (req, res) => {
  const col = req.user.role === 'RIDER' ? 'r.rider_id' : 'r.driver_id';
  res.json({
    rides: (
      await pool.query(
        `SELECT r.*, du.name AS driver_name, dp.plate_number FROM rides r LEFT JOIN users du ON r.driver_id = du.id LEFT JOIN driver_profiles dp ON r.driver_id = dp.user_id WHERE ${col} = $1 AND r.status IN ('COMPLETED','CANCELLED') ORDER BY r.created_at DESC LIMIT 30`,
        [req.user.id]
      )
    ).rows
  });
});

// অ্যাপ রি-ওপেন বা লগইন করলে অ্যাক্টিভ ট্রিপ + আনপেইড পেমেন্ট পপআপ সহ রিটার্ন করবে
app.get('/api/rides/my-active', auth(['RIDER', 'DRIVER']), async (req, res) => {
  const col = req.user.role === 'RIDER' ? 'r.rider_id' : 'r.driver_id';
  const r = (
    await pool.query(
      `SELECT r.*,
              ru.name AS rider_name, ru.phone AS rider_phone,
              du.name AS driver_name, du.phone AS driver_phone, du.avatar_url AS driver_avatar,
              du.bkash_number AS driver_bkash, du.nagad_number AS driver_nagad,
              dp.plate_number, dp.vehicle_model, dp.rating AS driver_rating, dp.qr_photo AS driver_qr,
              (SELECT COUNT(*) FROM rides WHERE driver_id = r.driver_id AND status = 'COMPLETED') AS driver_trips
       FROM rides r
       LEFT JOIN users ru ON r.rider_id = ru.id
       LEFT JOIN users du ON r.driver_id = du.id
       LEFT JOIN driver_profiles dp ON r.driver_id = dp.user_id
       WHERE ${col} = $1 AND (r.status IN ('SEARCHING','ACCEPTED','ARRIVED','STARTED') OR (r.status = 'COMPLETED' AND r.payment_status = 'PENDING'))
       ORDER BY r.created_at DESC LIMIT 1`,
      [req.user.id]
    )
  ).rows[0] || null;
  res.json({ ride: r });
});

app.post('/api/rides/:id/accept', auth(['DRIVER']), async (req, res) => {
  try {
    if (await driverHasActiveRide(req.user.id)) {
      return res.status(400).json({ error: 'You already have an active ride in progress' });
    }
    const dp = await pool.query('SELECT is_approved FROM driver_profiles WHERE user_id = $1', [req.user.id]);
    if (!dp.rows[0]?.is_approved) return res.status(403).json({ error: 'Not verified' });
    const result = await pool.query("UPDATE rides SET driver_id = $1, status = 'ACCEPTED', driver_arrived_at = NOW() WHERE id = $2 AND status = 'SEARCHING' RETURNING *", [
      req.user.id,
      req.params.id
    ]);
    if (!result.rows.length) return res.status(400).json({ error: 'Ride already taken' });
    const fullRide = await getFullRideById(req.params.id);
    io.emit('ride_offer_cancelled', { id: fullRide.id });
    io.to(`rider_${result.rows[0].rider_id}`).emit('ride_accepted', fullRide);
    res.json({ ride: fullRide });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/rides/:id/arrived', auth(['DRIVER']), async (req, res) => {
  const r = (await pool.query("UPDATE rides SET status = 'ARRIVED', driver_arrived_at = NOW() WHERE id = $1 AND driver_id = $2 RETURNING *", [req.params.id, req.user.id])).rows[0];
  if (r) {
    const fullRide = await getFullRideById(r.id);
    io.to(`rider_${r.rider_id}`).emit('driver_arrived', fullRide);
    return res.json({ ride: fullRide });
  }
  res.json({ ride: r });
});

app.post('/api/rides/:id/start', auth(['DRIVER']), async (req, res) => {
  const chk = await pool.query('SELECT ride_pin, status, pickup_lat, pickup_lng FROM rides WHERE id = $1 AND driver_id = $2', [req.params.id, req.user.id]);
  if (!chk.rows.length || !['ACCEPTED', 'ARRIVED'].includes(chk.rows[0].status)) return res.status(400).json({ error: 'Cannot start' });
  if (chk.rows[0].ride_pin && String(req.body?.pin || '').trim() !== String(chk.rows[0].ride_pin)) return res.status(400).json({ error: 'Invalid 4-digit PIN!' });
  const result = await pool.query("UPDATE rides SET status = 'STARTED', started_at = NOW() WHERE id = $1 AND driver_id = $2 RETURNING *", [req.params.id, req.user.id]);
  await redis.del(`ride:gps:${req.params.id}`);
  const sLat = Number(req.body?.lat || chk.rows[0].pickup_lat),
    sLng = Number(req.body?.lng || chk.rows[0].pickup_lng);
  await redis.rpush(`ride:gps:${req.params.id}`, JSON.stringify({ lat: sLat, lng: sLng, accuracy: 10, timestamp: Date.now() }));
  const fullRide = await getFullRideById(result.rows[0].id);
  io.to(`rider_${result.rows[0].rider_id}`).emit('ride_started', fullRide);
  res.json({ ride: fullRide });
});

// ট্রিপ স্টার্ট হওয়ার আগে ড্রাইভার ও যাত্রী উভয়ই ক্যানসেল করতে পারবে
app.post('/api/rides/:id/cancel', auth(['RIDER', 'DRIVER']), async (req, res) => {
  const result = await pool.query("UPDATE rides SET status = 'CANCELLED', cancel_reason = $1 WHERE id = $2 AND status IN ('SEARCHING','ACCEPTED','ARRIVED') RETURNING *", [
    req.body?.reason || (req.user.role === 'DRIVER' ? 'Cancelled by driver before start' : 'Cancelled by rider'),
    req.params.id
  ]);
  if (!result.rows.length) return res.status(400).json({ error: 'Cannot cancel after ride has started' });
  const ride = result.rows[0];
  io.emit('ride_offer_cancelled', { id: ride.id });
  if (ride.driver_id) io.to(`driver_${ride.driver_id}`).emit('ride_cancelled', ride);
  io.to(`rider_${ride.rider_id}`).emit('ride_cancelled', ride);
  res.json({ ride });
});

// ট্রিপ শেষ -> মিটার হিসাব + কোয়েস্ট প্রোগ্রেস ও অটো বোনাস + পেমেন্ট কনফার্মেশন স্টেট
app.post('/api/rides/:id/complete', auth(['DRIVER']), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ride = (await client.query('SELECT * FROM rides WHERE id = $1 AND driver_id = $2 FOR UPDATE', [req.params.id, req.user.id])).rows[0];
    if (!ride || ride.status !== 'STARTED') throw new Error('Ride not active');

    const cfg = await getSettingsMap();
    const graceMin = Number(cfg.waiting_grace_min || 3),
      perMinWaitingRate = Number(cfg.waiting_per_min_rate || 3.0);
    let waitingMinutes = 0,
      waitingCharge = 0;
    if (ride.driver_arrived_at && ride.started_at) {
      const waitTotalMin = Math.max(0, (new Date(ride.started_at).getTime() - new Date(ride.driver_arrived_at).getTime()) / 60000);
      if (waitTotalMin > graceMin) {
        waitingMinutes = Number((waitTotalMin - graceMin).toFixed(2));
        waitingCharge = Number((waitingMinutes * perMinWaitingRate).toFixed(2));
      }
    }

    if (req.body?.lat && req.body?.lng) {
      await redis.rpush(`ride:gps:${ride.id}`, JSON.stringify({ lat: Number(req.body.lat), lng: Number(req.body.lng), accuracy: 15, timestamp: Date.now() }));
    }
    const rawLogs = await redis.lrange(`ride:gps:${ride.id}`, 0, -1);
    const actualKm = calculateActualDistanceKm(rawLogs.map((item) => JSON.parse(item)));
    const durationMin = Math.max(0.1, Number(((Date.now() - new Date(ride.started_at).getTime()) / 60000).toFixed(2)));
    const rate = (await client.query('SELECT * FROM vehicle_rates WHERE vehicle_type = $1', [ride.vehicle_type])).rows[0];
    const mult = Number(ride.surge_multiplier || 1);

    const baseFare = Number(rate.base_fare);
    const distanceCharge = Number((actualKm * Number(rate.per_km_rate)).toFixed(2));
    const durationCharge = Number((durationMin * Number(rate.per_min_rate)).toFixed(2));
    const meterTotal = baseFare + distanceCharge + durationCharge + waitingCharge;
    const subtotal = Math.round(Math.max(Number(rate.min_fare), meterTotal) * mult);

    let promoDiscount = 0;
    if (ride.promo_code) {
      const promo = (await client.query('SELECT * FROM rider_promos WHERE code = $1', [ride.promo_code])).rows[0];
      if (promo) {
        promoDiscount =
          promo.discount_type === 'FIXED'
            ? Number(promo.discount_value)
            : Math.min(Number(promo.max_discount), Math.round((subtotal * Number(promo.discount_value)) / 100));
        await client.query('UPDATE rider_promos SET used_count = used_count + 1 WHERE id = $1', [promo.id]);
      }
    }

    const finalFare = Math.max(0, Number((subtotal - promoDiscount).toFixed(2)));
    const commission = Number(((subtotal * Number(rate.commission_percent)) / 100).toFixed(2));
    const driverEarning = Number((subtotal - commission).toFixed(2));

    const breakdown = {
      base_fare: baseFare,
      actual_km: actualKm,
      per_km_rate: Number(rate.per_km_rate),
      distance_charge: distanceCharge,
      duration_min: durationMin,
      per_min_rate: Number(rate.per_min_rate),
      duration_charge: durationCharge,
      waiting_minutes: waitingMinutes,
      waiting_charge: waitingCharge,
      min_fare: Number(rate.min_fare),
      surge_multiplier: mult,
      promo_discount: promoDiscount,
      final_fare: finalFare,
      driver_earning: driverEarning,
      commission: commission
    };

    let currentBal = Number((await client.query('SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE', [ride.driver_id])).rows[0].balance);
    if (ride.payment_method === 'CASH') {
      const net = Number((promoDiscount - commission).toFixed(2));
      currentBal = Number((currentBal + net).toFixed(2));
      await client.query('UPDATE wallets SET balance = $1, total_earned = total_earned + $2 WHERE user_id = $3', [currentBal, driverEarning, ride.driver_id]);
      await client.query('INSERT INTO wallet_transactions (user_id, ride_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5,$6)', [
        ride.driver_id,
        ride.id,
        'COMMISSION_DEDUCT',
        net,
        currentBal,
        `Cash ride #${ride.id} commission (${actualKm}km, ${durationMin}m)`
      ]);
    } else {
      currentBal = Number((currentBal + driverEarning).toFixed(2));
      await client.query('UPDATE wallets SET balance = $1, total_earned = total_earned + $2 WHERE user_id = $3', [currentBal, driverEarning, ride.driver_id]);
      await client.query('INSERT INTO wallet_transactions (user_id, ride_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5,$6)', [
        ride.driver_id,
        ride.id,
        'RIDE_EARNING',
        driverEarning,
        currentBal,
        `${ride.payment_method} (#${ride.id})`
      ]);
    }

    const updatedMeta = { ...(ride.meta_json || {}), fare_breakdown: breakdown };
    await client.query(
      `UPDATE rides SET status = 'COMPLETED', actual_distance_km = $1, actual_duration_min = $2, promo_discount = $3,
       final_fare = $4, platform_commission = $5, driver_earning = $6, waiting_minutes = $7, waiting_charge = $8,
       meta_json = $9, completed_at = NOW(), payment_status = CASE WHEN payment_method = 'CASH' THEN 'PAID' ELSE 'PENDING' END WHERE id = $10`,
      [actualKm, durationMin, promoDiscount, finalFare, commission, driverEarning, waitingMinutes, waitingCharge, JSON.stringify(updatedMeta), ride.id]
    );

    // কোয়েস্ট প্রোগ্রেস আপডেট (মিনিমাম ট্রিপ ভাড়া চেকসহ)
    const activeQuests = (
      await client.query(
        `SELECT * FROM driver_quests WHERE is_active = TRUE AND start_time <= NOW() AND end_time >= NOW() AND COALESCE(min_trip_fare, 0) <= $1`,
        [finalFare]
      )
    ).rows;

    const completedQuestsNow = [];
    for (const q of activeQuests) {
      const cyc = Number(q.cycle_number || 1);
      const progRes = await client.query(
        `INSERT INTO driver_quest_progress (quest_id, driver_id, cycle_number, completed_trips, is_claimed, updated_at)
         VALUES ($1, $2, $3, 1, FALSE, NOW())
         ON CONFLICT (quest_id, driver_id, cycle_number)
         DO UPDATE SET completed_trips = driver_quest_progress.completed_trips + 1, updated_at = NOW()
         RETURNING *`,
        [q.id, ride.driver_id, cyc]
      );
      const prog = progRes.rows[0];
      if (!prog.is_claimed && Number(prog.completed_trips) >= Number(q.target_trips)) {
        const bonus = Number(q.bonus_amount || 0);
        await client.query(`UPDATE driver_quest_progress SET is_claimed = TRUE, updated_at = NOW() WHERE id = $1`, [prog.id]);
        if (bonus > 0) {
          currentBal = Number((currentBal + bonus).toFixed(2));
          await client.query('UPDATE wallets SET balance = $1, total_earned = total_earned + $2 WHERE user_id = $3', [currentBal, bonus, ride.driver_id]);
          await client.query('INSERT INTO wallet_transactions (user_id, ride_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5,$6)', [
            ride.driver_id,
            ride.id,
            'QUEST_BONUS',
            bonus,
            currentBal,
            `Quest Bonus: ${q.title} (${q.target_trips} trips)`
          ]);
        }
        completedQuestsNow.push({ quest_id: q.id, title: q.title, bonus_amount: bonus });
      }
    }

    await client.query('COMMIT');
    await redis.del(`ride:gps:${ride.id}`);

    const fullRide = await getFullRideById(ride.id);
    if (completedQuestsNow.length) {
      io.to(`driver_${ride.driver_id}`).emit('quest_completed', { quests: completedQuestsNow, new_balance: currentBal });
    }
    io.to(`rider_${ride.rider_id}`).emit('ride_completed', fullRide);
    res.json({ ride: fullRide, wallet_balance: currentBal, fare_breakdown: breakdown, completed_quests: completedQuestsNow });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post('/api/rides/:id/confirm-payment', auth(['DRIVER']), async (req, res) => {
  const result = await pool.query("UPDATE rides SET payment_status = 'PAID' WHERE id = $1 AND driver_id = $2 RETURNING *", [req.params.id, req.user.id]);
  if (result.rows.length) {
    const fullRide = await getFullRideById(result.rows[0].id);
    io.to(`rider_${result.rows[0].rider_id}`).emit('payment_confirmed', fullRide);
    return res.json({ ride: fullRide });
  }
  res.json({ ride: result.rows[0] });
});

app.post('/api/rides/:id/review', auth(['RIDER']), async (req, res) => {
  const { rating, tags, comment } = req.body;
  try {
    const r = (await pool.query('SELECT driver_id FROM rides WHERE id = $1 AND rider_id = $2', [req.params.id, req.user.id])).rows[0];
    if (!r || !r.driver_id) return res.status(404).json({ error: 'Not found' });
    await pool.query('INSERT INTO ride_reviews (ride_id, rider_id, driver_id, rating, tags, comment) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (ride_id) DO NOTHING', [
      req.params.id,
      req.user.id,
      r.driver_id,
      Number(rating),
      tags || '',
      comment || ''
    ]);
    const avg = Number((await pool.query('SELECT COALESCE(AVG(rating), 5.0) AS avg_r FROM ride_reviews WHERE driver_id = $1', [r.driver_id])).rows[0].avg_r).toFixed(2);
    await pool.query('UPDATE driver_profiles SET rating = $1 WHERE user_id = $2', [avg, r.driver_id]);
    res.json({ success: true, new_rating: avg });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/support/my-messages', auth(['RIDER', 'DRIVER']), async (req, res) => {
  const tk = (await pool.query("SELECT * FROM support_tickets WHERE user_id = $1 AND status = 'OPEN' ORDER BY id DESC LIMIT 1", [req.user.id])).rows[0];
  if (!tk) return res.json({ ticket: null, messages: [] });
  res.json({
    ticket: tk,
    messages: (await pool.query("SELECT * FROM support_messages WHERE ticket_id = $1 AND created_at >= NOW() - INTERVAL '7 days' ORDER BY created_at ASC", [tk.id])).rows
  });
});

app.post('/api/support/send', auth(['RIDER', 'DRIVER']), async (req, res) => {
  let tk = (await pool.query("SELECT * FROM support_tickets WHERE user_id = $1 AND status = 'OPEN' ORDER BY id DESC LIMIT 1", [req.user.id])).rows[0];
  if (!tk) tk = (await pool.query('INSERT INTO support_tickets (user_id, user_role) VALUES ($1, $2) RETURNING *', [req.user.id, req.user.role])).rows[0];
  const m = (
    await pool.query('INSERT INTO support_messages (ticket_id, sender_role, msg_type, content, file_data, file_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [
      tk.id,
      req.user.role,
      req.body.msg_type || 'TEXT',
      req.body.content || '',
      req.body.file_data || null,
      req.body.file_name || null
    ])
  ).rows[0];
  await pool.query('UPDATE support_tickets SET updated_at = NOW() WHERE id = $1', [tk.id]);
  res.json({ ticket: tk, message: m });
});

app.post('/api/monthly-rentals', auth(['RIDER']), async (req, res) => {
  const { vehicle_type, brand_model, purpose, start_date, start_time, duration_text, fuel_option, offered_budget, phone, email, location, notes } = req.body;
  res.json({
    rental: (
      await pool.query(
        `INSERT INTO monthly_rentals (user_id, vehicle_type, brand_model, purpose, start_date, start_time, duration_text, fuel_option, offered_budget, phone, email, location, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [user.id, vehicle_type, brand_model, purpose, start_date, start_time, duration_text, fuel_option, Number(offered_budget || 0), phone, email, location, notes || '']
      )
    ).rows[0]
  });
});

app.post('/api/driver/status', auth(['DRIVER']), async (req, res) => {
  const dp = (await pool.query('SELECT is_approved FROM driver_profiles WHERE user_id = $1', [req.user.id])).rows[0];
  if (req.body.is_online && !dp?.is_approved) return res.status(403).json({ error: 'Documents not approved yet' });
  await pool.query('UPDATE driver_profiles SET is_online = $1 WHERE user_id = $2', [req.body.is_online, req.user.id]);
  if (!req.body.is_online) for (const k of ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL', 'TRUCK']) await redis.zrem(`drivers:online:${k}`, req.user.id.toString());
  res.json({ is_online: req.body.is_online });
});

app.get('/api/driver/quests', auth(['DRIVER']), async (req, res) => {
  await syncAutoRepeatQuests();
  res.json({
    quests: (
      await pool.query(
        `SELECT q.*, COALESCE(p.completed_trips, 0) AS completed_trips, COALESCE(p.is_claimed, FALSE) AS is_claimed
         FROM driver_quests q
         LEFT JOIN driver_quest_progress p ON q.id = p.quest_id AND p.driver_id = $1 AND p.cycle_number = COALESCE(q.cycle_number, 1)
         WHERE q.is_active = TRUE AND q.end_time >= NOW()
         ORDER BY q.id DESC`,
        [req.user.id]
      )
    ).rows
  });
});

app.get('/api/driver/wallet', auth(['DRIVER']), async (req, res) => {
  const w = (await pool.query('SELECT * FROM wallets WHERE user_id = $1', [req.user.id])).rows[0] || { balance: 0, total_earned: 0, total_withdrawn: 0 };
  const todayEarned = (
    await pool.query(
      "SELECT COALESCE(SUM(driver_earning), 0) AS today_earned FROM rides WHERE driver_id = $1 AND status = 'COMPLETED' AND (completed_at + INTERVAL '6 hours')::date = (NOW() + INTERVAL '6 hours')::date",
      [req.user.id]
    )
  ).rows[0].today_earned;
  res.json({
    wallet: { ...w, today_earned: Number(todayEarned).toFixed(2) },
    transactions: (await pool.query('SELECT * FROM wallet_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [req.user.id])).rows,
    withdraws: (await pool.query('SELECT * FROM withdraw_requests WHERE driver_id = $1 ORDER BY created_at DESC LIMIT 10', [req.user.id])).rows,
    duePayments: (
      await pool.query('SELECT dp.*, u.name, u.phone FROM due_payments dp JOIN users u ON dp.driver_id = u.id WHERE dp.driver_id = $1 ORDER BY dp.created_at DESC LIMIT 10', [
        req.user.id
      ])
    ).rows
  });
});

app.get('/api/driver/earnings-detail', auth(['DRIVER']), async (req, res) =>
  res.json({
    daily: (
      await pool.query(
        `SELECT TO_CHAR(completed_at + INTERVAL '6 hours', 'YYYY-MM-DD') AS day, COUNT(*) AS trips, COALESCE(SUM(driver_earning), 0) AS total_earning, COALESCE(SUM(final_fare), 0) AS total_fare FROM rides WHERE driver_id = $1 AND status = 'COMPLETED' AND completed_at >= NOW() - INTERVAL '30 days' GROUP BY day ORDER BY day DESC`,
        [req.user.id]
      )
    ).rows,
    trips: (
      await pool.query(
        `SELECT id, ride_type, ride_scope, pickup_address, drop_address, actual_distance_km, actual_duration_min, final_fare, platform_commission, driver_earning, payment_method, surge_multiplier, waiting_minutes, waiting_charge, completed_at, meta_json FROM rides WHERE driver_id = $1 AND status = 'COMPLETED' ORDER BY completed_at DESC LIMIT 40`,
        [req.user.id]
      )
    ).rows
  })
);

app.post('/api/driver/pay-due', auth(['DRIVER']), async (req, res) => {
  const { amount, method, trx_id } = req.body;
  if (!amount || !trx_id) return res.status(400).json({ error: 'Amount & TrxID required' });
  res.json({
    due_payment: (await pool.query('INSERT INTO due_payments (driver_id, amount, method, trx_id) VALUES ($1,$2,$3,$4) RETURNING *', [req.user.id, Number(amount), method, trx_id])).rows[0]
  });
});

app.post('/api/driver/withdraw', auth(['DRIVER']), async (req, res) => {
  const { amount, method, account_number } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bal = Number((await client.query('SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE', [req.user.id])).rows[0].balance);
    if (amount < 50 || bal < amount) throw new Error('Min 50 BDT');
    const newBal = Number((bal - amount).toFixed(2));
    await client.query('UPDATE wallets SET balance = $1, total_withdrawn = total_withdrawn + $2 WHERE user_id = $3', [newBal, amount, req.user.id]);
    await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [
      req.user.id,
      'WITHDRAWAL',
      -amount,
      newBal,
      `${method} withdraw`
    ]);
    const reqRes = await client.query('INSERT INTO withdraw_requests (driver_id, amount, method, account_number) VALUES ($1,$2,$3,$4) RETURNING *', [
      req.user.id,
      amount,
      method,
      account_number
    ]);
    await client.query('COMMIT');
    res.json({ withdraw_request: reqRes.rows[0], new_balance: newBal });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ADMIN APIS
app.get('/api/admin/overview', auth(['ADMIN']), async (req, res) => {
  await syncAutoRepeatQuests();
  res.json({
    stats: (
      await pool.query(
        `SELECT COUNT(*) AS total_rides, COUNT(*) FILTER (WHERE status IN ('SEARCHING','ACCEPTED','ARRIVED','STARTED')) AS active_rides, COALESCE(SUM(final_fare),0) AS total_revenue, COALESCE(SUM(platform_commission),0) AS total_commission FROM rides`
      )
    ).rows[0],
    rides: (
      await pool.query(
        `SELECT r.*, ru.name AS rider_name, du.name AS driver_name FROM rides r LEFT JOIN users ru ON r.rider_id = ru.id LEFT JOIN users du ON r.driver_id = du.id ORDER BY r.created_at DESC LIMIT 40`
      )
    ).rows,
    rates: (await pool.query('SELECT * FROM vehicle_rates ORDER BY base_fare ASC')).rows,
    promos: (await pool.query('SELECT * FROM rider_promos ORDER BY id DESC')).rows,
    quests: (await pool.query('SELECT * FROM driver_quests ORDER BY id DESC')).rows,
    withdraws: (await pool.query('SELECT w.*, u.name, u.phone FROM withdraw_requests w JOIN users u ON w.driver_id = u.id ORDER BY w.created_at DESC')).rows,
    duePayments: (await pool.query('SELECT dp.*, u.name, u.phone FROM due_payments dp JOIN users u ON dp.driver_id = u.id ORDER BY dp.created_at DESC')).rows,
    monthlyRentals: (await pool.query('SELECT mr.*, u.name AS user_name FROM monthly_rentals mr LEFT JOIN users u ON mr.user_id = u.id ORDER BY mr.created_at DESC')).rows,
    drivers: (
      await pool.query(
        `SELECT u.id, u.name, u.phone, u.is_active, u.avatar_url, u.bkash_number, u.nagad_number, COALESCE(w.balance,0) AS wallet_balance, dp.* FROM users u JOIN driver_profiles dp ON u.id = dp.user_id LEFT JOIN wallets w ON u.id = w.user_id ORDER BY u.id DESC`
      )
    ).rows,
    riders: (
      await pool.query(
        `SELECT u.id, u.name, u.phone, u.email, u.is_active, u.created_at, (SELECT COUNT(*) FROM rides WHERE rider_id = u.id) AS total_rides FROM users u WHERE u.role = 'RIDER' ORDER BY u.id DESC LIMIT 200`
      )
    ).rows,
    surgeZones: (await pool.query('SELECT * FROM surge_zones ORDER BY id DESC')).rows,
    peakHours: (await pool.query('SELECT * FROM peak_hours ORDER BY id DESC')).rows,
    districts: (await pool.query('SELECT * FROM district_zones ORDER BY id ASC')).rows,
    settings: await getSettingsMap()
  });
});

// অ্যাডমিন প্যানেল থেকে যাত্রীর ফোন নম্বর ও পাসওয়ার্ড এডিট API
app.put('/api/admin/riders/:id', auth(['ADMIN']), async (req, res) => {
  const { name, phone, new_password } = req.body;
  try {
    const sets = [],
      vals = [];
    let idx = 1;
    if (name !== undefined && String(name).trim()) {
      sets.push(`name = $${idx++}`);
      vals.push(String(name).trim());
    }
    if (phone !== undefined && String(phone).trim()) {
      const cleanPhone = String(phone).replace(/[\s-]/g, '');
      const dup = await pool.query("SELECT id FROM users WHERE phone = $1 AND role = 'RIDER' AND id != $2", [cleanPhone, req.params.id]);
      if (dup.rows.length) return res.status(400).json({ error: 'This phone number is already used by another rider' });
      sets.push(`phone = $${idx++}`);
      vals.push(cleanPhone);
    }
    if (new_password !== undefined && String(new_password).trim().length >= 4) {
      const hash = await bcrypt.hash(String(new_password).trim(), 10);
      sets.push(`password_hash = $${idx++}`);
      vals.push(hash);
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    vals.push(req.params.id);
    const updated = (
      await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${idx} AND role = 'RIDER' RETURNING id, name, phone, email, is_active`, vals)
    ).rows[0];
    if (!updated) return res.status(404).json({ error: 'Rider not found' });
    res.json({ rider: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/online-drivers', auth(['ADMIN']), async (req, res) => {
  const map = new Map();
  for (const t of ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL', 'TRUCK'])
    for (const item of await redis.georadius(`drivers:online:${t}`, 90.4, 23.8, 500, 'km', 'WITHCOORD'))
      map.set(item[0], { id: Number(item[0]), lat: Number(item[1][1]), lng: Number(item[1][0]), type: t });
  const ids = Array.from(map.keys()).map(Number);
  if (!ids.length) return res.json({ drivers: [], areaCounts: {} });
  const rows = (await pool.query('SELECT u.id, u.name, u.phone, dp.vehicle_type, dp.plate_number FROM users u JOIN driver_profiles dp ON u.id = dp.user_id WHERE u.id = ANY($1) AND dp.is_online = TRUE', [ids])).rows;
  const list = rows.map((r) => ({ ...r, lat: map.get(String(r.id))?.lat, lng: map.get(String(r.id))?.lng }));
  const zones = (await pool.query('SELECT name_en, center_lat, center_lng, radius_km, polygon_json FROM district_zones WHERE is_active = TRUE')).rows;
  const areaCounts = {};
  list.forEach((dr) => {
    let assigned = 'Other';
    for (const z of zones) {
      const poly = Array.isArray(z.polygon_json) ? z.polygon_json : [];
      if (poly.length >= 3 ? isPointInPolygon([dr.lat, dr.lng], poly) : haversineKm(dr.lat, dr.lng, z.center_lat, z.center_lng) <= Number(z.radius_km)) {
        assigned = z.name_en;
        break;
      }
    }
    areaCounts[assigned] = (areaCounts[assigned] || 0) + 1;
  });
  res.json({ drivers: list, areaCounts });
});

app.delete('/api/admin/users/:id', auth(['ADMIN']), async (req, res) => {
  const uId = req.params.id;
  for (const k of ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL', 'TRUCK']) await redis.zrem(`drivers:online:${k}`, uId.toString());
  await pool.query('DELETE FROM users WHERE id = $1', [uId]);
  res.json({ deleted: true });
});

app.post('/api/admin/districts', auth(['ADMIN']), async (req, res) => {
  try {
    const { country, division, name_bn, name_en, center_desc, center_lat, center_lng, tier, radius_km, polygon_json, coverage } = req.body;
    const r = (
      await pool.query(
        `INSERT INTO district_zones (country, division, name_bn, name_en, center_desc, center_lat, center_lng, tier, radius_km, polygon_json, coverage) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [country || 'Bangladesh', division, name_bn, name_en, center_desc, Number(center_lat), Number(center_lng), tier, Number(radius_km), JSON.stringify(polygon_json || []), coverage]
      )
    ).rows[0];
    res.json(r);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/districts/:id', auth(['ADMIN']), async (req, res) => {
  try {
    const allowed = ['country', 'division', 'name_bn', 'name_en', 'center_desc', 'tier', 'coverage', 'is_active'];
    const sets = [],
      vals = [];
    let idx = 1;
    for (const k of allowed)
      if (req.body[k] !== undefined) {
        sets.push(`${k} = $${idx++}`);
        vals.push(req.body[k]);
      }
    if (req.body.center_lat !== undefined) {
      sets.push(`center_lat = $${idx++}`);
      vals.push(Number(req.body.center_lat));
    }
    if (req.body.center_lng !== undefined) {
      sets.push(`center_lng = $${idx++}`);
      vals.push(Number(req.body.center_lng));
    }
    if (req.body.radius_km !== undefined) {
      sets.push(`radius_km = $${idx++}`);
      vals.push(Number(req.body.radius_km));
    }
    if (req.body.polygon_json !== undefined) {
      sets.push(`polygon_json = $${idx++}::jsonb`);
      vals.push(JSON.stringify(req.body.polygon_json));
    }
    if (!sets.length) return res.json({});
    vals.push(Number(req.params.id));
    const r = (await pool.query(`UPDATE district_zones SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`, vals)).rows[0];
    if (!r) return res.status(404).json({ error: 'District not found' });
    res.json(r);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/districts/:id', auth(['ADMIN']), async (req, res) => {
  await pool.query('DELETE FROM district_zones WHERE id = $1', [req.params.id]);
  res.json({ deleted: true });
});
app.post('/api/admin/peak-hours', auth(['ADMIN']), async (req, res) =>
  res.json(
    (
      await pool.query('INSERT INTO peak_hours (title, start_time, end_time, multiplier) VALUES ($1,$2,$3,$4) RETURNING *', [
        req.body.title,
        req.body.start_time,
        req.body.end_time,
        Number(req.body.multiplier || 1.25)
      ])
    ).rows[0]
  )
);
app.post('/api/admin/peak-hours/:id/toggle', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query('UPDATE peak_hours SET is_active = NOT is_active WHERE id = $1 RETURNING *', [req.params.id])).rows[0])
);
app.delete('/api/admin/peak-hours/:id', auth(['ADMIN']), async (req, res) => {
  await pool.query('DELETE FROM peak_hours WHERE id = $1', [req.params.id]);
  res.json({ deleted: true });
});
app.get('/api/admin/area-drivers', auth(['ADMIN']), async (req, res) => {
  const set = new Set();
  for (const t of ['BIKE', 'CNG', 'CAR', 'PREMIUM', 'XL', 'TRUCK'])
    (await redis.georadius(`drivers:online:${t}`, Number(req.query.lng), Number(req.query.lat), Number(req.query.radius || 5), 'km')).forEach((id) => set.add(id));
  res.json({ online_count: set.size });
});
app.post('/api/admin/surge-zones', auth(['ADMIN']), async (req, res) => {
  const { name, center_lat, center_lng, radius_1_km, mult_1, radius_2_km, mult_2, start_time, end_time } = req.body;
  res.json(
    (
      await pool.query(
        `INSERT INTO surge_zones (name, center_lat, center_lng, radius_1_km, mult_1, radius_2_km, mult_2, start_time, end_time) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [name, Number(center_lat), Number(center_lng), Number(radius_1_km || 5), Number(mult_1 || 1.3), Number(radius_2_km || 10), Number(mult_2 || 1.15), start_time || '00:00', end_time || '23:59']
      )
    ).rows[0]
  );
});
app.post('/api/admin/surge-zones/:id/toggle', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query('UPDATE surge_zones SET is_active = NOT is_active WHERE id = $1 RETURNING *', [req.params.id])).rows[0])
);
app.delete('/api/admin/surge-zones/:id', auth(['ADMIN']), async (req, res) => {
  await pool.query('DELETE FROM surge_zones WHERE id = $1', [req.params.id]);
  res.json({ deleted: true });
});
app.get('/api/admin/support', auth(['ADMIN']), async (req, res) => {
  const tickets = (await pool.query(`SELECT t.*, u.name, u.phone FROM support_tickets t JOIN users u ON t.user_id = u.id ORDER BY t.updated_at DESC`)).rows;
  for (const t of tickets) t.messages = (await pool.query('SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY created_at ASC', [t.id])).rows;
  res.json({ tickets });
});
app.post('/api/admin/support/:id/reply', auth(['ADMIN']), async (req, res) => {
  const m = (
    await pool.query("INSERT INTO support_messages (ticket_id, sender_role, msg_type, content, file_data, file_name) VALUES ($1,'ADMIN',$2,$3,$4,$5) RETURNING *", [
      req.params.id,
      req.body.msg_type || 'TEXT',
      req.body.content || '',
      req.body.file_data || null,
      req.body.file_name || null
    ])
  ).rows[0];
  await pool.query('UPDATE support_tickets SET updated_at = NOW() WHERE id = $1', [req.params.id]);
  res.json({ message: m });
});
app.post('/api/admin/support/:id/solve', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query("UPDATE support_tickets SET status = 'CLOSED', updated_at = NOW() WHERE id = $1 RETURNING *", [req.params.id])).rows[0])
);
app.put('/api/admin/settings', auth(['ADMIN']), async (req, res) => {
  for (const [k, v] of Object.entries(req.body))
    await pool.query('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')]);
  res.json(await getSettingsMap());
});
app.post('/api/admin/drivers/:id/toggle-class', auth(['ADMIN']), async (req, res) => {
  const field = req.body.field;
  if (!['allow_go', 'allow_premium', 'allow_xl'].includes(field)) return res.status(400).json({ error: 'Invalid' });
  const r = (await pool.query(`UPDATE driver_profiles SET ${field} = NOT ${field} WHERE user_id = $1 RETURNING *`, [req.params.id])).rows[0];
  for (const k of ['CAR', 'PREMIUM', 'XL']) await redis.zrem(`drivers:online:${k}`, req.params.id.toString());
  res.json(r);
});
app.post('/api/admin/monthly-rentals/:id/status', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query('UPDATE monthly_rentals SET status = $1 WHERE id = $2 RETURNING *', [req.body.status, req.params.id])).rows[0])
);
app.post('/api/admin/due-payments/:id/approve', auth(['ADMIN']), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const dp = (await client.query("SELECT * FROM due_payments WHERE id = $1 AND status = 'PENDING' FOR UPDATE", [req.params.id])).rows[0];
    if (!dp) throw new Error('Processed');
    const newBal = Number((Number((await client.query('SELECT balance FROM wallets WHERE user_id = $1 FOR UPDATE', [dp.driver_id])).rows[0].balance) + Number(dp.amount)).toFixed(2));
    await client.query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [newBal, dp.driver_id]);
    await client.query("UPDATE due_payments SET status = 'APPROVED' WHERE id = $1", [dp.id]);
    await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [
      dp.driver_id,
      'DUE_SETTLED',
      Number(dp.amount),
      newBal,
      `Paid via ${dp.method}`
    ]);
    await client.query('COMMIT');
    res.json({ approved: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});
app.post('/api/admin/drivers/:id/verify', auth(['ADMIN']), async (req, res) =>
  res.json(
    (
      await pool.query(
        `UPDATE driver_profiles SET verification_status = $1, is_approved = $2, rejection_reason = $3, is_online = CASE WHEN $2 = FALSE THEN FALSE ELSE is_online END WHERE user_id = $4 RETURNING *`,
        [req.body.status, req.body.status === 'APPROVED', req.body.reason || null, req.params.id]
      )
    ).rows[0]
  )
);
app.post('/api/admin/drivers/:id/wallet-adjust', auth(['ADMIN']), async (req, res) => {
  const bal = Number((await pool.query('SELECT balance FROM wallets WHERE user_id = $1', [req.params.id])).rows[0].balance) + Number(req.body.amount);
  await pool.query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [bal, req.params.id]);
  res.json({ balance: bal });
});
app.post('/api/admin/users/:id/toggle-active', auth(['ADMIN']), async (req, res) => {
  const r = await pool.query('UPDATE users SET is_active = $1 WHERE id = $2 RETURNING *', [req.body.is_active, req.params.id]);
  if (!req.body.is_active) await pool.query('UPDATE driver_profiles SET is_online = FALSE WHERE user_id = $1', [req.params.id]);
  res.json(r.rows[0]);
});
app.post('/api/admin/rides/:id/force-cancel', auth(['ADMIN']), async (req, res) => {
  const r = (await pool.query("UPDATE rides SET status = 'CANCELLED', cancel_reason = 'Admin' WHERE id = $1 RETURNING *", [req.params.id])).rows[0];
  if (r) {
    io.emit('ride_offer_cancelled', { id: r.id });
    if (r.driver_id) io.to(`driver_${r.driver_id}`).emit('ride_cancelled', r);
    io.to(`rider_${r.rider_id}`).emit('ride_cancelled', r);
  }
  res.json(r || {});
});
app.put('/api/admin/rates/:type', auth(['ADMIN']), async (req, res) => {
  const { base_fare, per_km_rate, per_min_rate, min_fare, commission_percent } = req.body;
  res.json(
    (
      await pool.query('UPDATE vehicle_rates SET base_fare=$1, per_km_rate=$2, per_min_rate=$3, min_fare=$4, commission_percent=$5 WHERE vehicle_type=$6 RETURNING *', [
        base_fare,
        per_km_rate,
        per_min_rate,
        min_fare,
        commission_percent,
        req.params.type.toUpperCase()
      ])
    ).rows[0]
  );
});
app.post('/api/admin/promos', auth(['ADMIN']), async (req, res) =>
  res.json(
    (
      await pool.query('INSERT INTO rider_promos (code, discount_type, discount_value, max_discount, usage_limit, district_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [
        req.body.code.toUpperCase(),
        req.body.discount_type,
        req.body.discount_value,
        req.body.max_discount || 100,
        req.body.usage_limit || 1000,
        req.body.district_name || 'ALL'
      ])
    ).rows[0]
  )
);
app.delete('/api/admin/promos/:id', auth(['ADMIN']), async (req, res) => {
  await pool.query('DELETE FROM rider_promos WHERE id = $1', [req.params.id]);
  res.json({ deleted: true });
});
app.post('/api/admin/promos/:id/toggle', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query('UPDATE rider_promos SET is_active = NOT is_active WHERE id = $1 RETURNING *', [req.params.id])).rows[0])
);

// কাস্টম কোয়েস্ট তৈরি (Minimum Trip Fare + Date-wise Duration + Auto-Repeat অপশনসহ)
app.post('/api/admin/quests', auth(['ADMIN']), async (req, res) => {
  const { title, target_trips, bonus_amount, min_trip_fare, duration_days, auto_repeat, start_time, end_time, district_name } = req.body;
  const days = Math.max(1, Number(duration_days || 1));
  const startVal = start_time || new Date().toISOString();
  const endVal = end_time || new Date(Date.now() + days * 86400000).toISOString();
  res.json(
    (
      await pool.query(
        `INSERT INTO driver_quests (title, target_trips, bonus_amount, min_trip_fare, duration_days, auto_repeat, start_time, end_time, district_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          title,
          Number(target_trips),
          Number(bonus_amount),
          Number(min_trip_fare || 0),
          days,
          Boolean(auto_repeat),
          startVal,
          endVal,
          district_name || 'ALL'
        ]
      )
    ).rows[0]
  );
});

app.put('/api/admin/quests/:id', auth(['ADMIN']), async (req, res) => {
  const { title, target_trips, bonus_amount, min_trip_fare, duration_days, auto_repeat, start_time, end_time, district_name } = req.body;
  res.json(
    (
      await pool.query(
        `UPDATE driver_quests
         SET title = COALESCE($1, title),
             target_trips = COALESCE($2, target_trips),
             bonus_amount = COALESCE($3, bonus_amount),
             min_trip_fare = COALESCE($4, min_trip_fare),
             duration_days = COALESCE($5, duration_days),
             auto_repeat = COALESCE($6, auto_repeat),
             start_time = COALESCE($7, start_time),
             end_time = COALESCE($8, end_time),
             district_name = COALESCE($9, district_name)
         WHERE id = $10 RETURNING *`,
        [
          title ?? null,
          target_trips !== undefined ? Number(target_trips) : null,
          bonus_amount !== undefined ? Number(bonus_amount) : null,
          min_trip_fare !== undefined ? Number(min_trip_fare) : null,
          duration_days !== undefined ? Number(duration_days) : null,
          auto_repeat !== undefined ? Boolean(auto_repeat) : null,
          start_time || null,
          end_time || null,
          district_name ?? null,
          req.params.id
        ]
      )
    ).rows[0]
  );
});

app.delete('/api/admin/quests/:id', auth(['ADMIN']), async (req, res) => {
  await pool.query('DELETE FROM driver_quests WHERE id = $1', [req.params.id]);
  res.json({ deleted: true });
});
app.post('/api/admin/quests/:id/toggle', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query('UPDATE driver_quests SET is_active = NOT is_active WHERE id = $1 RETURNING *', [req.params.id])).rows[0])
);
app.post('/api/admin/withdraws/:id/approve', auth(['ADMIN']), async (req, res) =>
  res.json((await pool.query("UPDATE withdraw_requests SET status = 'COMPLETED', trx_id = $1 WHERE id = $2 RETURNING *", [req.body.trx_id || 'PAID', req.params.id])).rows[0])
);
app.post('/api/admin/withdraws/:id/reject', auth(['ADMIN']), async (req, res) => {
  const wr = (await pool.query("SELECT * FROM withdraw_requests WHERE id = $1 AND status = 'PENDING'", [req.params.id])).rows[0];
  if (wr) {
    await pool.query('UPDATE wallets SET balance = balance + $1 WHERE user_id = $2', [wr.amount, wr.driver_id]);
    await pool.query("UPDATE withdraw_requests SET status = 'FAILED' WHERE id = $1", [wr.id]);
  }
  res.json({ refunded: true });
});

io.on('connection', (socket) => {
  socket.on('join_room', ({ role, userId }) => socket.join(`${role.toLowerCase()}_${userId}`));
  socket.on('driver_location_update', async ({ driverId, vehicleType, lat, lng, accuracy, activeRideId, riderId, isStarted }) => {
    if (vehicleType === 'CAR' || vehicleType === 'XL') {
      const dp = (await pool.query('SELECT allow_go, allow_premium, allow_xl FROM driver_profiles WHERE user_id = $1', [driverId])).rows[0];
      if (dp?.allow_go) await redis.geoadd('drivers:online:CAR', lng, lat, driverId.toString());
      if (dp?.allow_premium) await redis.geoadd('drivers:online:PREMIUM', lng, lat, driverId.toString());
      if (dp?.allow_xl || vehicleType === 'XL') await redis.geoadd('drivers:online:XL', lng, lat, driverId.toString());
    } else await redis.geoadd(`drivers:online:${vehicleType}`, lng, lat, driverId.toString());
    if (riderId) io.to(`rider_${riderId}`).emit('driver_live_location', { lat, lng });
    if (activeRideId && isStarted) await redis.rpush(`ride:gps:${activeRideId}`, JSON.stringify({ lat, lng, accuracy, timestamp: Date.now() }));
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`🚀 Zoddir Server running on port ${PORT}`));
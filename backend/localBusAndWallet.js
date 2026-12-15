const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const DEFAULT_RECHARGE_METHODS = {
  gateway_mode: 'MANUAL', // Future: 'BKASH_API' | 'NAGAD_API' | 'BANGLA_QR_API' | 'SSLCOMMERZ'
  bkash: { enabled: true, mode: 'PAYMENT', number: '01700000000', label: 'bKash Payment', instruction: 'bKash অ্যাপ থেকে Payment অপশনে টাকা পাঠিয়ে TrxID দিন।' },
  nagad: { enabled: true, mode: 'SEND_MONEY', number: '01700000000', label: 'Nagad Send Money', instruction: 'Nagad অ্যাপ থেকে Send Money করে TrxID দিন।' },
  rocket: { enabled: true, mode: 'SEND_MONEY', number: '01700000000', label: 'Rocket Send Money', instruction: 'Rocket-এ টাকা পাঠিয়ে TrxID দিন।' },
  bangla_qr: { enabled: true, mode: 'MERCHANT_QR', number: 'ZODDIR-QR-01', qr_image_url: '', label: 'BanglaQR', instruction: 'BanglaQR স্ক্যান করে পেমেন্ট সম্পন্ন করে TrxID দিন।' },
  future_gateways: { bkash_api_enabled: false, nagad_api_enabled: false, banglaqr_api_enabled: false, sslcommerz_enabled: false }
};

function getQrSecret() {
  return process.env.BUS_QR_SECRET || process.env.JWT_SECRET || 'zoddir_bus_qr_secret_2026';
}

function signBusQrToken(busId, plateNumber, version = 1) {
  const payload = `${busId}|${String(plateNumber).trim().toUpperCase()}|v${version}`;
  const sig = crypto.createHmac('sha256', getQrSecret()).update(payload).digest('hex').slice(0, 16);
  return `ZODDIR_BUS:${busId}:${String(plateNumber).trim().toUpperCase()}:v${version}:${sig}`;
}

function verifyBusQrToken(rawQr) {
  const txt = String(rawQr || '').trim();
  const parts = txt.split(':');
  if (parts.length !== 5 || parts[0] !== 'ZODDIR_BUS') return null;
  const [, busIdStr, plate, verStr, sig] = parts;
  const busId = Number(busIdStr);
  const ver = Number(String(verStr).replace(/^v/i, ''));
  if (!busId || !plate || !ver) return null;
  const expected = signBusQrToken(busId, plate, ver);
  if (txt !== expected) return null;
  return { busId, plate, version: ver, raw: txt };
}

function calcLocalBusFare(distanceMeters, route, scanInAt = null, graceMinutes = 5) {
  const graceM = Number(route?.grace_distance_m ?? 80);
  const gMin = Number(graceMinutes ?? 5);
  const baseFare = Number(route?.base_fare ?? 15);
  const maxFare = Number(route?.max_route_fare ?? 60);
  const elapsedMin = scanInAt ? (Date.now() - new Date(scanInAt).getTime()) / 60000 : 0;
  if (distanceMeters <= graceM) {
    if (elapsedMin <= gMin) {
      return { distance_m: Math.round(distanceMeters), distance_km: 0, fare_amount: 0, is_free_grace: true };
    }
    const roundFare = elapsedMin >= 25 ? maxFare : baseFare;
    return { distance_m: Math.round(distanceMeters), distance_km: 0, fare_amount: roundFare, is_free_grace: false };
  }
  const distKm = Math.max(0.1, Number((distanceMeters / 1000).toFixed(2)));
  const minKm = Number(route?.min_km ?? 2);
  const perKm = Number(route?.per_km_rate ?? 3);
  const extraKm = Math.max(0, distKm - minKm);
  const rawFare = baseFare + extraKm * perKm;
  const fare = Math.min(maxFare, Math.max(baseFare, Math.round(rawFare)));
  return { distance_m: Math.round(distanceMeters), distance_km: distKm, fare_amount: fare, is_free_grace: false };
}

async function getBusWalletSettings(pool) {
  const res = await pool.query('SELECT key, value FROM app_settings');
  const map = {};
  res.rows.forEach((r) => { map[r.key] = r.value; });
  let methods = DEFAULT_RECHARGE_METHODS;
  try {
    if (map.wallet_recharge_methods_json) {
      methods = { ...DEFAULT_RECHARGE_METHODS, ...JSON.parse(map.wallet_recharge_methods_json) };
    }
  } catch {}
  return {
    min_wallet: Number(map.local_bus_min_wallet ?? 50),
    auto_settle_hours: Number(map.local_bus_auto_settle_hours ?? 2),
    default_grace_m: Number(map.local_bus_default_grace_m ?? 80),
    grace_minutes: Number(map.local_bus_grace_minutes ?? 7),
    pin_max_attempts: Number(map.wallet_pin_max_attempts ?? 3),
    customer_care_phone: String(map.customer_care_phone || map.support_phone || '09600-000000'),
    recharge_methods: methods
  };
}

async function initLocalBusAndWallet(pool) {
  await pool.query(`
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE local_buses ADD COLUMN IF NOT EXISTS logo_url TEXT;
    ALTER TABLE local_buses ADD COLUMN IF NOT EXISTS bus_driver_phone VARCHAR(40);
    ALTER TABLE local_buses ADD COLUMN IF NOT EXISTS bus_driver_pass_plain VARCHAR(40);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_pin_hash TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_pin_attempts INT DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_pin_locked BOOLEAN DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_pin_updated_at TIMESTAMP;

    CREATE TABLE IF NOT EXISTS wallet_recharge_requests (
      id SERIAL PRIMARY KEY,
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method VARCHAR(30) NOT NULL,
      payment_mode VARCHAR(30) DEFAULT 'MANUAL',
      gateway_mode VARCHAR(30) DEFAULT 'MANUAL',
      amount NUMERIC(12,2) NOT NULL,
      trx_id VARCHAR(120) NOT NULL,
      sender_number VARCHAR(40),
      status VARCHAR(20) DEFAULT 'PENDING',
      admin_note TEXT,
      approved_by INT,
      created_at TIMESTAMP DEFAULT NOW(),
      processed_at TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bus_routes (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      transport_name VARCHAR(120) NOT NULL,
      start_point VARCHAR(120) DEFAULT '',
      end_point VARCHAR(120) DEFAULT '',
      base_fare NUMERIC(10,2) DEFAULT 15,
      min_km NUMERIC(10,2) DEFAULT 2,
      per_km_rate NUMERIC(10,2) DEFAULT 3,
      max_route_fare NUMERIC(10,2) DEFAULT 60,
      grace_distance_m INT DEFAULT 80,
      commission_percent NUMERIC(5,2) DEFAULT 10,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS local_buses (
      id SERIAL PRIMARY KEY,
      owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      route_id INT NOT NULL REFERENCES bus_routes(id) ON DELETE CASCADE,
      transport_name VARCHAR(120) NOT NULL,
      plate_number VARCHAR(60) UNIQUE NOT NULL,
      driver_user_id INT,
      uses_driver_app BOOLEAN DEFAULT FALSE,
      qr_version INT DEFAULT 1,
      qr_token TEXT NOT NULL,
      is_online BOOLEAN DEFAULT TRUE,
      last_lat DOUBLE PRECISION,
      last_lng DOUBLE PRECISION,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bus_trips (
      id SERIAL PRIMARY KEY,
      rider_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bus_id INT NOT NULL REFERENCES local_buses(id) ON DELETE CASCADE,
      route_id INT NOT NULL REFERENCES bus_routes(id) ON DELETE CASCADE,
      owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plate_number VARCHAR(60) NOT NULL,
      transport_name VARCHAR(120) NOT NULL,
      pickup_lat DOUBLE PRECISION NOT NULL,
      pickup_lng DOUBLE PRECISION NOT NULL,
      drop_lat DOUBLE PRECISION,
      drop_lng DOUBLE PRECISION,
      distance_m INT DEFAULT 0,
      distance_km NUMERIC(10,2) DEFAULT 0,
      fare_amount NUMERIC(10,2) DEFAULT 0,
      commission_amount NUMERIC(10,2) DEFAULT 0,
      owner_earning NUMERIC(10,2) DEFAULT 0,
      status VARCHAR(25) DEFAULT 'ACTIVE',
      scan_in_at TIMESTAMP DEFAULT NOW(),
      scan_out_at TIMESTAMP,
      auto_settle_at TIMESTAMP NOT NULL,
      settled_note TEXT
    );

    CREATE TABLE IF NOT EXISTS bus_owner_payout_accounts (
      id SERIAL PRIMARY KEY,
      owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method VARCHAR(30) NOT NULL,
      account_title VARCHAR(120) DEFAULT '',
      account_number VARCHAR(80) NOT NULL,
      bank_name VARCHAR(120) DEFAULT '',
      branch_name VARCHAR(120) DEFAULT '',
      qr_note TEXT DEFAULT '',
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bus_owner_withdraws (
      id SERIAL PRIMARY KEY,
      owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount NUMERIC(12,2) NOT NULL,
      method VARCHAR(30) NOT NULL,
      account_details_json JSONB DEFAULT '{}'::jsonb,
      status VARCHAR(20) DEFAULT 'PENDING',
      admin_trx_id VARCHAR(120),
      admin_note TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      processed_at TIMESTAMP
    );
  `);

  const defaults = [
    ['wallet_recharge_methods_json', JSON.stringify(DEFAULT_RECHARGE_METHODS)],
    ['local_bus_min_wallet', '50'],
    ['local_bus_auto_settle_hours', '2'],
    ['local_bus_default_grace_m', '80'],
    ['local_bus_grace_minutes', '7'],
    ['wallet_pin_max_attempts', '3'],
    ['customer_care_phone', '09600-000000']
  ];
  for (const [k, v] of defaults) {
    await pool.query('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [k, v]);
  }
}
async function ensureWallet(client, userId) {
  const chk = await client.query('SELECT * FROM wallets WHERE user_id = $1', [userId]);
  if (chk.rows.length) return chk.rows[0];
  return (await client.query('INSERT INTO wallets (user_id, balance, total_earned, total_withdrawn) VALUES ($1, 0, 0, 0) RETURNING *', [userId])).rows[0];
}

async function verifyRiderPin(pool, userId, rawPin, cfg) {
  const uRes = await pool.query('SELECT wallet_pin_hash, wallet_pin_attempts, wallet_pin_locked FROM users WHERE id = $1', [userId]);
  const u = uRes.rows[0];
  if (!u) return { ok: false, status: 404, error: 'User not found' };
  if (u.wallet_pin_locked) {
    return { ok: false, status: 423, locked: true, customer_care_phone: cfg.customer_care_phone, error: `আপনার Wallet PIN লক হয়ে গেছে! নতুন PIN সেট করতে কাস্টমার কেয়ারে কল করুন: ${cfg.customer_care_phone}` };
  }
  if (!u.wallet_pin_hash) return { ok: false, status: 400, no_pin: true, error: 'প্রথমে ৪ ডিজিটের Wallet PIN সেট করুন।' };
  const match = await bcrypt.compare(String(rawPin || '').trim(), u.wallet_pin_hash);
  if (!match) {
    const nextAtt = Number(u.wallet_pin_attempts || 0) + 1;
    const isLocked = nextAtt >= cfg.pin_max_attempts;
    await pool.query('UPDATE users SET wallet_pin_attempts = $1, wallet_pin_locked = $2 WHERE id = $3', [nextAtt, isLocked, userId]);
    if (isLocked) {
      return { ok: false, status: 423, locked: true, customer_care_phone: cfg.customer_care_phone, error: `পরপর ভুল PIN দেওয়ায় লক হয়ে গেছে! কাস্টমার কেয়ারে কল করুন: ${cfg.customer_care_phone}` };
    }
    const rem = cfg.pin_max_attempts - nextAtt;
    return { ok: false, status: 400, remaining: rem, customer_care_phone: cfg.customer_care_phone, error: `ভুল PIN! আর ${rem} বার সুযোগ আছে। ভুলে গেলে কল করুন: ${cfg.customer_care_phone}` };
  }
  if (u.wallet_pin_attempts > 0) await pool.query('UPDATE users SET wallet_pin_attempts = 0 WHERE id = $1', [userId]);
  return { ok: true };
}

function registerLocalBusAndWalletRoutes(app, { pool, redis, io, auth, haversineKm }) {
  app.get('/bus-owner', (req, res) => res.sendFile(path.join(__dirname, 'bus-owner-portal.html')));

  app.get('/api/wallet/status', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const w = await ensureWallet(pool, req.user.id);
      const u = (await pool.query('SELECT wallet_pin_hash, wallet_pin_attempts, wallet_pin_locked FROM users WHERE id = $1', [req.user.id])).rows[0] || {};
      const recharges = (await pool.query('SELECT id, method, gateway_mode, amount, trx_id, sender_number, status, admin_note, created_at, processed_at FROM wallet_recharge_requests WHERE user_id = $1 ORDER BY id DESC LIMIT 25', [req.user.id])).rows;
      const transactions = (await pool.query('SELECT id, type, amount, balance_after, description, created_at FROM wallet_transactions WHERE user_id = $1 ORDER BY id DESC LIMIT 30', [req.user.id])).rows;
      res.json({
        balance: Number(w.balance || 0),
        has_pin: Boolean(u.wallet_pin_hash),
        pin_locked: Boolean(u.wallet_pin_locked),
        pin_attempts: Number(u.wallet_pin_attempts || 0),
        max_attempts: cfg.pin_max_attempts,
        customer_care_phone: cfg.customer_care_phone,
        local_bus_min_wallet: cfg.min_wallet,
        recharge_methods: cfg.recharge_methods,
        recharges,
        transactions
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/wallet/pin/set', auth(['RIDER']), async (req, res) => {
    try {
      const pin = String(req.body.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return res.status(400).json({ error: '৪ ডিজিটের সংখ্যা দিন (যেমন: 1234)' });
      const u = (await pool.query('SELECT wallet_pin_hash FROM users WHERE id = $1', [req.user.id])).rows[0];
      if (u?.wallet_pin_hash) return res.status(400).json({ error: 'PIN আগে থেকেই সেট করা আছে। পরিবর্তন করতে Change PIN ব্যবহার করুন।' });
      const hash = await bcrypt.hash(pin, 10);
      await pool.query('UPDATE users SET wallet_pin_hash = $1, wallet_pin_attempts = 0, wallet_pin_locked = FALSE, wallet_pin_updated_at = NOW() WHERE id = $2', [hash, req.user.id]);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/wallet/pin/verify', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const chk = await verifyRiderPin(pool, req.user.id, req.body.pin, cfg);
      if (!chk.ok) return res.status(chk.status).json(chk);
      res.json({ valid: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/wallet/pin/change', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const newPin = String(req.body.new_pin || '').trim();
      if (!/^\d{4}$/.test(newPin)) return res.status(400).json({ error: 'নতুন PIN অবশ্যই ৪ ডিজিটের হতে হবে।' });
      const chk = await verifyRiderPin(pool, req.user.id, req.body.old_pin, cfg);
      if (!chk.ok) return res.status(chk.status).json(chk);
      const hash = await bcrypt.hash(newPin, 10);
      await pool.query('UPDATE users SET wallet_pin_hash = $1, wallet_pin_attempts = 0, wallet_pin_locked = FALSE, wallet_pin_updated_at = NOW() WHERE id = $2', [hash, req.user.id]);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/wallet/recharge-request', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const method = String(req.body.method || '').toUpperCase();
      const amount = Number(req.body.amount || 0);
      const trxId = String(req.body.trx_id || '').trim();
      const senderNum = String(req.body.sender_number || '').trim();
      if (!['BKASH', 'NAGAD', 'ROCKET', 'BANGLA_QR'].includes(method)) return res.status(400).json({ error: 'সঠিক পেমেন্ট মেথড নির্বাচন করুন' });
      if (amount < 10) return res.status(400).json({ error: 'সর্বনিম্ন ১০ টাকা রিচার্জ করতে হবে' });
      if (trxId.length < 4) return res.status(400).json({ error: 'সঠিক Transaction ID (TrxID) লিখুন' });
      const dup = await pool.query("SELECT id FROM wallet_recharge_requests WHERE UPPER(trx_id) = UPPER($1) AND status IN ('PENDING','APPROVED')", [trxId]);
      if (dup.rows.length) return res.status(400).json({ error: 'এই TrxID আগেই ব্যবহার করা হয়েছে!' });
      const row = (await pool.query(
        'INSERT INTO wallet_recharge_requests (user_id, method, payment_mode, gateway_mode, amount, trx_id, sender_number) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [req.user.id, method, req.body.payment_mode || 'MANUAL', cfg.recharge_methods.gateway_mode || 'MANUAL', amount, trxId, senderNum]
      )).rows[0];
      io.emit('wallet_recharge_new', row);
      res.json({ recharge: row });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/bus/live', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const w = await ensureWallet(pool, req.user.id);
      const balance = Number(w.balance || 0);
      const activeTrip = (await pool.query("SELECT bt.*, br.name AS route_name, br.base_fare, br.min_km, br.per_km_rate, br.max_route_fare, br.grace_distance_m FROM bus_trips bt JOIN bus_routes br ON bt.route_id = br.id WHERE bt.rider_id = $1 AND bt.status = 'ACTIVE' ORDER BY bt.id DESC LIMIT 1", [req.user.id])).rows[0] || null;
      const busesRows = (await pool.query('SELECT b.id, b.transport_name, b.logo_url, b.plate_number, b.driver_user_id, b.uses_driver_app, b.is_online, r.id AS route_id, r.name AS route_name, r.start_point, r.end_point, r.base_fare, r.min_km, r.per_km_rate, r.max_route_fare, r.grace_distance_m FROM local_buses b JOIN bus_routes r ON b.route_id = r.id WHERE b.is_online = TRUE AND r.is_active = TRUE ORDER BY b.id DESC')).rows;
      const buses = [];
      for (const b of busesRows) {
        let lat = null, lng = null, hasLiveGps = false;
        if (b.uses_driver_app && b.driver_user_id && redis) {
          try {
            const raw = await redis.get(`driver:loc:${b.driver_user_id}`);
            if (raw) {
              const loc = JSON.parse(raw);
              if (loc?.lat && loc?.lng) { lat = Number(loc.lat); lng = Number(loc.lng); hasLiveGps = true; }
            }
          } catch {}
        }
        buses.push({ ...b, lat, lng, has_live_gps: hasLiveGps });
      }
      const routes = (await pool.query('SELECT * FROM bus_routes WHERE is_active = TRUE ORDER BY id DESC')).rows;
      res.json({ eligible: balance >= cfg.min_wallet, min_wallet: cfg.min_wallet, balance, active_trip: activeTrip, buses, routes });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/bus/scan-in', auth(['RIDER']), async (req, res) => {
    try {
      const cfg = await getBusWalletSettings(pool);
      const lat = Number(req.body.lat || 0), lng = Number(req.body.lng || 0);
      if (!lat || !lng) return res.status(400).json({ error: 'আপনার Current GPS Location পাওয়া যায়নি! লোকেশন অন করে আবার চেষ্টা করুন।' });
      const parsed = verifyBusQrToken(req.body.qr_data);
      if (!parsed) return res.status(400).json({ error: 'অবৈধ বা নকল বাস QR কোড!' });
      const w = await ensureWallet(pool, req.user.id);
      if (Number(w.balance || 0) < cfg.min_wallet) {
        return res.status(402).json({ error: `লোকাল বাস ব্যবহার করতে কমপক্ষে ৳${cfg.min_wallet} ব্যালেন্স থাকতে হবে।` });
      }
      const existing = await pool.query("SELECT id FROM bus_trips WHERE rider_id = $1 AND status = 'ACTIVE'", [req.user.id]);
      if (existing.rows.length) return res.status(400).json({ error: 'আপনার একটি বাস ট্রিপ আগে থেকেই চলমান আছে! নামার সময় QR স্ক্যান করুন।' });
      const bus = (await pool.query('SELECT b.*, r.is_active AS route_active, r.name AS route_name FROM local_buses b JOIN bus_routes r ON b.route_id = r.id WHERE b.id = $1 AND b.qr_token = $2', [parsed.busId, parsed.raw])).rows[0];
      if (!bus || !bus.route_active) return res.status(404).json({ error: 'এই বাস বা রুটটি বর্তমানে সক্রিয় নয়।' });
      const hours = Math.max(1, Number(cfg.auto_settle_hours || 2));
      const trip = (await pool.query(
        `INSERT INTO bus_trips (rider_id, bus_id, route_id, owner_id, plate_number, transport_name, pickup_lat, pickup_lng, status, auto_settle_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ACTIVE', NOW() + ($9 || ' hours')::interval) RETURNING *`,
        [req.user.id, bus.id, bus.route_id, bus.owner_id, bus.plate_number, bus.transport_name, lat, lng, String(hours)]
      )).rows[0];
      res.json({ trip, route_name: bus.route_name });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/bus/scan-out/preview', auth(['RIDER']), async (req, res) => {
    try {
      const lat = Number(req.body.lat || 0), lng = Number(req.body.lng || 0);
      if (!lat || !lng) return res.status(400).json({ error: 'বর্তমান লোকেশন পাওয়া যায়নি!' });
      const parsed = verifyBusQrToken(req.body.qr_data);
      if (!parsed) return res.status(400).json({ error: 'সঠিক বাসের QR কোড স্ক্যান করুন!' });
      const trip = (await pool.query("SELECT bt.*, br.name AS route_name, br.base_fare, br.min_km, br.per_km_rate, br.max_route_fare, br.grace_distance_m FROM bus_trips bt JOIN bus_routes br ON bt.route_id = br.id WHERE bt.rider_id = $1 AND bt.status = 'ACTIVE' ORDER BY bt.id DESC LIMIT 1", [req.user.id])).rows[0];
      if (!trip) return res.status(404).json({ error: 'কোনো চলমান বাস ট্রিপ পাওয়া যায়নি।' });
      if (Number(trip.bus_id) !== parsed.busId) return res.status(400).json({ error: `আপনি ${trip.plate_number} বাসে উঠেছিলেন—নামার সময় একই বাসের QR স্ক্যান করুন!` });
      const distMeters = haversineKm(trip.pickup_lat, trip.pickup_lng, lat, lng) * 1000;
      const cfg = await getBusWalletSettings(pool);
      const breakdown = calcLocalBusFare(distMeters, trip, trip.scan_in_at, cfg.grace_minutes);
      res.json({ trip_id: trip.id, transport_name: trip.transport_name, plate_number: trip.plate_number, route_name: trip.route_name, ...breakdown });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/bus/scan-out/confirm', auth(['RIDER']), async (req, res) => {
    const client = await pool.connect();
    try {
      const cfg = await getBusWalletSettings(pool);
      const lat = Number(req.body.lat || 0), lng = Number(req.body.lng || 0);
      if (!lat || !lng) throw new Error('বর্তমান লোকেশন পাওয়া যায়নি!');
      await client.query('BEGIN');
      const trip = (await client.query("SELECT bt.*, br.base_fare, br.min_km, br.per_km_rate, br.max_route_fare, br.grace_distance_m, br.commission_percent FROM bus_trips bt JOIN bus_routes br ON bt.route_id = br.id WHERE bt.id = $1 AND bt.rider_id = $2 AND bt.status = 'ACTIVE' FOR UPDATE", [req.body.trip_id, req.user.id])).rows[0];
      if (!trip) throw new Error('ট্রিপ পাওয়া যায়নি বা আগেই সম্পন্ন হয়েছে।');
      const distMeters = haversineKm(trip.pickup_lat, trip.pickup_lng, lat, lng) * 1000;
      const bd = calcLocalBusFare(distMeters, trip, trip.scan_in_at, cfg.grace_minutes);
      if (!bd.is_free_grace && bd.fare_amount > 0) {
        const pinChk = await verifyRiderPin(pool, req.user.id, req.body.pin, cfg);
        if (!pinChk.ok) { await client.query('ROLLBACK'); return res.status(pinChk.status).json(pinChk); }
      }
      let comm = 0, ownerEarn = 0, riderNewBal = null;
      if (bd.fare_amount > 0) {
        const rw = await ensureWallet(client, req.user.id);
        riderNewBal = Number((Number(rw.balance || 0) - bd.fare_amount).toFixed(2));
        await client.query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [riderNewBal, req.user.id]);
        await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [req.user.id, 'BUS_FARE', -bd.fare_amount, riderNewBal, `${trip.transport_name} (${trip.plate_number}) - ${bd.distance_km} km`]);
        comm = Number(((bd.fare_amount * Number(trip.commission_percent || 10)) / 100).toFixed(2));
        ownerEarn = Number((bd.fare_amount - comm).toFixed(2));
        const ow = await ensureWallet(client, trip.owner_id);
        const ownerNewBal = Number((Number(ow.balance || 0) + ownerEarn).toFixed(2));
        await client.query('UPDATE wallets SET balance = $1, total_earned = total_earned + $2 WHERE user_id = $3', [ownerNewBal, ownerEarn, trip.owner_id]);
        await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [trip.owner_id, 'BUS_EARNING', ownerEarn, ownerNewBal, `Bus ${trip.plate_number} Trip #${trip.id} (Comm ৳${comm})`]);
      }
      const status = bd.is_free_grace ? 'CANCELLED_FREE' : 'COMPLETED';
      const updated = (await client.query('UPDATE bus_trips SET drop_lat=$1, drop_lng=$2, distance_m=$3, distance_km=$4, fare_amount=$5, commission_amount=$6, owner_earning=$7, status=$8, scan_out_at=NOW(), settled_note=$9 WHERE id=$10 RETURNING *', [lat, lng, bd.distance_m, bd.distance_km, bd.fare_amount, comm, ownerEarn, status, bd.is_free_grace ? 'Free exit within grace distance' : 'Rider PIN confirmed', trip.id])).rows[0];
      await client.query('COMMIT');
      io.to(`bus_owner_${trip.owner_id}`).emit('bus_trip_completed', updated);
      res.json({ trip: updated, wallet_balance: riderNewBal, breakdown: bd });
    } catch (e) { await client.query('ROLLBACK'); res.status(400).json({ error: e.message }); } finally { client.release(); }
  });
  app.post('/api/bus/forgot-scan-out', auth(['RIDER']), async (req, res) => {
    const client = await pool.connect();
    try {
      const cfg = await getBusWalletSettings(pool);
      const pinChk = await verifyRiderPin(pool, req.user.id, req.body.pin, cfg);
      if (!pinChk.ok) { client.release(); return res.status(pinChk.status).json(pinChk); }
      await client.query('BEGIN');
      const trip = (await client.query("SELECT bt.*, br.max_route_fare, br.commission_percent FROM bus_trips bt JOIN bus_routes br ON bt.route_id = br.id WHERE bt.id = $1 AND bt.rider_id = $2 AND bt.status = 'ACTIVE' FOR UPDATE", [req.body.trip_id, req.user.id])).rows[0];
      if (!trip) throw new Error('চলমান বাস ট্রিপ পাওয়া যায়নি।');
      const fare = Number(trip.max_route_fare || 60);
      const rw = await ensureWallet(client, req.user.id);
      const riderNewBal = Number((Number(rw.balance || 0) - fare).toFixed(2));
      await client.query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [riderNewBal, req.user.id]);
      await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [req.user.id, 'BUS_MAX_FORGOT', -fare, riderNewBal, `${trip.transport_name} (${trip.plate_number}) Forgot Scan-Out`]);
      const comm = Number(((fare * Number(trip.commission_percent || 10)) / 100).toFixed(2));
      const ownerEarn = Number((fare - comm).toFixed(2));
      const ow = await ensureWallet(client, trip.owner_id);
      const ownerNewBal = Number((Number(ow.balance || 0) + ownerEarn).toFixed(2));
      await client.query('UPDATE wallets SET balance = $1, total_earned = total_earned + $2 WHERE user_id = $3', [ownerNewBal, ownerEarn, trip.owner_id]);
      await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [trip.owner_id, 'BUS_EARNING', ownerEarn, ownerNewBal, `Bus ${trip.plate_number} Trip #${trip.id} (Max Fare)`]);
      const updated = (await client.query("UPDATE bus_trips SET fare_amount=$1, commission_amount=$2, owner_earning=$3, status='COMPLETED', scan_out_at=NOW(), settled_note='Rider closed (forgot scan-out)' WHERE id=$4 RETURNING *", [fare, comm, ownerEarn, trip.id])).rows[0];
      await client.query('COMMIT');
      io.to(`bus_owner_${trip.owner_id}`).emit('bus_trip_completed', updated);
      res.json({ trip: updated, wallet_balance: riderNewBal, breakdown: { is_free_grace: false, distance_km: 0, fare_amount: fare } });
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); res.status(400).json({ error: e.message }); } finally { client.release(); }
  });
  app.get('/api/admin/bus-wallet/overview', auth(['ADMIN']), async (req, res) => {
    try {
      const settings = await getBusWalletSettings(pool);
      const recharges = (await pool.query('SELECT r.*, u.name AS user_name, u.phone AS user_phone, COALESCE(w.balance,0) AS current_balance FROM wallet_recharge_requests r JOIN users u ON r.user_id = u.id LEFT JOIN wallets w ON u.id = w.user_id ORDER BY r.id DESC LIMIT 100')).rows;
      const bus_owners = (await pool.query("SELECT u.id, u.name, u.phone, u.email, u.is_active, COALESCE(w.balance,0) AS balance, COALESCE(w.total_earned,0) AS total_earned, COALESCE(w.total_withdrawn,0) AS total_withdrawn, (SELECT COUNT(*) FROM local_buses b WHERE b.owner_id = u.id) AS bus_count FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.role = 'BUS_OWNER' ORDER BY u.id DESC")).rows;
      const routes = (await pool.query('SELECT * FROM bus_routes ORDER BY id DESC')).rows;
      const buses = (await pool.query('SELECT b.*, u.name AS owner_name, u.phone AS owner_phone, r.name AS route_name FROM local_buses b JOIN users u ON b.owner_id = u.id JOIN bus_routes r ON b.route_id = r.id ORDER BY b.id DESC')).rows;
      const bus_withdraws = (await pool.query('SELECT bw.*, u.name AS owner_name, u.phone AS owner_phone FROM bus_owner_withdraws bw JOIN users u ON bw.owner_id = u.id ORDER BY bw.id DESC LIMIT 100')).rows;
      const bus_trips = (await pool.query('SELECT bt.*, u.name AS rider_name, u.phone AS rider_phone FROM bus_trips bt JOIN users u ON bt.rider_id = u.id ORDER BY bt.id DESC LIMIT 100')).rows;
      const riders_pin_list = (await pool.query("SELECT u.id, u.name, u.phone, (u.wallet_pin_hash IS NOT NULL) AS has_pin, u.wallet_pin_locked, u.wallet_pin_attempts, COALESCE(w.balance,0) AS balance FROM users u LEFT JOIN wallets w ON u.id = w.user_id WHERE u.role = 'RIDER' ORDER BY u.wallet_pin_locked DESC, u.id DESC LIMIT 120")).rows;
      res.json({ settings, recharges, bus_owners, routes, buses, bus_withdraws, bus_trips, riders_pin_list });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.put('/api/admin/bus-wallet/settings', auth(['ADMIN']), async (req, res) => {
    try {
      const pairs = [
        ['local_bus_min_wallet', String(req.body.min_wallet ?? 50)],
        ['local_bus_auto_settle_hours', String(req.body.auto_settle_hours ?? 2)],
        ['local_bus_default_grace_m', String(req.body.default_grace_m ?? 80)],
        ['local_bus_grace_minutes', String(req.body.grace_minutes ?? 7)],
        ['wallet_pin_max_attempts', String(req.body.pin_max_attempts ?? 3)],
        ['customer_care_phone', String(req.body.customer_care_phone || '09600-000000')],
        ['wallet_recharge_methods_json', JSON.stringify(req.body.recharge_methods || DEFAULT_RECHARGE_METHODS)]
      ];
      for (const [k, v] of pairs) await pool.query('INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [k, v]);
      res.json(await getBusWalletSettings(pool));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/wallet-recharges/:id/approve', auth(['ADMIN']), async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const rr = (await client.query("SELECT * FROM wallet_recharge_requests WHERE id = $1 AND status = 'PENDING' FOR UPDATE", [req.params.id])).rows[0];
      if (!rr) throw new Error('রিকোয়েস্ট পাওয়া যায়নি বা আগেই প্রসেস হয়েছে');
      const w = await ensureWallet(client, rr.user_id);
      const newBal = Number((Number(w.balance || 0) + Number(rr.amount)).toFixed(2));
      await client.query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [newBal, rr.user_id]);
      await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [rr.user_id, 'WALLET_RECHARGE', Number(rr.amount), newBal, `Recharge via ${rr.method} (TrxID: ${rr.trx_id})`]);
      const updated = (await client.query("UPDATE wallet_recharge_requests SET status='APPROVED', admin_note=$1, approved_by=$2, processed_at=NOW() WHERE id=$3 RETURNING *", [req.body.admin_note || 'Approved', req.user.id, rr.id])).rows[0];
      await client.query('COMMIT');
      io.to(`rider_${rr.user_id}`).emit('wallet_recharged', { amount: Number(rr.amount), balance: newBal, recharge: updated });
      res.json({ recharge: updated, balance: newBal });
    } catch (e) { await client.query('ROLLBACK'); res.status(400).json({ error: e.message }); } finally { client.release(); }
  });

  app.post('/api/admin/wallet-recharges/:id/reject', auth(['ADMIN']), async (req, res) => {
    try {
      const r = (await pool.query("UPDATE wallet_recharge_requests SET status='REJECTED', admin_note=$1, approved_by=$2, processed_at=NOW() WHERE id=$3 AND status='PENDING' RETURNING *", [req.body.admin_note || 'Invalid TrxID', req.user.id, req.params.id])).rows[0];
      if (!r) return res.status(400).json({ error: 'Not pending' });
      res.json({ recharge: r });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/users/:id/reset-wallet-pin', auth(['ADMIN']), async (req, res) => {
    try {
      const customPin = String(req.body.new_pin || '').trim();
      if (customPin && !/^\d{4}$/.test(customPin)) return res.status(400).json({ error: 'নতুন PIN ৪ ডিজিটের হতে হবে (অথবা খালি রাখুন)' });
      const hash = customPin ? await bcrypt.hash(customPin, 10) : null;
      await pool.query('UPDATE users SET wallet_pin_hash = $1, wallet_pin_attempts = 0, wallet_pin_locked = FALSE, wallet_pin_updated_at = NOW() WHERE id = $2', [hash, req.params.id]);
      res.json({ success: true, mode: customPin ? 'SET_CUSTOM' : 'CLEARED_UNLOCKED' });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/bus-owners', auth(['ADMIN']), async (req, res) => {
    try {
      const { name, phone, email, password } = req.body;
      if (!name || !phone || !password) return res.status(400).json({ error: 'Name, Phone, Password প্রয়োজন' });
      const hash = await bcrypt.hash(String(password), 10);
      const u = (await pool.query("INSERT INTO users (name, phone, email, password_hash, role, is_active) VALUES ($1,$2,$3,$4,'BUS_OWNER',TRUE) RETURNING id, name, phone, email, role, is_active", [name.trim(), phone.trim(), email ? email.trim().toLowerCase() : null, hash])).rows[0];
      await ensureWallet(pool, u.id);
      res.json({ owner: u });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/admin/bus-owners/:id/toggle', auth(['ADMIN']), async (req, res) => {
    try {
      const r = (await pool.query("UPDATE users SET is_active = NOT is_active WHERE id = $1 AND role = 'BUS_OWNER' RETURNING id, is_active", [req.params.id])).rows[0];
      res.json({ owner: r });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/bus-routes', auth(['ADMIN']), async (req, res) => {
    try {
      const b = req.body;
      const r = (await pool.query('INSERT INTO bus_routes (name, transport_name, start_point, end_point, base_fare, min_km, per_km_rate, max_route_fare, grace_distance_m, commission_percent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *', [b.name, b.transport_name, b.start_point || '', b.end_point || '', Number(b.base_fare || 15), Number(b.min_km || 2), Number(b.per_km_rate || 3), Number(b.max_route_fare || 60), Number(b.grace_distance_m || 80), Number(b.commission_percent || 10)])).rows[0];
      res.json({ route: r });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.put('/api/admin/bus-routes/:id', auth(['ADMIN']), async (req, res) => {
    try {
      const b = req.body;
      const r = (await pool.query('UPDATE bus_routes SET name=$1, transport_name=$2, start_point=$3, end_point=$4, base_fare=$5, min_km=$6, per_km_rate=$7, max_route_fare=$8, grace_distance_m=$9, commission_percent=$10, is_active=COALESCE($11,is_active) WHERE id=$12 RETURNING *', [b.name, b.transport_name, b.start_point || '', b.end_point || '', Number(b.base_fare), Number(b.min_km), Number(b.per_km_rate), Number(b.max_route_fare), Number(b.grace_distance_m), Number(b.commission_percent), b.is_active, req.params.id])).rows[0];
      res.json({ route: r });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.delete('/api/admin/bus-routes/:id', auth(['ADMIN']), async (req, res) => {
    await pool.query('DELETE FROM bus_routes WHERE id=$1', [req.params.id]);
    res.json({ deleted: true });
  });

  async function createBusDriverAccount(busId, plate, transportName) {
    const drvPhone = `01999${String(busId).padStart(6, '0')}`;
    const drvPass = `bus${Math.floor(1000 + Math.random() * 9000)}`;
    const hash = await bcrypt.hash(drvPass, 10);
    let u = (await pool.query("SELECT id FROM users WHERE phone=$1 AND role='DRIVER' LIMIT 1", [drvPhone])).rows[0];
    if (!u) {
      u = (await pool.query("INSERT INTO users (name, phone, password_hash, role, vehicle_key, is_active) VALUES ($1,$2,$3,'DRIVER','LOCAL_BUS',TRUE) RETURNING id", [`${transportName} (${plate})`, drvPhone, hash])).rows[0];
      await ensureWallet(pool, u.id);
      await pool.query("INSERT INTO driver_profiles (user_id, vehicle_type, vehicle_model, plate_number, verification_status, is_approved) VALUES ($1,'LOCAL_BUS',$2,$3,'APPROVED',TRUE) ON CONFLICT DO NOTHING", [u.id, transportName, plate]);
    } else {
      await pool.query('UPDATE users SET password_hash=$1, is_active=TRUE WHERE id=$2', [hash, u.id]);
    }
    return { driverUserId: u.id, drvPhone, drvPass };
  }

  app.delete('/api/admin/bus-owners/:id', auth(['ADMIN']), async (req, res) => {
    await pool.query("DELETE FROM users WHERE id=$1 AND role='BUS_OWNER'", [req.params.id]);
    res.json({ deleted: true });
  });

  app.delete('/api/admin/buses/:id', auth(['ADMIN']), async (req, res) => {
    await pool.query('DELETE FROM local_buses WHERE id=$1', [req.params.id]);
    res.json({ deleted: true });
  });

  app.post('/api/admin/buses', auth(['ADMIN']), async (req, res) => {
    try {
      const { owner_id, route_id, transport_name, plate_number, driver_user_id, uses_driver_app, logo_url } = req.body;
      const plate = String(plate_number || '').trim().toUpperCase();
      const trans = transport_name || 'Zoddir Bus';
      if (!owner_id || !route_id || !plate) return res.status(400).json({ error: 'Owner, Route ও Number Plate দিন' });
      const ins = (await pool.query("INSERT INTO local_buses (owner_id, route_id, transport_name, plate_number, driver_user_id, uses_driver_app, logo_url, qr_token) VALUES ($1,$2,$3,$4,$5,$6,$7,'TEMP') RETURNING *", [Number(owner_id), Number(route_id), trans, plate, driver_user_id ? Number(driver_user_id) : null, Boolean(uses_driver_app), logo_url || null])).rows[0];
      const qr = signBusQrToken(ins.id, ins.plate_number, 1);
      let bus = (await pool.query('UPDATE local_buses SET qr_token=$1 WHERE id=$2 RETURNING *', [qr, ins.id])).rows[0];
      if (Boolean(uses_driver_app) && !driver_user_id) {
        const drv = await createBusDriverAccount(bus.id, plate, trans);
        bus = (await pool.query('UPDATE local_buses SET driver_user_id=$1, bus_driver_phone=$2, bus_driver_pass_plain=$3 WHERE id=$4 RETURNING *', [drv.driverUserId, drv.drvPhone, drv.drvPass, bus.id])).rows[0];
      }
      res.json({ bus });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/admin/buses/:id/gen-driver', auth(['ADMIN']), async (req, res) => {
    try {
      const cur = (await pool.query('SELECT * FROM local_buses WHERE id=$1', [req.params.id])).rows[0];
      if (!cur) return res.status(404).json({ error: 'Bus not found' });
      const drv = await createBusDriverAccount(cur.id, cur.plate_number, cur.transport_name);
      const bus = (await pool.query('UPDATE local_buses SET driver_user_id=$1, uses_driver_app=TRUE, bus_driver_phone=$2, bus_driver_pass_plain=$3 WHERE id=$4 RETURNING *', [drv.driverUserId, drv.drvPhone, drv.drvPass, cur.id])).rows[0];
      res.json({ bus });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/buses/:id/regenerate-qr', auth(['ADMIN']), async (req, res) => {
    try {
      const cur = (await pool.query('SELECT * FROM local_buses WHERE id=$1', [req.params.id])).rows[0];
      if (!cur) return res.status(404).json({ error: 'Bus not found' });
      const nextVer = Number(cur.qr_version || 1) + 1;
      const qr = signBusQrToken(cur.id, cur.plate_number, nextVer);
      const bus = (await pool.query('UPDATE local_buses SET qr_version=$1, qr_token=$2 WHERE id=$3 RETURNING *', [nextVer, qr, cur.id])).rows[0];
      res.json({ bus });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/bus-withdraws/:id/approve', auth(['ADMIN']), async (req, res) => {
    try {
      const r = (await pool.query("UPDATE bus_owner_withdraws SET status='APPROVED', admin_trx_id=$1, admin_note=$2, processed_at=NOW() WHERE id=$3 AND status='PENDING' RETURNING *", [req.body.admin_trx_id || 'PAID', req.body.admin_note || 'Paid by Admin', req.params.id])).rows[0];
      if (!r) return res.status(400).json({ error: 'Already processed' });
      res.json({ withdraw: r });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/bus-withdraws/:id/reject', auth(['ADMIN']), async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const w = (await client.query("SELECT * FROM bus_owner_withdraws WHERE id=$1 AND status='PENDING' FOR UPDATE", [req.params.id])).rows[0];
      if (!w) throw new Error('Already processed');
      const ow = await ensureWallet(client, w.owner_id);
      const newBal = Number((Number(ow.balance || 0) + Number(w.amount)).toFixed(2));
      await client.query('UPDATE wallets SET balance=$1, total_withdrawn=GREATEST(0, total_withdrawn - $2) WHERE user_id=$3', [newBal, Number(w.amount), w.owner_id]);
      await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [w.owner_id, 'WITHDRAW_REFUND', Number(w.amount), newBal, `Withdraw #${w.id} Rejected Refund`]);
      const upd = (await client.query("UPDATE bus_owner_withdraws SET status='REJECTED', admin_note=$1, processed_at=NOW() WHERE id=$2 RETURNING *", [req.body.admin_note || 'Rejected', w.id])).rows[0];
      await client.query('COMMIT');
      res.json({ withdraw: upd });
    } catch (e) { await client.query('ROLLBACK'); res.status(400).json({ error: e.message }); } finally { client.release(); }
  });

  app.post('/api/bus-owner/login', async (req, res) => {
    try {
      const iden = String(req.body.identifier || req.body.phone || '').trim();
      const pass = String(req.body.password || '');
      const u = (await pool.query("SELECT * FROM users WHERE role = 'BUS_OWNER' AND (phone = $1 OR LOWER(email) = LOWER($1)) LIMIT 1", [iden])).rows[0];
      if (!u || !(await bcrypt.compare(pass, u.password_hash))) return res.status(401).json({ error: 'ভুল ফোন/ইমেইল অথবা পাসওয়ার্ড!' });
      if (!u.is_active) return res.status(403).json({ error: 'আপনার বাস মালিক অ্যাকাউন্ট সাসপেন্ড রয়েছে!' });
      const token = jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '30d' });
      res.json({ token, owner: { id: u.id, name: u.name, phone: u.phone, email: u.email } });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.get('/api/bus-owner/dashboard', auth(['BUS_OWNER']), async (req, res) => {
    try {
      const wallet = await ensureWallet(pool, req.user.id);
      const owner = (await pool.query('SELECT id, name, phone, email FROM users WHERE id=$1', [req.user.id])).rows[0];
      const busesRows = (await pool.query("SELECT b.*, r.name AS route_name, r.max_route_fare, COALESCE((SELECT SUM(owner_earning) FROM bus_trips t WHERE t.bus_id=b.id AND t.status IN ('COMPLETED','AUTO_SETTLED')),0) AS total_earning, COALESCE((SELECT SUM(owner_earning) FROM bus_trips t WHERE t.bus_id=b.id AND t.status IN ('COMPLETED','AUTO_SETTLED') AND (t.scan_in_at + INTERVAL '6 hours')::date=(NOW()+INTERVAL '6 hours')::date),0) AS today_earning, COALESCE((SELECT COUNT(*) FROM bus_trips t WHERE t.bus_id=b.id AND t.status IN ('COMPLETED','AUTO_SETTLED')),0) AS trip_count FROM local_buses b JOIN bus_routes r ON b.route_id=r.id WHERE b.owner_id=$1 ORDER BY b.id DESC", [req.user.id])).rows;
      const buses = [];
      for (const b of busesRows) {
        let lat = null, lng = null, hasLiveGps = false;
        if (b.uses_driver_app && b.driver_user_id && redis) {
          try { const loc = JSON.parse((await redis.get(`driver:loc:${b.driver_user_id}`)) || 'null'); if (loc?.lat && loc?.lng) { lat = Number(loc.lat); lng = Number(loc.lng); hasLiveGps = true; } } catch {}
        }
        buses.push({ ...b, lat, lng, has_live_gps: hasLiveGps });
      }
      const trips = (await pool.query('SELECT id, plate_number, transport_name, distance_km, fare_amount, commission_amount, owner_earning, status, scan_in_at, scan_out_at, settled_note FROM bus_trips WHERE owner_id=$1 ORDER BY id DESC LIMIT 50', [req.user.id])).rows;
      const payout_accounts = (await pool.query('SELECT * FROM bus_owner_payout_accounts WHERE owner_id=$1 ORDER BY id DESC', [req.user.id])).rows;
      const withdraws = (await pool.query('SELECT * FROM bus_owner_withdraws WHERE owner_id=$1 ORDER BY id DESC LIMIT 30', [req.user.id])).rows;
      res.json({ owner, wallet, buses, trips, payout_accounts, withdraws });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/bus-owner/buses/:id/toggle-online', auth(['BUS_OWNER']), async (req, res) => {
    const r = (await pool.query('UPDATE local_buses SET is_online = NOT is_online WHERE id=$1 AND owner_id=$2 RETURNING *', [req.params.id, req.user.id])).rows[0];
    res.json({ bus: r });
  });

  app.post('/api/bus-owner/payout-accounts', auth(['BUS_OWNER']), async (req, res) => {
    try {
      const b = req.body;
      const r = (await pool.query('INSERT INTO bus_owner_payout_accounts (owner_id, method, account_title, account_number, bank_name, branch_name, qr_note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [req.user.id, b.method, b.account_title || '', b.account_number, b.bank_name || '', b.branch_name || '', b.qr_note || ''])).rows[0];
      res.json({ account: r });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.delete('/api/bus-owner/payout-accounts/:id', auth(['BUS_OWNER']), async (req, res) => {
    await pool.query('DELETE FROM bus_owner_payout_accounts WHERE id=$1 AND owner_id=$2', [req.params.id, req.user.id]);
    res.json({ deleted: true });
  });

  app.post('/api/bus-owner/withdraw', auth(['BUS_OWNER']), async (req, res) => {
    const client = await pool.connect();
    try {
      const amount = Number(req.body.amount || 0);
      if (amount < 50) throw new Error('সর্বনিম্ন ৫০ টাকা Withdraw করা যাবে');
      await client.query('BEGIN');
      const acc = (await client.query('SELECT * FROM bus_owner_payout_accounts WHERE id=$1 AND owner_id=$2', [req.body.account_id, req.user.id])).rows[0];
      if (!acc) throw new Error('সঠিক পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন');
      const ow = (await client.query('SELECT * FROM wallets WHERE user_id=$1 FOR UPDATE', [req.user.id])).rows[0];
      if (!ow || Number(ow.balance) < amount) throw new Error('পর্যাপ্ত ব্যালেন্স নেই!');
      const newBal = Number((Number(ow.balance) - amount).toFixed(2));
      await client.query('UPDATE wallets SET balance=$1, total_withdrawn=total_withdrawn+$2 WHERE user_id=$3', [newBal, amount, req.user.id]);
      await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [req.user.id, 'BUS_WITHDRAW', -amount, newBal, `Withdraw to ${acc.method} (${acc.account_number})`]);
      const wd = (await client.query('INSERT INTO bus_owner_withdraws (owner_id, amount, method, account_details_json) VALUES ($1,$2,$3,$4) RETURNING *', [req.user.id, amount, acc.method, JSON.stringify(acc)])).rows[0];
      await client.query('COMMIT');
      res.json({ withdraw: wd, balance: newBal });
    } catch (e) { await client.query('ROLLBACK'); res.status(400).json({ error: e.message }); } finally { client.release(); }
  });

  let settling = false;
  setInterval(async () => {
    if (settling) return;
    settling = true;
    try {
      const expired = (await pool.query("SELECT id FROM bus_trips WHERE status='ACTIVE' AND auto_settle_at <= NOW() LIMIT 20")).rows;
      for (const row of expired) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const t = (await client.query("SELECT bt.*, br.max_route_fare, br.commission_percent FROM bus_trips bt JOIN bus_routes br ON bt.route_id=br.id WHERE bt.id=$1 AND bt.status='ACTIVE' FOR UPDATE", [row.id])).rows[0];
          if (t) {
            const fare = Number(t.max_route_fare || 60), comm = Number(((fare * Number(t.commission_percent || 10)) / 100).toFixed(2)), earn = Number((fare - comm).toFixed(2));
            const rw = await ensureWallet(client, t.rider_id);
            const rBal = Number((Number(rw.balance || 0) - fare).toFixed(2));
            await client.query('UPDATE wallets SET balance=$1 WHERE user_id=$2', [rBal, t.rider_id]);
            await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [t.rider_id, 'BUS_AUTO_PENALTY', -fare, rBal, `${t.transport_name} (${t.plate_number}) Auto Max Fare (No Scan-Out)`]);
            const ow = await ensureWallet(client, t.owner_id);
            const oBal = Number((Number(ow.balance || 0) + earn).toFixed(2));
            await client.query('UPDATE wallets SET balance=$1, total_earned=total_earned+$2 WHERE user_id=$3', [oBal, earn, t.owner_id]);
            await client.query('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, description) VALUES ($1,$2,$3,$4,$5)', [t.owner_id, 'BUS_AUTO_EARNING', earn, oBal, `Auto-Settle Bus ${t.plate_number} Trip #${t.id}`]);
            const upd = (await client.query("UPDATE bus_trips SET fare_amount=$1, commission_amount=$2, owner_earning=$3, status='AUTO_SETTLED', scan_out_at=NOW(), settled_note='2-hour timeout max route fare' WHERE id=$4 RETURNING *", [fare, comm, earn, t.id])).rows[0];
            io.to(`rider_${t.rider_id}`).emit('bus_trip_auto_settled', upd);
            io.to(`bus_owner_${t.owner_id}`).emit('bus_trip_completed', upd);
          }
          await client.query('COMMIT');
        } catch { await client.query('ROLLBACK'); } finally { client.release(); }
      }
    } catch {} finally { settling = false; }
  }, 60000);
}

module.exports = { initLocalBusAndWallet, registerLocalBusAndWalletRoutes };
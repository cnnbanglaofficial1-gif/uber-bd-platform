const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

const AMBULANCE_TYPES = ['AMB_NON_AC', 'AMB_AC', 'AMB_ICU', 'AMB_NICU', 'AMB_FREEZING', 'AMB_VIP'];
const TRUCK_TYPES = ['TRK_MINI_OPEN', 'TRK_MINI_COV', 'TRK_MED_OPEN', 'TRK_COV_MED', 'TRK_COV_HVY', 'TRK_OPEN_5T', 'TRK_OPEN_15T', 'TRK_FREEZER', 'TRK_DUMP'];

const SEED_RATES = [
  ['AMB_NON_AC', 800, 45, 5, 1000, 10], ['AMB_NON_AC_IC', 1200, 50, 4, 2500, 10],
  ['AMB_AC', 1200, 60, 6, 1500, 10], ['AMB_AC_IC', 1800, 65, 5, 3500, 10],
  ['AMB_ICU', 3000, 100, 10, 4500, 10], ['AMB_ICU_IC', 4500, 110, 8, 8000, 10],
  ['AMB_NICU', 3500, 110, 10, 5000, 10], ['AMB_NICU_IC', 5000, 120, 8, 9000, 10],
  ['AMB_FREEZING', 2000, 75, 6, 3000, 10], ['AMB_FREEZING_IC', 3000, 80, 5, 6000, 10],
  ['AMB_VIP', 2500, 90, 8, 3500, 10], ['AMB_VIP_IC', 4000, 95, 6, 7000, 10],
  ['TRK_MINI_OPEN', 700, 45, 4, 1000, 10], ['TRK_MINI_OPEN_IC', 1000, 50, 3, 2200, 10],
  ['TRK_MINI_COV', 900, 52, 4, 1200, 10], ['TRK_MINI_COV_IC', 1300, 55, 3, 2800, 10],
  ['TRK_MED_OPEN', 1400, 65, 5, 2000, 10], ['TRK_MED_OPEN_IC', 2000, 70, 4, 4200, 10],
  ['TRK_COV_MED', 2000, 80, 6, 3000, 10], ['TRK_COV_MED_IC', 2800, 85, 5, 6000, 10],
  ['TRK_COV_HVY', 3500, 110, 8, 5500, 10], ['TRK_COV_HVY_IC', 4800, 115, 6, 10000, 10],
  ['TRK_OPEN_5T', 2500, 90, 6, 3800, 10], ['TRK_OPEN_5T_IC', 3500, 95, 5, 7500, 10],
  ['TRK_OPEN_15T', 4500, 130, 8, 7000, 10], ['TRK_OPEN_15T_IC', 6000, 140, 6, 14000, 10],
  ['TRK_FREEZER', 2800, 95, 7, 4200, 10], ['TRK_FREEZER_IC', 4000, 105, 5, 8500, 10],
  ['TRK_DUMP', 2200, 85, 6, 3500, 10], ['TRK_DUMP_IC', 3200, 95, 5, 7000, 10]
];

async function initLogisticsAndHospital(pool) {
  try {
    await pool.query(`
      ALTER TABLE driver_profiles DROP CONSTRAINT IF EXISTS driver_profiles_vehicle_type_check;
      ALTER TABLE driver_profiles ALTER COLUMN vehicle_type TYPE VARCHAR(40);
      ALTER TABLE users ALTER COLUMN vehicle_key TYPE VARCHAR(40);
      ALTER TABLE rides ALTER COLUMN vehicle_type TYPE VARCHAR(40);
      ALTER TABLE vehicle_rates ALTER COLUMN vehicle_type TYPE VARCHAR(40);
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS is_bidding BOOLEAN DEFAULT FALSE;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS scheduled_at VARCHAR(60);

      CREATE TABLE IF NOT EXISTS hospitals (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        phone VARCHAR(30) UNIQUE NOT NULL,
        email VARCHAR(120),
        password_hash TEXT NOT NULL,
        address TEXT,
        lat DOUBLE PRECISION DEFAULT 23.8103,
        lng DOUBLE PRECISION DEFAULT 90.4125,
        emergency_phone VARCHAR(30),
        is_verified BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        total_beds INT DEFAULT 0, avail_beds INT DEFAULT 0,
        total_icu INT DEFAULT 0, avail_icu INT DEFAULT 0,
        total_nicu INT DEFAULT 0, avail_nicu INT DEFAULT 0,
        total_ccu INT DEFAULT 0, avail_ccu INT DEFAULT 0,
        last_stock_update TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS blood_stocks (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        blood_group VARCHAR(10) NOT NULL,
        component VARCHAR(20) DEFAULT 'WHOLE',
        bags INT DEFAULT 0,
        collected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (hospital_id, blood_group, component)
      );

      CREATE TABLE IF NOT EXISTS hospital_doctors (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        specialty VARCHAR(120),
        qualification VARCHAR(150),
        fee NUMERIC(10,2) DEFAULT 500,
        schedule_text VARCHAR(150),
        photo_url TEXT,
        is_online BOOLEAN DEFAULT TRUE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS doctor_appointments (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        doctor_id INT REFERENCES hospital_doctors(id) ON DELETE CASCADE,
        rider_id INT REFERENCES users(id) ON DELETE SET NULL,
        patient_name VARCHAR(120) NOT NULL,
        patient_phone VARCHAR(30) NOT NULL,
        appointment_date VARCHAR(40),
        notes TEXT,
        status VARCHAR(20) DEFAULT 'PENDING',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ride_bids (
        id SERIAL PRIMARY KEY,
        ride_id INT REFERENCES rides(id) ON DELETE CASCADE,
        driver_id INT REFERENCES users(id) ON DELETE CASCADE,
        bid_amount NUMERIC(10,2) NOT NULL,
        note TEXT,
        status VARCHAR(20) DEFAULT 'PENDING',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (ride_id, driver_id)
      );

      CREATE TABLE IF NOT EXISTS truck_return_trips (
        id SERIAL PRIMARY KEY,
        driver_id INT REFERENCES users(id) ON DELETE CASCADE,
        vehicle_type VARCHAR(40),
        from_address TEXT, from_lat DOUBLE PRECISION, from_lng DOUBLE PRECISION,
        to_address TEXT, to_lat DOUBLE PRECISION, to_lng DOUBLE PRECISION,
        departure_time VARCHAR(80),
        discount_fare NUMERIC(10,2) DEFAULT 0,
        note TEXT,
        status VARCHAR(20) DEFAULT 'OPEN',
        booked_by_rider_id INT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    for (const [vt, bf, pkm, pmin, mf, com] of SEED_RATES) {
      await pool.query(
        `INSERT INTO vehicle_rates (vehicle_type, base_fare, per_km_rate, per_min_rate, min_fare, commission_percent)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (vehicle_type) DO NOTHING`,
        [vt, bf, pkm, pmin, mf, com]
      );
    }
  } catch (e) { console.error('Logistics/Hospital migration:', e.message); }
}

function hospitalAuth(pool) {
  return async (req, res, next) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Token missing' });
    try {
      const dec = jwt.verify(token, process.env.JWT_SECRET);
      if (dec.role !== 'HOSPITAL') return res.status(403).json({ error: 'Hospital access only' });
      const h = (await pool.query('SELECT * FROM hospitals WHERE id = $1', [dec.id])).rows[0];
      if (!h || !h.is_active) return res.status(403).json({ error: 'Hospital account inactive' });
      req.hospital = h; next();
    } catch { res.status(401).json({ error: 'Invalid token' }); }
  };
}

function registerHospitalAndLogisticsRoutes(app, { pool, io, auth, haversineKm }) {
  const hAuth = hospitalAuth(pool);

  app.get('/hospital', (req, res) => {
    const p1 = path.join(__dirname, '..', 'hospital-portal', 'index.html');
    const p2 = path.join(__dirname, 'hospital-portal.html');
    if (fs.existsSync(p1)) return res.sendFile(p1);
    if (fs.existsSync(p2)) return res.sendFile(p2);
    res.status(404).send('Hospital Portal HTML not found');
  });

  app.post('/api/hospital/register', async (req, res) => {
    try {
      const { name, phone, email, password, address, lat, lng, emergency_phone } = req.body;
      if (!name || !phone || !password) return res.status(400).json({ error: 'Name, phone & password required' });
      const cleanPhone = String(phone).replace(/[\s-]/g, '');
      const hash = await bcrypt.hash(password, 10);
      const h = (await pool.query(
        `INSERT INTO hospitals (name, phone, email, password_hash, address, lat, lng, emergency_phone, is_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,FALSE) RETURNING id, name, phone, email, address, lat, lng, emergency_phone, is_verified, is_active`,
        [name.trim(), cleanPhone, email || null, hash, address || 'Dhaka', Number(lat || 23.8103), Number(lng || 90.4125), emergency_phone || cleanPhone]
      )).rows[0];
      res.json({ hospital: h, token: jwt.sign({ id: h.id, role: 'HOSPITAL' }, process.env.JWT_SECRET, { expiresIn: '30d' }) });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.post('/api/hospital/login', async (req, res) => {
    try {
      const cleanPhone = String(req.body.phone || '').replace(/[\s-]/g, '');
      const h = (await pool.query('SELECT * FROM hospitals WHERE phone = $1', [cleanPhone])).rows[0];
      if (!h || !(await bcrypt.compare(String(req.body.password || ''), h.password_hash))) {
        return res.status(401).json({ error: 'Invalid phone or password' });
      }
      if (!h.is_active) return res.status(403).json({ error: 'Account suspended by Admin' });
      const { password_hash, ...safeH } = h;
      res.json({ hospital: safeH, token: jwt.sign({ id: h.id, role: 'HOSPITAL' }, process.env.JWT_SECRET, { expiresIn: '30d' }) });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  app.get('/api/hospital/me', hAuth, async (req, res) => {
    const { password_hash, ...safeH } = req.hospital;
    const stocks = (await pool.query('SELECT * FROM blood_stocks WHERE hospital_id = $1 ORDER BY blood_group, component', [req.hospital.id])).rows;
    const doctors = req.hospital.is_verified ? (await pool.query('SELECT * FROM hospital_doctors WHERE hospital_id = $1 ORDER BY id DESC', [req.hospital.id])).rows : [];
    const appointments = req.hospital.is_verified ? (await pool.query(
      `SELECT da.*, hd.name AS doctor_name, hd.specialty FROM doctor_appointments da
       LEFT JOIN hospital_doctors hd ON da.doctor_id = hd.id WHERE da.hospital_id = $1 ORDER BY da.id DESC LIMIT 100`,
      [req.hospital.id]
    )).rows : [];
    res.json({ hospital: safeH, stocks, doctors, appointments });
  });

  app.post('/api/hospital/blood', hAuth, async (req, res) => {
    const { blood_group, component = 'WHOLE', bags = 0, delta, age_hours = 0 } = req.body;
    if (!blood_group) return res.status(400).json({ error: 'Blood group required' });
    const comp = String(component).toUpperCase();
    const collectedAt = new Date(Date.now() - Math.max(0, Number(age_hours || 0)) * 3600000);
    const cur = (await pool.query('SELECT * FROM blood_stocks WHERE hospital_id = $1 AND blood_group = $2 AND component = $3', [req.hospital.id, blood_group, comp])).rows[0];
    let row;
    if (cur) {
      const nextBags = delta !== undefined ? Math.max(0, Number(cur.bags) + Number(delta)) : Math.max(0, Number(bags));
      row = (await pool.query(
        'UPDATE blood_stocks SET bags = $1, collected_at = CASE WHEN $2 > 0 THEN $3 ELSE collected_at END, updated_at = NOW() WHERE id = $4 RETURNING *',
        [nextBags, Number(age_hours || 0), collectedAt, cur.id]
      )).rows[0];
    } else {
      row = (await pool.query(
        'INSERT INTO blood_stocks (hospital_id, blood_group, component, bags, collected_at) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [req.hospital.id, blood_group, comp, Math.max(0, Number(bags || delta || 0)), collectedAt]
      )).rows[0];
    }
    await pool.query('UPDATE hospitals SET last_stock_update = NOW() WHERE id = $1', [req.hospital.id]);
    res.json({ stock: row });
  });
  app.put('/api/hospital/beds', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Only Verified Hospitals can update Bed/ICU/NICU inventory.' });
    const { total_beds, avail_beds, total_icu, avail_icu, total_nicu, avail_nicu, total_ccu, avail_ccu, address, emergency_phone, lat, lng } = req.body;
    const upd = (await pool.query(
      `UPDATE hospitals SET total_beds=$1, avail_beds=$2, total_icu=$3, avail_icu=$4, total_nicu=$5, avail_nicu=$6,
       total_ccu=$7, avail_ccu=$8, address=COALESCE($9,address), emergency_phone=COALESCE($10,emergency_phone),
       lat=COALESCE($11,lat), lng=COALESCE($12,lng) WHERE id=$13 RETURNING *`,
      [Number(total_beds || 0), Number(avail_beds || 0), Number(total_icu || 0), Number(avail_icu || 0),
       Number(total_nicu || 0), Number(avail_nicu || 0), Number(total_ccu || 0), Number(avail_ccu || 0),
       address || null, emergency_phone || null, lat ? Number(lat) : null, lng ? Number(lng) : null, req.hospital.id]
    )).rows[0];
    const { password_hash, ...safeH } = upd;
    res.json({ hospital: safeH });
  });

  app.post('/api/hospital/doctors', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Only Verified Hospitals can add Doctors.' });
    const { name, specialty, qualification, fee, schedule_text, photo_url } = req.body;
    if (!name) return res.status(400).json({ error: 'Doctor name required' });
    const doc = (await pool.query(
      `INSERT INTO hospital_doctors (hospital_id, name, specialty, qualification, fee, schedule_text, photo_url, is_online)
       VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE) RETURNING *`,
      [req.hospital.id, name.trim(), specialty || 'General Physician', qualification || '', Number(fee || 500), schedule_text || 'Daily', photo_url || null]
    )).rows[0];
    res.json({ doctor: doc });
  });

  app.put('/api/hospital/doctors/:id/toggle', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified Hospital required' });
    const doc = (await pool.query('UPDATE hospital_doctors SET is_online = NOT is_online WHERE id = $1 AND hospital_id = $2 RETURNING *', [req.params.id, req.hospital.id])).rows[0];
    res.json({ doctor: doc });
  });

  app.delete('/api/hospital/doctors/:id', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified Hospital required' });
    await pool.query('DELETE FROM hospital_doctors WHERE id = $1 AND hospital_id = $2', [req.params.id, req.hospital.id]);
    res.json({ deleted: true });
  });

  app.put('/api/hospital/appointments/:id', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified Hospital required' });
    const st = (req.body.status || 'CONFIRMED').toUpperCase();
    const ap = (await pool.query('UPDATE doctor_appointments SET status = $1 WHERE id = $2 AND hospital_id = $3 RETURNING *', [st, req.params.id, req.hospital.id])).rows[0];
    res.json({ appointment: ap });
  });

  app.get('/api/public/blood-hospitals', async (req, res) => {
    try {
      const lat = Number(req.query.lat || 23.8103), lng = Number(req.query.lng || 90.4125);
      const radiusKm = Number(req.query.radius_km || 50);
      const bloodGroup = String(req.query.blood_group || 'ALL').trim().toUpperCase();
      const component = String(req.query.component || 'ALL').trim().toUpperCase();
      const q = String(req.query.q || '').trim().toLowerCase();

      const hospitals = (await pool.query('SELECT id, name, phone, address, lat, lng, emergency_phone, is_verified, total_beds, avail_beds, total_icu, avail_icu, total_nicu, avail_nicu, total_ccu, avail_ccu, last_stock_update FROM hospitals WHERE is_active = TRUE')).rows;
      const stocks = (await pool.query('SELECT * FROM blood_stocks WHERE bags > 0 ORDER BY updated_at DESC')).rows;
      const doctors = (await pool.query('SELECT * FROM hospital_doctors WHERE is_active = TRUE ORDER BY is_online DESC, id DESC')).rows;

      const list = [];
      for (const h of hospitals) {
        const dist = Number(haversineKm(lat, lng, h.lat, h.lng).toFixed(2));
        if (!q && dist > radiusKm) continue;
        if (q && !h.name.toLowerCase().includes(q) && !(h.address || '').toLowerCase().includes(q)) continue;
        const hStocks = stocks.filter((s) => s.hospital_id === h.id && (component === 'ALL' || s.component === component));
        if (bloodGroup !== 'ALL' && !hStocks.some((s) => s.blood_group.toUpperCase() === bloodGroup && s.bags > 0)) continue;
        const base = {
          id: h.id, name: h.name, phone: h.phone, emergency_phone: h.emergency_phone || h.phone,
          address: h.address, lat: h.lat, lng: h.lng, distance_km: dist,
          is_verified: !!h.is_verified, last_stock_update: h.last_stock_update, stocks: hStocks
        };
        if (h.is_verified) {
          base.total_beds = h.total_beds; base.avail_beds = h.avail_beds;
          base.total_icu = h.total_icu; base.avail_icu = h.avail_icu;
          base.total_nicu = h.total_nicu; base.avail_nicu = h.avail_nicu;
          base.total_ccu = h.total_ccu; base.avail_ccu = h.avail_ccu;
          base.doctors = doctors.filter((d) => d.hospital_id === h.id);
        } else { base.doctors = []; }
        list.push(base);
      }
      list.sort((a, b) => a.distance_km - b.distance_km);
      res.json({ hospitals: list });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  app.post('/api/appointments', auth(['RIDER']), async (req, res) => {
    try {
      const { hospital_id, doctor_id, patient_name, patient_phone, appointment_date, notes } = req.body;
      const h = (await pool.query('SELECT is_verified FROM hospitals WHERE id = $1 AND is_active = TRUE', [hospital_id])).rows[0];
      if (!h || !h.is_verified) return res.status(403).json({ error: 'Appointments are only available at Verified Hospitals.' });
      const doc = (await pool.query('SELECT id, is_online FROM hospital_doctors WHERE id = $1 AND hospital_id = $2', [doctor_id, hospital_id])).rows[0];
      if (!doc) return res.status(404).json({ error: 'Doctor not found' });
      const ap = (await pool.query(
        `INSERT INTO doctor_appointments (hospital_id, doctor_id, rider_id, patient_name, patient_phone, appointment_date, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [hospital_id, doctor_id, req.user.id, patient_name, patient_phone, appointment_date || 'Today', notes || '']
      )).rows[0];
      res.json({ appointment: ap });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.get('/api/appointments/my', auth(['RIDER']), async (req, res) => {
    const rows = (await pool.query(
      `SELECT da.*, h.name AS hospital_name, h.phone AS hospital_phone, hd.name AS doctor_name, hd.specialty, hd.fee, hd.is_online
       FROM doctor_appointments da JOIN hospitals h ON da.hospital_id = h.id
       LEFT JOIN hospital_doctors hd ON da.doctor_id = hd.id WHERE da.rider_id = $1 ORDER BY da.id DESC LIMIT 30`,
      [req.user.id]
    )).rows;
    res.json({ appointments: rows });
  });

  app.get('/api/admin/hospitals', auth(['ADMIN']), async (req, res) => {
    const rows = (await pool.query(
      `SELECT h.id, h.name, h.phone, h.email, h.address, h.lat, h.lng, h.emergency_phone, h.is_verified, h.is_active,
       h.avail_beds, h.total_beds, h.avail_icu, h.total_icu, h.avail_nicu, h.total_nicu, h.last_stock_update,
       (SELECT COALESCE(SUM(bags),0) FROM blood_stocks WHERE hospital_id = h.id) AS total_blood_bags,
       (SELECT COUNT(*) FROM hospital_doctors WHERE hospital_id = h.id) AS doctor_count
       FROM hospitals h ORDER BY h.id DESC`
    )).rows;
    res.json({ hospitals: rows });
  });

  app.post('/api/admin/hospitals', auth(['ADMIN']), async (req, res) => {
    try {
      const { name, phone, email, password, address, lat, lng, emergency_phone, is_verified } = req.body;
      if (!name || !phone || !password) return res.status(400).json({ error: 'Name, phone & password required' });
      const cleanPhone = String(phone).replace(/[\s-]/g, '');
      const hash = await bcrypt.hash(password, 10);
      const h = (await pool.query(
        `INSERT INTO hospitals (name, phone, email, password_hash, address, lat, lng, emergency_phone, is_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, name, phone, email, address, lat, lng, is_verified, is_active`,
        [name.trim(), cleanPhone, email || null, hash, address || 'Dhaka', Number(lat || 23.8103), Number(lng || 90.4125), emergency_phone || cleanPhone, !!is_verified]
      )).rows[0];
      res.json({ hospital: h });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.put('/api/admin/hospitals/:id/verify', auth(['ADMIN']), async (req, res) => {
    const h = (await pool.query('UPDATE hospitals SET is_verified = NOT is_verified WHERE id = $1 RETURNING id, name, is_verified', [req.params.id])).rows[0];
    res.json({ hospital: h });
  });

  app.put('/api/admin/hospitals/:id/toggle-active', auth(['ADMIN']), async (req, res) => {
    const h = (await pool.query('UPDATE hospitals SET is_active = NOT is_active WHERE id = $1 RETURNING id, name, is_active', [req.params.id])).rows[0];
    res.json({ hospital: h });
  });

  app.delete('/api/admin/hospitals/:id', auth(['ADMIN']), async (req, res) => {
    await pool.query('DELETE FROM hospitals WHERE id = $1', [req.params.id]);
    res.json({ deleted: true });
  });

  app.post('/api/rides/:id/bid', auth(['DRIVER']), async (req, res) => {
    try {
      const amount = Number(req.body.bid_amount || 0);
      if (amount <= 0) return res.status(400).json({ error: 'Enter a valid bid amount' });
      const ride = (await pool.query("SELECT * FROM rides WHERE id = $1 AND status = 'SEARCHING'", [req.params.id])).rows[0];
      if (!ride) return res.status(400).json({ error: 'Ride no longer searching' });
      const bid = (await pool.query(
        `INSERT INTO ride_bids (ride_id, driver_id, bid_amount, note) VALUES ($1,$2,$3,$4)
         ON CONFLICT (ride_id, driver_id) DO UPDATE SET bid_amount = $3, note = $4, status = 'PENDING', created_at = NOW() RETURNING *`,
        [ride.id, req.user.id, amount, req.body.note || '']
      )).rows[0];
      const dInfo = (await pool.query('SELECT u.name, u.phone, u.avatar_url, dp.vehicle_model, dp.plate_number, dp.rating FROM users u LEFT JOIN driver_profiles dp ON u.id = dp.user_id WHERE u.id = $1', [req.user.id])).rows[0];
      const fullBid = { ...bid, ...dInfo };
      io.to(`rider_${ride.rider_id}`).emit('new_ride_bid', { ride_id: ride.id, bid: fullBid });
      res.json({ bid: fullBid });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.get('/api/rides/:id/bids', auth(['RIDER', 'DRIVER']), async (req, res) => {
    const bids = (await pool.query(
      `SELECT rb.*, u.name, u.phone, u.avatar_url, dp.vehicle_model, dp.plate_number, dp.rating
       FROM ride_bids rb JOIN users u ON rb.driver_id = u.id LEFT JOIN driver_profiles dp ON u.id = dp.user_id
       WHERE rb.ride_id = $1 AND rb.status = 'PENDING' ORDER BY rb.bid_amount ASC`,
      [req.params.id]
    )).rows;
    res.json({ bids });
  });

  app.post('/api/rides/:id/accept-bid', auth(['RIDER']), async (req, res) => {
    try {
      const bid = (await pool.query("SELECT * FROM ride_bids WHERE id = $1 AND ride_id = $2 AND status = 'PENDING'", [req.body.bid_id, req.params.id])).rows[0];
      if (!bid) return res.status(404).json({ error: 'Bid not found' });
      const upd = (await pool.query("UPDATE rides SET driver_id = $1, estimated_fare = $2, status = 'ACCEPTED', driver_arrived_at = NOW() WHERE id = $3 AND rider_id = $4 AND status = 'SEARCHING' RETURNING *",
        [bid.driver_id, bid.bid_amount, req.params.id, req.user.id])).rows[0];
      if (!upd) return res.status(400).json({ error: 'Ride already confirmed or cancelled' });
      await pool.query("UPDATE ride_bids SET status = CASE WHEN id = $1 THEN 'ACCEPTED' ELSE 'REJECTED' END WHERE ride_id = $2", [bid.id, req.params.id]);
      io.emit('ride_offer_cancelled', { id: upd.id });
      io.to(`driver_${bid.driver_id}`).emit('bid_accepted', upd);
      io.to(`rider_${upd.rider_id}`).emit('ride_accepted', upd);
      res.json({ ride: upd });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.post('/api/truck/return-trips', auth(['DRIVER']), async (req, res) => {
    try {
      const { from_address, from_lat, from_lng, to_address, to_lat, to_lng, departure_time, discount_fare, note } = req.body;
      if (!from_address || !to_address || !discount_fare) return res.status(400).json({ error: 'Route and fare required' });
      const dp = (await pool.query('SELECT vehicle_type FROM driver_profiles WHERE user_id = $1', [req.user.id])).rows[0];
      const rt = (await pool.query(
        `INSERT INTO truck_return_trips (driver_id, vehicle_type, from_address, from_lat, from_lng, to_address, to_lat, to_lng, departure_time, discount_fare, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [req.user.id, dp?.vehicle_type || 'TRK_OPEN_5T', from_address, Number(from_lat || 23.8103), Number(from_lng || 90.4125), to_address, Number(to_lat || 23.8103), Number(to_lng || 90.4125), departure_time || 'Today', Number(discount_fare), note || '']
      )).rows[0];
      res.json({ return_trip: rt });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.get('/api/truck/return-trips', async (req, res) => {
    const rows = (await pool.query(
      `SELECT tr.*, u.name AS driver_name, u.phone AS driver_phone, dp.vehicle_model, dp.plate_number, dp.rating
       FROM truck_return_trips tr JOIN users u ON tr.driver_id = u.id LEFT JOIN driver_profiles dp ON u.id = dp.user_id
       WHERE tr.status = 'OPEN' ORDER BY tr.id DESC LIMIT 40`
    )).rows;
    res.json({ return_trips: rows });
  });

  app.post('/api/truck/return-trips/:id/book', auth(['RIDER']), async (req, res) => {
    const rt = (await pool.query("UPDATE truck_return_trips SET status = 'BOOKED', booked_by_rider_id = $1 WHERE id = $2 AND status = 'OPEN' RETURNING *", [req.user.id, req.params.id])).rows[0];
    if (!rt) return res.status(400).json({ error: 'Return trip already booked' });
    io.to(`driver_${rt.driver_id}`).emit('return_trip_booked', { return_trip: rt, rider_id: req.user.id });
    res.json({ return_trip: rt });
  });

  app.delete('/api/truck/return-trips/:id', auth(['DRIVER']), async (req, res) => {
    await pool.query('DELETE FROM truck_return_trips WHERE id = $1 AND driver_id = $2', [req.params.id, req.user.id]);
    res.json({ deleted: true });
  });
}

module.exports = { AMBULANCE_TYPES, TRUCK_TYPES, initLogisticsAndHospital, registerHospitalAndLogisticsRoutes };
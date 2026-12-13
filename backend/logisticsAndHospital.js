const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

const AMBULANCE_TYPES = ['AMB_NON_AC', 'AMB_AC', 'AMB_ICU', 'AMB_NICU', 'AMB_FREEZING', 'AMB_VIP'];
const TRUCK_TYPES = ['TRK_MINI_OPEN', 'TRK_MINI_COV', 'TRK_MED_OPEN', 'TRK_COV_MED', 'TRK_COV_HVY', 'TRK_OPEN_5T', 'TRK_OPEN_15T', 'TRK_FREEZER', 'TRK_DUMP'];

const DEFAULT_AMB_ADDON_RATES = {
  wheelchair: { local: 300, intercity: 500 },
  oxygen: { local: 600, intercity: 1200 },
  nurse: { local: 1200, intercity: 2200 },
  doctor: { local: 3000, intercity: 5000 }
};

const DEFAULT_TRK_LABOR_RATES = {
  base_per_labor: 700,
  stair_surcharge_per_floor_per_labor: 100
};

const DEFAULT_HEALTHCARE_CATS = [
  { key: 'HOSPITAL', title: 'হাসপাতাল ও ক্লিনিক', subtitle: 'লাইভ বেড, ICU/NICU ও টেস্ট ফি', bg_image: 'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=800&q=80' },
  { key: 'CAREGIVER', title: 'কেয়ারগিভার ও হোম নার্সিং', subtitle: 'ফিজিওথেরাপি, ওল্ড এজ হোম ও অক্সিজেন', bg_image: 'https://images.unsplash.com/photo-1576765608535-5f04d1e3f289?auto=format&fit=crop&w=800&q=80' },
  { key: 'NGO', title: 'এনজিও (NGO)', subtitle: 'রক্তদান, ত্রাণ ও সমাজসেবামূলক প্রজেক্ট', bg_image: 'https://images.unsplash.com/photo-1488521787991-ed7bbaae773c?auto=format&fit=crop&w=800&q=80' },
  { key: 'FOUNDATION', title: 'চ্যারিটি ও ফাউন্ডেশন', subtitle: 'ডোনেশন প্যাকেজ ও ফ্রি ব্লাড ডোনার ডিরেক্টরি', bg_image: 'https://images.unsplash.com/photo-1532629345422-7515f3d16bb6?auto=format&fit=crop&w=800&q=80' }
];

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
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS docs_status_json JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS allowed_categories JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE users ALTER COLUMN vehicle_key TYPE VARCHAR(40);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_role VARCHAR(20) DEFAULT 'SUPER';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_permissions JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE rides ALTER COLUMN vehicle_type TYPE VARCHAR(40);
      ALTER TABLE rides ALTER COLUMN ride_type TYPE VARCHAR(30);
      ALTER TABLE vehicle_rates ALTER COLUMN vehicle_type TYPE VARCHAR(40);
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS is_bidding BOOLEAN DEFAULT FALSE;
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS proposed_fare NUMERIC(10,2);
      ALTER TABLE rides ADD COLUMN IF NOT EXISTS fare_proposal_status VARCHAR(20);
      ALTER TABLE driver_quests ADD COLUMN IF NOT EXISTS target_vehicle_type VARCHAR(40) DEFAULT 'ALL';

      ALTER TABLE driver_quest_progress ADD COLUMN IF NOT EXISTS cycle_index INT DEFAULT 0;
      UPDATE driver_quest_progress SET cycle_index = 0 WHERE cycle_index IS NULL;
      ALTER TABLE driver_quest_progress DROP CONSTRAINT IF EXISTS driver_quest_progress_pkey;
      DROP INDEX IF EXISTS dqp_quest_driver_cycle_idx;
      CREATE UNIQUE INDEX IF NOT EXISTS dqp_quest_driver_cycle_uidx ON driver_quest_progress (quest_id, driver_id, cycle_index);

      CREATE TABLE IF NOT EXISTS hospitals (
        id SERIAL PRIMARY KEY,
        org_type VARCHAR(40) DEFAULT 'HOSPITAL',
        name VARCHAR(150) NOT NULL,
        phone VARCHAR(30) UNIQUE NOT NULL,
        email VARCHAR(120),
        password_hash TEXT NOT NULL,
        address TEXT,
        lat DOUBLE PRECISION DEFAULT 23.8103,
        lng DOUBLE PRECISION DEFAULT 90.4125,
        emergency_phone VARCHAR(30),
        website TEXT, logo_url TEXT,
        nurse_count INT DEFAULT 0, staff_count INT DEFAULT 0,
        medical_tests JSONB DEFAULT '[]'::jsonb,
        operation_costs JSONB DEFAULT '[]'::jsonb,
        caregiver_packages JSONB DEFAULT '[]'::jsonb,
        ngo_projects JSONB DEFAULT '[]'::jsonb,
        allow_blood_bank BOOLEAN DEFAULT TRUE,
        is_verified BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        total_beds INT DEFAULT 0, avail_beds INT DEFAULT 0,
        total_icu INT DEFAULT 0, avail_icu INT DEFAULT 0,
        total_nicu INT DEFAULT 0, avail_nicu INT DEFAULT 0,
        total_ccu INT DEFAULT 0, avail_ccu INT DEFAULT 0,
        last_stock_update TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS org_type VARCHAR(40) DEFAULT 'HOSPITAL';
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS website TEXT;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS logo_url TEXT;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS nurse_count INT DEFAULT 0;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS staff_count INT DEFAULT 0;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS medical_tests JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS operation_costs JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS caregiver_packages JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS ngo_projects JSONB DEFAULT '[]'::jsonb;
      ALTER TABLE hospitals ADD COLUMN IF NOT EXISTS allow_blood_bank BOOLEAN DEFAULT TRUE;
      UPDATE hospitals SET allow_blood_bank = FALSE WHERE UPPER(COALESCE(org_type,'')) = 'CAREGIVER' AND allow_blood_bank IS NULL;

      CREATE TABLE IF NOT EXISTS voluntary_blood_donors (
        id SERIAL PRIMARY KEY,
        org_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL, phone VARCHAR(30) NOT NULL,
        blood_group VARCHAR(10) NOT NULL, location TEXT, photo_url TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS blood_stocks (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        blood_group VARCHAR(10) NOT NULL, component VARCHAR(20) DEFAULT 'WHOLE',
        bags INT DEFAULT 0, collected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (hospital_id, blood_group, component)
      );
      CREATE TABLE IF NOT EXISTS hospital_doctors (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL, specialty VARCHAR(120), qualification VARCHAR(150),
        fee NUMERIC(10,2) DEFAULT 500, schedule_text VARCHAR(150), photo_url TEXT,
        is_online BOOLEAN DEFAULT TRUE, is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS doctor_appointments (
        id SERIAL PRIMARY KEY,
        hospital_id INT REFERENCES hospitals(id) ON DELETE CASCADE,
        doctor_id INT REFERENCES hospital_doctors(id) ON DELETE CASCADE,
        rider_id INT REFERENCES users(id) ON DELETE SET NULL,
        patient_name VARCHAR(120) NOT NULL, patient_phone VARCHAR(30) NOT NULL,
        appointment_date VARCHAR(40), notes TEXT,
        status VARCHAR(20) DEFAULT 'PENDING', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS ride_bids (
        id SERIAL PRIMARY KEY,
        ride_id INT REFERENCES rides(id) ON DELETE CASCADE,
        driver_id INT REFERENCES users(id) ON DELETE CASCADE,
        bid_amount NUMERIC(10,2) NOT NULL, note TEXT,
        status VARCHAR(20) DEFAULT 'PENDING', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (ride_id, driver_id)
      );
    `);

    for (const [vt, bf, pkm, pmin, mf, com] of SEED_RATES) {
      await pool.query(`INSERT INTO vehicle_rates (vehicle_type, base_fare, per_km_rate, per_min_rate, min_fare, commission_percent) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (vehicle_type) DO NOTHING`, [vt, bf, pkm, pmin, mf, com]);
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
      if (!h || !h.is_active) return res.status(403).json({ error: 'Account inactive' });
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

  app.get('/api/public/healthcare-categories', async (req, res) => {
    try {
      const s = (await pool.query("SELECT value FROM app_settings WHERE key = 'healthcare_categories'")).rows[0];
      let cats = DEFAULT_HEALTHCARE_CATS;
      if (s?.value) { try { cats = JSON.parse(s.value); } catch {} }
      res.json({ categories: cats });
    } catch { res.json({ categories: DEFAULT_HEALTHCARE_CATS }); }
  });

  app.post('/api/hospital/register', async (req, res) => {
    try {
      const { name, phone, email, password, address, lat, lng, emergency_phone, logo_url, org_type } = req.body;
      if (!name || !phone || !password) return res.status(400).json({ error: 'Name, phone & password required' });
      const cleanPhone = String(phone).replace(/[\s-]/g, ''), hash = await bcrypt.hash(password, 10), cat = String(org_type || 'HOSPITAL').toUpperCase();
      const allowBlood = ['HOSPITAL', 'NGO', 'FOUNDATION'].includes(cat);
      const h = (await pool.query(
        `INSERT INTO hospitals (name, phone, email, password_hash, address, lat, lng, emergency_phone, logo_url, org_type, allow_blood_bank, is_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,FALSE) RETURNING id, name, phone, email, address, lat, lng, emergency_phone, logo_url, org_type, allow_blood_bank, is_verified, is_active`,
        [name.trim(), cleanPhone, email || null, hash, address || 'Dhaka', Number(lat || 23.8103), Number(lng || 90.4125), emergency_phone || cleanPhone, logo_url || null, cat, allowBlood]
      )).rows[0];
      res.json({ hospital: h, token: jwt.sign({ id: h.id, role: 'HOSPITAL' }, process.env.JWT_SECRET, { expiresIn: '30d' }) });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.post('/api/hospital/login', async (req, res) => {
    try {
      const cleanPhone = String(req.body.phone || '').replace(/[\s-]/g, '');
      const h = (await pool.query('SELECT * FROM hospitals WHERE phone = $1', [cleanPhone])).rows[0];
      if (!h || !(await bcrypt.compare(String(req.body.password || ''), h.password_hash))) return res.status(401).json({ error: 'Invalid phone or password' });
      if (!h.is_active) return res.status(403).json({ error: 'Account suspended by Admin' });
      const { password_hash, ...safeH } = h;
      res.json({ hospital: safeH, token: jwt.sign({ id: h.id, role: 'HOSPITAL' }, process.env.JWT_SECRET, { expiresIn: '30d' }) });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  app.get('/api/hospital/me', hAuth, async (req, res) => {
    const { password_hash, ...safeH } = req.hospital;
    const stocks = req.hospital.allow_blood_bank ? (await pool.query('SELECT * FROM blood_stocks WHERE hospital_id = $1 ORDER BY blood_group, component', [req.hospital.id])).rows : [];
    const doctors = req.hospital.is_verified ? (await pool.query('SELECT * FROM hospital_doctors WHERE hospital_id = $1 ORDER BY id DESC', [req.hospital.id])).rows : [];
    const appointments = req.hospital.is_verified ? (await pool.query(
      `SELECT da.*, hd.name AS doctor_name, hd.specialty FROM doctor_appointments da LEFT JOIN hospital_doctors hd ON da.doctor_id = hd.id WHERE da.hospital_id = $1 ORDER BY da.id DESC LIMIT 100`,
      [req.hospital.id]
    )).rows : [];
    const donors = (await pool.query('SELECT * FROM voluntary_blood_donors WHERE org_id = $1 ORDER BY id DESC LIMIT 100', [req.hospital.id])).rows;
    res.json({ hospital: safeH, stocks, doctors, appointments, voluntary_donors: donors });
  });

  app.put('/api/hospital/profile', hAuth, async (req, res) => {
    try {
      const { phone, emergency_phone, address, lat, lng, logo_url, website, nurse_count, staff_count, medical_tests, operation_costs, caregiver_packages, ngo_projects, current_password, new_password } = req.body;
      let newHash = null;
      if (new_password && String(new_password).trim()) {
        if (!current_password || !(await bcrypt.compare(String(current_password), req.hospital.password_hash))) return res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল হয়েছে' });
        newHash = await bcrypt.hash(String(new_password).trim(), 10);
      }
      const cleanPhone = phone ? String(phone).replace(/[\s-]/g, '') : null;
      const upd = (await pool.query(
        `UPDATE hospitals SET phone=COALESCE($1,phone), emergency_phone=COALESCE($2,emergency_phone), address=COALESCE($3,address),
         lat=COALESCE($4,lat), lng=COALESCE($5,lng), logo_url=COALESCE($6,logo_url), website=COALESCE($7,website),
         nurse_count=COALESCE($8,nurse_count), staff_count=COALESCE($9,staff_count),
         medical_tests=COALESCE($10::jsonb,medical_tests), operation_costs=COALESCE($11::jsonb,operation_costs),
         caregiver_packages=COALESCE($12::jsonb,caregiver_packages), ngo_projects=COALESCE($13::jsonb,ngo_projects),
         password_hash=COALESCE($14,password_hash) WHERE id=$15 RETURNING *`,
        [cleanPhone, emergency_phone || null, address || null, lat ? Number(lat) : null, lng ? Number(lng) : null,
         logo_url !== undefined ? logo_url : null, website !== undefined ? website : null,
         nurse_count !== undefined ? Number(nurse_count) : null, staff_count !== undefined ? Number(staff_count) : null,
         medical_tests ? JSON.stringify(medical_tests) : null, operation_costs ? JSON.stringify(operation_costs) : null,
         caregiver_packages ? JSON.stringify(caregiver_packages) : null, ngo_projects ? JSON.stringify(ngo_projects) : null,
         newHash, req.hospital.id]
      )).rows[0];
      const { password_hash, ...safeH } = upd; res.json({ hospital: safeH });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.post('/api/hospital/donors', hAuth, async (req, res) => {
    try {
      const { name, phone, blood_group, location, photo_url } = req.body;
      if (!name || !phone || !blood_group) return res.status(400).json({ error: 'Donor name, phone & blood group required' });
      const row = (await pool.query(`INSERT INTO voluntary_blood_donors (org_id, name, phone, blood_group, location, photo_url) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [req.hospital.id, name.trim(), String(phone).replace(/[\s-]/g, ''), blood_group.trim().toUpperCase(), location || '', photo_url || null])).rows[0];
      res.json({ donor: row });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  app.delete('/api/hospital/donors/:id', hAuth, async (req, res) => { await pool.query('DELETE FROM voluntary_blood_donors WHERE id = $1 AND org_id = $2', [req.params.id, req.hospital.id]); res.json({ deleted: true }); });

  app.post('/api/hospital/blood', hAuth, async (req, res) => {
    if (!req.hospital.allow_blood_bank) return res.status(403).json({ error: 'Blood Bank is disabled for your organization by Admin.' });
    const { blood_group, component = 'WHOLE', bags = 0, delta, age_hours = 0 } = req.body;
    if (!blood_group) return res.status(400).json({ error: 'Blood group required' });
    const comp = String(component).toUpperCase(), collectedAt = new Date(Date.now() - Math.max(0, Number(age_hours || 0)) * 3600000);
    const cur = (await pool.query('SELECT * FROM blood_stocks WHERE hospital_id = $1 AND blood_group = $2 AND component = $3', [req.hospital.id, blood_group, comp])).rows[0];
    let row;
    if (cur) {
      const nextBags = delta !== undefined ? Math.max(0, Number(cur.bags) + Number(delta)) : Math.max(0, Number(bags));
      row = (await pool.query('UPDATE blood_stocks SET bags = $1, collected_at = CASE WHEN $2 > 0 THEN $3 ELSE collected_at END, updated_at = NOW() WHERE id = $4 RETURNING *', [nextBags, Number(age_hours || 0), collectedAt, cur.id])).rows[0];
    } else {
      row = (await pool.query('INSERT INTO blood_stocks (hospital_id, blood_group, component, bags, collected_at) VALUES ($1,$2,$3,$4,$5) RETURNING *', [req.hospital.id, blood_group, comp, Math.max(0, Number(bags || delta || 0)), collectedAt])).rows[0];
    }
    await pool.query('UPDATE hospitals SET last_stock_update = NOW() WHERE id = $1', [req.hospital.id]);
    res.json({ stock: row });
  });

  app.put('/api/hospital/beds', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Only Verified profile can update Beds & ICU.' });
    const { total_beds, avail_beds, total_icu, avail_icu, total_nicu, avail_nicu, total_ccu, avail_ccu } = req.body;
    const upd = (await pool.query(`UPDATE hospitals SET total_beds=$1, avail_beds=$2, total_icu=$3, avail_icu=$4, total_nicu=$5, avail_nicu=$6, total_ccu=$7, avail_ccu=$8 WHERE id=$9 RETURNING *`, [Number(total_beds || 0), Number(avail_beds || 0), Number(total_icu || 0), Number(avail_icu || 0), Number(total_nicu || 0), Number(avail_nicu || 0), Number(total_ccu || 0), Number(avail_ccu || 0), req.hospital.id])).rows[0];
    const { password_hash, ...safeH } = upd; res.json({ hospital: safeH });
  });

  app.post('/api/hospital/doctors', hAuth, async (req, res) => {
    if (!req.hospital.is_verified) return res.status(403).json({ error: 'Only Verified profile can add Doctors.' });
    const { name, specialty, qualification, fee, schedule_text, photo_url } = req.body;
    if (!name) return res.status(400).json({ error: 'Doctor name required' });
    res.json({ doctor: (await pool.query(`INSERT INTO hospital_doctors (hospital_id, name, specialty, qualification, fee, schedule_text, photo_url, is_online) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE) RETURNING *`, [req.hospital.id, name.trim(), specialty || 'General Physician', qualification || '', Number(fee || 500), schedule_text || 'Daily', photo_url || null])).rows[0] });
  });
  app.put('/api/hospital/doctors/:id/toggle', hAuth, async (req, res) => { if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified required' }); res.json({ doctor: (await pool.query('UPDATE hospital_doctors SET is_online = NOT is_online WHERE id = $1 AND hospital_id = $2 RETURNING *', [req.params.id, req.hospital.id])).rows[0] }); });
  app.delete('/api/hospital/doctors/:id', hAuth, async (req, res) => { if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified required' }); await pool.query('DELETE FROM hospital_doctors WHERE id = $1 AND hospital_id = $2', [req.params.id, req.hospital.id]); res.json({ deleted: true }); });
  app.put('/api/hospital/appointments/:id', hAuth, async (req, res) => { if (!req.hospital.is_verified) return res.status(403).json({ error: 'Verified required' }); res.json({ appointment: (await pool.query('UPDATE doctor_appointments SET status = $1 WHERE id = $2 AND hospital_id = $3 RETURNING *', [(req.body.status || 'CONFIRMED').toUpperCase(), req.params.id, req.hospital.id])).rows[0] }); });

  app.get('/api/public/blood-hospitals', async (req, res) => {
    try {
      const lat = Number(req.query.lat || 23.8103), lng = Number(req.query.lng || 90.4125), radiusKm = Math.min(200, Math.max(1, Number(req.query.radius_km || 50)));
      const orgType = String(req.query.org_type || 'ALL').trim().toUpperCase(), bloodGroup = String(req.query.blood_group || 'ALL').trim().toUpperCase(), component = String(req.query.component || 'ALL').trim().toUpperCase(), q = String(req.query.q || '').trim().toLowerCase();
      const hospitals = (await pool.query('SELECT * FROM hospitals WHERE is_active = TRUE')).rows;
      const stocks = (await pool.query('SELECT * FROM blood_stocks WHERE bags > 0 ORDER BY updated_at DESC')).rows;
      const doctors = (await pool.query('SELECT * FROM hospital_doctors WHERE is_active = TRUE ORDER BY is_online DESC, id DESC')).rows;
      const donors = (await pool.query('SELECT * FROM voluntary_blood_donors ORDER BY id DESC')).rows;
      const list = [];
      for (const h of hospitals) {
        const dist = Number(haversineKm(lat, lng, h.lat, h.lng).toFixed(2));
        if (dist > radiusKm) continue;
        if (orgType !== 'ALL' && (h.org_type || 'HOSPITAL').toUpperCase() !== orgType) continue;
        if (q && !(h.name || '').toLowerCase().includes(q) && !(h.address || '').toLowerCase().includes(q)) continue;
        const hStocks = h.allow_blood_bank ? stocks.filter((s) => s.hospital_id === h.id && (component === 'ALL' || s.component === component)) : [];
        const hDonors = donors.filter((d) => d.org_id === h.id && (bloodGroup === 'ALL' || d.blood_group.toUpperCase() === bloodGroup));
        if (bloodGroup !== 'ALL' && !hStocks.some((s) => s.blood_group.toUpperCase() === bloodGroup) && !hDonors.length) continue;
        const base = { id: h.id, org_type: h.org_type || 'HOSPITAL', allow_blood_bank: !!h.allow_blood_bank, name: h.name, phone: h.phone, emergency_phone: h.emergency_phone || h.phone, address: h.address, lat: h.lat, lng: h.lng, logo_url: h.logo_url || null, website: h.website || null, distance_km: dist, is_verified: !!h.is_verified, last_stock_update: h.last_stock_update, stocks: hStocks, voluntary_donors: hDonors };
        if (h.is_verified) {
          base.total_beds = h.total_beds; base.avail_beds = h.avail_beds; base.total_icu = h.total_icu; base.avail_icu = h.avail_icu;
          base.total_nicu = h.total_nicu; base.avail_nicu = h.avail_nicu; base.total_ccu = h.total_ccu; base.avail_ccu = h.avail_ccu;
          base.nurse_count = h.nurse_count; base.staff_count = h.staff_count; base.medical_tests = h.medical_tests || [];
          base.operation_costs = h.operation_costs || []; base.caregiver_packages = h.caregiver_packages || []; base.ngo_projects = h.ngo_projects || [];
          base.doctors = doctors.filter((d) => d.hospital_id === h.id);
        } else base.doctors = [];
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
      if (!(await pool.query('SELECT id FROM hospital_doctors WHERE id = $1 AND hospital_id = $2', [doctor_id, hospital_id])).rows[0]) return res.status(404).json({ error: 'Doctor not found' });
      res.json({ appointment: (await pool.query(`INSERT INTO doctor_appointments (hospital_id, doctor_id, rider_id, patient_name, patient_phone, appointment_date, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [hospital_id, doctor_id, req.user.id, patient_name, patient_phone, appointment_date || 'Today', notes || ''])).rows[0] });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  app.get('/api/appointments/my', auth(['RIDER']), async (req, res) => res.json({ appointments: (await pool.query(`SELECT da.*, h.name AS hospital_name, h.phone AS hospital_phone, hd.name AS doctor_name, hd.specialty, hd.fee, hd.is_online FROM doctor_appointments da JOIN hospitals h ON da.hospital_id = h.id LEFT JOIN hospital_doctors hd ON da.doctor_id = hd.id WHERE da.rider_id = $1 ORDER BY da.id DESC LIMIT 30`, [req.user.id])).rows }));
  app.get('/api/admin/hospitals', auth(['ADMIN']), async (req, res) => {
    const rows = (await pool.query(
      `SELECT h.id, h.org_type, h.name, h.phone, h.email, h.address, h.lat, h.lng, h.emergency_phone, h.website, h.logo_url,
       h.allow_blood_bank, h.is_verified, h.is_active, h.avail_beds, h.total_beds, h.avail_icu, h.total_icu,
       h.avail_nicu, h.total_nicu, h.last_stock_update,
       (SELECT COALESCE(SUM(bags),0) FROM blood_stocks WHERE hospital_id = h.id) AS total_blood_bags,
       (SELECT COUNT(*) FROM hospital_doctors WHERE hospital_id = h.id) AS doctor_count
       FROM hospitals h ORDER BY h.id DESC`
    )).rows;
    res.json({ hospitals: rows });
  });

  app.post('/api/admin/hospitals', auth(['ADMIN']), async (req, res) => {
    try {
      const { name, phone, email, password, address, lat, lng, emergency_phone, logo_url, org_type, is_verified, allow_blood_bank } = req.body;
      if (!name || !phone || !password) return res.status(400).json({ error: 'Name, phone & password required' });
      const cleanPhone = String(phone).replace(/[\s-]/g, ''), hash = await bcrypt.hash(password, 10), cat = String(org_type || 'HOSPITAL').toUpperCase();
      const allowBlood = allow_blood_bank !== undefined ? !!allow_blood_bank : ['HOSPITAL', 'NGO', 'FOUNDATION'].includes(cat);
      res.json({ hospital: (await pool.query(`INSERT INTO hospitals (name, phone, email, password_hash, address, lat, lng, emergency_phone, logo_url, org_type, allow_blood_bank, is_verified) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, org_type, name, phone, email, address, lat, lng, logo_url, allow_blood_bank, is_verified, is_active`, [name.trim(), cleanPhone, email || null, hash, address || 'Dhaka', Number(lat || 23.8103), Number(lng || 90.4125), emergency_phone || cleanPhone, logo_url || null, cat, allowBlood, !!is_verified])).rows[0] });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.put('/api/admin/hospitals/:id', auth(['ADMIN']), async (req, res) => {
    try {
      const { name, phone, emergency_phone, address, lat, lng, logo_url, new_password } = req.body;
      const hash = (new_password && String(new_password).trim()) ? await bcrypt.hash(String(new_password).trim(), 10) : null;
      const cleanPhone = phone ? String(phone).replace(/[\s-]/g, '') : null;
      res.json({ hospital: (await pool.query(`UPDATE hospitals SET name=COALESCE($1,name), phone=COALESCE($2,phone), emergency_phone=COALESCE($3,emergency_phone), address=COALESCE($4,address), lat=COALESCE($5,lat), lng=COALESCE($6,lng), logo_url=COALESCE($7,logo_url), password_hash=COALESCE($8,password_hash) WHERE id=$9 RETURNING id, org_type, name, phone, emergency_phone, address, lat, lng, logo_url, allow_blood_bank, is_verified, is_active`, [name ? name.trim() : null, cleanPhone, emergency_phone || null, address || null, lat ? Number(lat) : null, lng ? Number(lng) : null, logo_url !== undefined ? logo_url : null, hash, req.params.id])).rows[0] });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.put('/api/admin/hospitals/:id/verify', auth(['ADMIN']), async (req, res) => res.json({ hospital: (await pool.query('UPDATE hospitals SET is_verified = NOT is_verified WHERE id = $1 RETURNING id, name, is_verified', [req.params.id])).rows[0] }));
  app.put('/api/admin/hospitals/:id/toggle-blood', auth(['ADMIN']), async (req, res) => res.json({ hospital: (await pool.query('UPDATE hospitals SET allow_blood_bank = NOT COALESCE(allow_blood_bank, TRUE) WHERE id = $1 RETURNING id, name, allow_blood_bank', [req.params.id])).rows[0] }));
  app.put('/api/admin/hospitals/:id/toggle-active', auth(['ADMIN']), async (req, res) => res.json({ hospital: (await pool.query('UPDATE hospitals SET is_active = NOT is_active WHERE id = $1 RETURNING id, name, is_active', [req.params.id])).rows[0] }));
  app.delete('/api/admin/hospitals/:id', auth(['ADMIN']), async (req, res) => { await pool.query('DELETE FROM hospitals WHERE id = $1', [req.params.id]); res.json({ deleted: true }); });

  app.get('/api/admin/subadmins', auth(['ADMIN']), async (req, res) => {
    if (req.user.admin_role && req.user.admin_role !== 'SUPER') return res.status(403).json({ error: 'Super Admin only' });
    res.json({ subadmins: (await pool.query("SELECT id, name, phone, email, is_active, admin_role, admin_permissions, created_at FROM users WHERE role = 'ADMIN' ORDER BY id ASC")).rows });
  });
  app.post('/api/admin/subadmins', auth(['ADMIN']), async (req, res) => {
    if (req.user.admin_role && req.user.admin_role !== 'SUPER') return res.status(403).json({ error: 'Super Admin only' });
    try {
      const { name, phone, email, password, permissions } = req.body;
      if (!name || (!phone && !email) || !password) return res.status(400).json({ error: 'Name, Phone/Email & Password required' });
      const hash = await bcrypt.hash(password, 10), cleanPhone = phone ? String(phone).replace(/[\s-]/g, '') : `ADM_${Date.now()}`;
      res.json({ subadmin: (await pool.query(`INSERT INTO users (name, phone, email, password_hash, role, vehicle_key, admin_role, admin_permissions) VALUES ($1,$2,$3,$4,'ADMIN','','SUB',$5) RETURNING id, name, phone, email, admin_role, admin_permissions, is_active`, [name.trim(), cleanPhone, email ? email.trim().toLowerCase() : null, hash, JSON.stringify(permissions || {})])).rows[0] });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  app.put('/api/admin/subadmins/:id', auth(['ADMIN']), async (req, res) => {
    if (req.user.admin_role && req.user.admin_role !== 'SUPER') return res.status(403).json({ error: 'Super Admin only' });
    const { name, phone, email, new_password, permissions, is_active } = req.body;
    const hash = (new_password && String(new_password).trim()) ? await bcrypt.hash(String(new_password).trim(), 10) : null;
    res.json({ subadmin: (await pool.query(`UPDATE users SET name=COALESCE($1,name), phone=COALESCE($2,phone), email=COALESCE($3,email), password_hash=COALESCE($4,password_hash), admin_permissions=COALESCE($5::jsonb,admin_permissions), is_active=COALESCE($6,is_active) WHERE id=$7 AND role='ADMIN' RETURNING id, name, phone, email, admin_role, admin_permissions, is_active`, [name || null, phone || null, email ? email.toLowerCase() : null, hash, permissions ? JSON.stringify(permissions) : null, is_active !== undefined ? is_active : null, req.params.id])).rows[0] });
  });
  app.delete('/api/admin/subadmins/:id', auth(['ADMIN']), async (req, res) => {
    if (req.user.admin_role && req.user.admin_role !== 'SUPER') return res.status(403).json({ error: 'Super Admin only' });
    if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
    await pool.query("DELETE FROM users WHERE id = $1 AND role = 'ADMIN'", [req.params.id]); res.json({ deleted: true });
  });

  app.post('/api/admin/drivers/:id/toggle-category', auth(['ADMIN']), async (req, res) => {
    const cat = String(req.body.category || '').toUpperCase(); if (!cat) return res.status(400).json({ error: 'Category required' });
    const dp = (await pool.query('SELECT vehicle_type, allowed_categories FROM driver_profiles WHERE user_id = $1', [req.params.id])).rows[0];
    if (!dp) return res.status(404).json({ error: 'Driver not found' });
    let list = Array.isArray(dp.allowed_categories) && dp.allowed_categories.length ? [...dp.allowed_categories] : [dp.vehicle_type];
    if (list.includes(cat)) list = list.filter((x) => x !== cat); else list.push(cat);
    res.json((await pool.query('UPDATE driver_profiles SET allowed_categories = $1::jsonb WHERE user_id = $2 RETURNING *', [JSON.stringify(list), req.params.id])).rows[0]);
  });

  app.post('/api/admin/drivers/:id/doc-verify', auth(['ADMIN']), async (req, res) => {
    const { doc_name, status, reason } = req.body;
    if (!doc_name || !['APPROVED', 'REJECTED', 'PENDING'].includes(status)) return res.status(400).json({ error: 'Invalid input' });
    const dp = (await pool.query('SELECT docs_status_json FROM driver_profiles WHERE user_id = $1', [req.params.id])).rows[0];
    const nextMap = { ...(dp?.docs_status_json || {}), [doc_name]: { status, reason: status === 'REJECTED' ? (reason || 'Documents not valid') : '' } };
    res.json((await pool.query('UPDATE driver_profiles SET docs_status_json = $1::jsonb WHERE user_id = $2 RETURNING *', [JSON.stringify(nextMap), req.params.id])).rows[0]);
  });

  app.post('/api/rides/:id/propose-fare', auth(['DRIVER']), async (req, res) => {
    const amt = Number(req.body.proposed_fare || 0); if (amt <= 0) return res.status(400).json({ error: 'Valid fare required' });
    const r = (await pool.query("UPDATE rides SET proposed_fare = $1, fare_proposal_status = 'PENDING' WHERE id = $2 AND driver_id = $3 AND status IN ('ACCEPTED','ARRIVED','STARTED') RETURNING *", [amt, req.params.id, req.user.id])).rows[0];
    if (!r) return res.status(404).json({ error: 'Active ride not found' });
    io.to(`rider_${r.rider_id}`).emit('fare_proposed', { ride: r, proposed_fare: amt }); res.json({ ride: r });
  });

  app.post('/api/rides/:id/respond-fare', auth(['RIDER']), async (req, res) => {
    const accept = !!req.body.accept;
    const r = (await pool.query(`UPDATE rides SET estimated_fare = CASE WHEN $1 THEN COALESCE(proposed_fare, estimated_fare) ELSE estimated_fare END, fare_proposal_status = $2 WHERE id = $3 AND rider_id = $4 AND fare_proposal_status = 'PENDING' RETURNING *`, [accept, accept ? 'ACCEPTED' : 'REJECTED', req.params.id, req.user.id])).rows[0];
    if (!r) return res.status(404).json({ error: 'No pending fare proposal' });
    if (r.driver_id) io.to(`driver_${r.driver_id}`).emit('fare_proposal_responded', { ride: r, accepted: accept });
    res.json({ ride: r, accepted: accept });
  });

  app.post('/api/rides/:id/bid', auth(['DRIVER']), async (req, res) => {
    try {
      const amount = Number(req.body.bid_amount || 0); if (amount <= 0) return res.status(400).json({ error: 'Enter a valid bid amount' });
      const ride = (await pool.query("SELECT * FROM rides WHERE id = $1 AND status = 'SEARCHING'", [req.params.id])).rows[0];
      if (!ride) return res.status(400).json({ error: 'Ride no longer searching' });
      const bid = (await pool.query(`INSERT INTO ride_bids (ride_id, driver_id, bid_amount, note) VALUES ($1,$2,$3,$4) ON CONFLICT (ride_id, driver_id) DO UPDATE SET bid_amount = $3, note = $4, status = 'PENDING', created_at = NOW() RETURNING *`, [ride.id, req.user.id, amount, req.body.note || ''])).rows[0];
      const dInfo = (await pool.query('SELECT u.name, u.phone, u.avatar_url, dp.vehicle_model, dp.plate_number, dp.rating FROM users u LEFT JOIN driver_profiles dp ON u.id = dp.user_id WHERE u.id = $1', [req.user.id])).rows[0];
      const fullBid = { ...bid, ...dInfo }; io.to(`rider_${ride.rider_id}`).emit('new_ride_bid', { ride_id: ride.id, bid: fullBid });
      res.json({ bid: fullBid });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
  app.get('/api/rides/:id/bids', auth(['RIDER', 'DRIVER']), async (req, res) => res.json({ bids: (await pool.query(`SELECT rb.*, u.name, u.phone, u.avatar_url, dp.vehicle_model, dp.plate_number, dp.rating FROM ride_bids rb JOIN users u ON rb.driver_id = u.id LEFT JOIN driver_profiles dp ON u.id = dp.user_id WHERE rb.ride_id = $1 AND rb.status = 'PENDING' ORDER BY rb.bid_amount ASC`, [req.params.id])).rows }));
  app.post('/api/rides/:id/accept-bid', auth(['RIDER']), async (req, res) => {
    try {
      const bid = (await pool.query("SELECT * FROM ride_bids WHERE id = $1 AND ride_id = $2 AND status = 'PENDING'", [req.body.bid_id, req.params.id])).rows[0];
      if (!bid) return res.status(404).json({ error: 'Bid not found' });
      const upd = (await pool.query("UPDATE rides SET driver_id = $1, estimated_fare = $2, status = 'ACCEPTED', driver_arrived_at = NOW() WHERE id = $3 AND rider_id = $4 AND status = 'SEARCHING' RETURNING *", [bid.driver_id, bid.bid_amount, req.params.id, req.user.id])).rows[0];
      if (!upd) return res.status(400).json({ error: 'Ride already confirmed or cancelled' });
      await pool.query("UPDATE ride_bids SET status = CASE WHEN id = $1 THEN 'ACCEPTED' ELSE 'REJECTED' END WHERE ride_id = $2", [bid.id, req.params.id]);
      const fullRide = (await pool.query(`SELECT r.*, ru.name AS rider_name, ru.phone AS rider_phone, du.name AS driver_name, du.phone AS driver_phone, du.avatar_url AS driver_avatar, dp.plate_number, dp.vehicle_model, dp.rating AS driver_rating FROM rides r LEFT JOIN users ru ON r.rider_id = ru.id LEFT JOIN users du ON r.driver_id = du.id LEFT JOIN driver_profiles dp ON r.driver_id = dp.user_id WHERE r.id = $1`, [upd.id])).rows[0];
      io.emit('ride_offer_cancelled', { id: upd.id }); io.to(`driver_${bid.driver_id}`).emit('bid_accepted', fullRide); io.to(`rider_${upd.rider_id}`).emit('ride_accepted', fullRide);
      res.json({ ride: fullRide });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.post('/api/truck/rent-request', auth(['RIDER']), async (req, res) => {
    try {
      const { vehicle_type, duration_text, start_date, location, budget, notes, phone, email } = req.body;
      const u = (await pool.query('SELECT phone, email FROM users WHERE id = $1', [req.user.id])).rows[0] || {};
      const rent = (await pool.query(
        `INSERT INTO monthly_rentals (user_id, vehicle_type, purpose, start_date, duration_text, offered_budget, phone, email, location, notes, status)
         VALUES ($1,$2,'Commercial Cargo Rent',$3,$4,$5,$6,$7,$8,$9,'PENDING') RETURNING *`,
        [req.user.id, vehicle_type || 'Truck', start_date || 'ASAP', duration_text || '1 Month', Number(budget || 0), phone || u.phone || '', email || u.email || null, location || 'Dhaka', notes || '']
      )).rows[0];
      res.json({ rent_request: rent });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });
}

module.exports = { AMBULANCE_TYPES, TRUCK_TYPES, DEFAULT_AMB_ADDON_RATES, DEFAULT_TRK_LABOR_RATES, DEFAULT_HEALTHCARE_CATS, initLogisticsAndHospital, registerHospitalAndLogisticsRoutes };
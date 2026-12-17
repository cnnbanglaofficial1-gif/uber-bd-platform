const bcrypt = require('bcryptjs');

let waState = {
  sock: null,
  status: 'DISCONNECTED',
  qr: null,
  phone: null,
  name: null,
  connecting: false,
  lastError: null
};

function toWaJid(rawPhone, dialCode = '+880') {
  let d = String(rawPhone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('01') && d.length === 11) d = '880' + d.slice(1);
  else if (d.startsWith('0') && dialCode) d = dialCode.replace(/\D/g, '') + d.slice(1);
  return `${d}@s.whatsapp.net`;
}

function formatCleanPhone(rawPhone, dialCode = '+880') {
  const s = String(rawPhone || '').trim();
  if (s.startsWith('+')) return s.replace(/\s+/g, '');
  const d = s.replace(/\D/g, '');
  const cc = String(dialCode || '+880').replace(/\D/g, '');
  if (d.startsWith(cc)) return `+${d}`;
  if (d.startsWith('0')) return `+${cc}${d.slice(1)}`;
  return `+${cc}${d}`;
}

async function initWhatsAppOtp(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wa_auth_store (
      key VARCHAR(160) PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS otp_verifications (
      id SERIAL PRIMARY KEY,
      target VARCHAR(120) NOT NULL,
      channel VARCHAR(20) DEFAULT 'WHATSAPP',
      purpose VARCHAR(30) NOT NULL,
      role VARCHAR(20) DEFAULT 'RIDER',
      code VARCHAR(10) NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      used BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);
}

async function usePgAuthState(pool, BufferJSON, initAuthCreds, proto) {
  const rowsRes = await pool.query('SELECT key, value FROM wa_auth_store');
  const cache = new Map();
  for (const row of rowsRes.rows) {
    try { cache.set(row.key, JSON.parse(row.value, BufferJSON.reviver)); } catch {}
  }
  const writeData = async (key, data) => {
    cache.set(key, data);
    const val = JSON.stringify(data, BufferJSON.replacer);
    await pool.query('INSERT INTO wa_auth_store (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, val]);
  };
  const removeData = async (key) => {
    cache.delete(key);
    await pool.query('DELETE FROM wa_auth_store WHERE key = $1', [key]);
  };

  const creds = cache.get('creds') || initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            let val = cache.get(`${type}-${id}`) || null;
            if (type === 'app-state-sync-key' && val) val = proto.Message.AppStateSyncKeyData.fromObject(val);
            data[id] = val;
          }
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const val = data[category][id];
              tasks.push(val ? writeData(`${category}-${id}`, val) : removeData(`${category}-${id}`));
            }
          }
          await Promise.all(tasks);
        }
      }
    },
    saveCreds: () => writeData('creds', creds)
  };
}

async function startWhatsAppBot(pool) {
  if (waState.connecting) return;
  waState.connecting = true;
  waState.status = 'CONNECTING';
  try {
    const baileys = await import('@whiskeysockets/baileys');
    const pino = (await import('pino')).default;
    const makeWASocket = baileys.default || baileys.makeWASocket;
    const { DisconnectReason, initAuthCreds, BufferJSON, proto, fetchLatestBaileysVersion } = baileys;
    const { state, saveCreds } = await usePgAuthState(pool, BufferJSON, initAuthCreds, proto);
    let version;
    try { version = (await fetchLatestBaileysVersion()).version; } catch {}

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['ZODDIR', 'Chrome', '1.0.0']
    });
    waState.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        waState.qr = qr;
        waState.status = 'QR_READY';
      }
      if (connection === 'open') {
        waState.status = 'CONNECTED';
        waState.qr = null;
        waState.lastError = null;
        waState.phone = sock.user?.id?.split(':')[0] || sock.user?.id || '';
        waState.name = sock.user?.name || 'ZODDIR WhatsApp';
      } else if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        waState.lastError = lastDisconnect?.error?.message || ('Code ' + code);
        waState.status = 'DISCONNECTED';
        waState.qr = null;
        waState.sock = null;
        if (code !== DisconnectReason.loggedOut) {
          setTimeout(() => startWhatsAppBot(pool), 4000);
        } else {
          await pool.query('DELETE FROM wa_auth_store').catch(() => {});
        }
      }
    });
  } catch (e) {
    console.error('WhatsApp Bot Note:', e.message);
    waState.status = 'DISCONNECTED';
  } finally {
    waState.connecting = false;
  }
}

async function sendWhatsAppMessage(phone, dialCode, text) {
  for (let i = 0; i < 5 && waState.status === 'CONNECTING'; i++) await new Promise(r => setTimeout(r, 500));
  if (!waState.sock || waState.status !== 'CONNECTED') {
    throw new Error('WhatsApp সার্ভার কানেক্ট করা নেই! অ্যাডমিন প্যানেল থেকে QR স্ক্যান করে কানেক্ট করুন।');
  }
  const jid = toWaJid(phone, dialCode);
  if (!jid) throw new Error('সঠিক মোবাইল নম্বর দিন');
  try {
    const [chk] = await waState.sock.onWhatsApp(jid);
    if (!chk?.exists) throw new Error('এই নম্বরে কোনো WhatsApp অ্যাকাউন্ট খোলা নেই!');
    await waState.sock.sendMessage(chk.jid, { text });
  } catch (e) {
    if (e.message.includes('WhatsApp')) throw e;
    await waState.sock.sendMessage(jid, { text });
  }
}
function registerWhatsAppOtpRoutes(app, { pool, auth, normalizePhoneCandidates }) {
  pool.query('SELECT COUNT(*) FROM wa_auth_store')
    .then((r) => { if (Number(r.rows[0]?.count || 0) > 0) startWhatsAppBot(pool); })
    .catch(() => {});

  app.get('/api/admin/whatsapp/status', auth(['ADMIN']), (req, res) => {
    res.json({ status: waState.status, qr: waState.qr, phone: waState.phone, name: waState.name, last_error: waState.lastError });
  });

  app.post('/api/admin/whatsapp/connect', auth(['ADMIN']), async (req, res) => {
    waState.qr = null;
    startWhatsAppBot(pool);
    res.json({ ok: true, status: waState.status });
  });

  app.post('/api/admin/whatsapp/logout', auth(['ADMIN']), async (req, res) => {
    try { await waState.sock?.logout(); } catch {}
    waState.sock = null; waState.qr = null; waState.phone = null; waState.status = 'DISCONNECTED';
    await pool.query('DELETE FROM wa_auth_store').catch(() => {});
    res.json({ ok: true });
  });

  app.post('/api/admin/whatsapp/test', auth(['ADMIN']), async (req, res) => {
    try {
      await sendWhatsAppMessage(req.body.phone, req.body.dial_code || '+880', '✅ *ZODDIR WhatsApp OTP System Connected!*');
      res.json({ sent: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/auth/forgot-whatsapp', async (req, res) => {
    try {
      const dial = req.body.dial_code || '+880';
      const userRole = req.body.role === 'DRIVER' ? 'DRIVER' : 'RIDER';
      const rawPhone = String(req.body.phone || '').trim();
      if (!rawPhone) return res.status(400).json({ error: 'মোবাইল নম্বর দিন!' });
      const cands = normalizePhoneCandidates(rawPhone, dial);
      const uRes = await pool.query('SELECT id, name, phone FROM users WHERE phone = ANY($1) AND role = $2 LIMIT 1', [cands, userRole]);
      if (!uRes.rows.length) return res.status(404).json({ error: 'এই নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি!' });
      const u = uRes.rows[0];
      const code = String(Math.floor(100000 + Math.random() * 900000));
      await pool.query("INSERT INTO otp_verifications (target, channel, purpose, role, code, expires_at) VALUES ($1,'WHATSAPP','FORGOT_PASSWORD',$2,$3, NOW() + INTERVAL '10 minutes')", [u.phone, userRole, code]);
      await sendWhatsAppMessage(u.phone, dial, `*ZODDIR Password Reset*\n\nহ্যালো ${u.name || 'User'}, আপনার পাসওয়ার্ড রিসেট কোড হলো: *${code}*\n\nএই কোডটি ১০ মিনিট কার্যকর থাকবে।`);
      res.json({ sent: true, message: 'আপনার WhatsApp-এ ৬ ডিজিটের কোড পাঠানো হয়েছে!' });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/auth/reset-whatsapp', async (req, res) => {
    try {
      const dial = req.body.dial_code || '+880';
      const userRole = req.body.role === 'DRIVER' ? 'DRIVER' : 'RIDER';
      const code = String(req.body.code || '').trim();
      const newPass = String(req.body.new_password || '');
      if (newPass.length < 4) return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের দিন' });
      const cands = normalizePhoneCandidates(String(req.body.phone || '').trim(), dial);
      const otpRes = await pool.query("SELECT id FROM otp_verifications WHERE target = ANY($1) AND purpose = 'FORGOT_PASSWORD' AND role = $2 AND code = $3 AND used = FALSE AND expires_at > NOW() ORDER BY id DESC LIMIT 1", [cands, userRole, code]);
      if (!otpRes.rows.length) return res.status(400).json({ error: 'ভুল অথবা মেয়াদোত্তীর্ণ WhatsApp কোড!' });
      await pool.query('UPDATE otp_verifications SET used = TRUE WHERE id = $1', [otpRes.rows[0].id]);
      const hash = await bcrypt.hash(newPass, 10);
      await pool.query('UPDATE users SET password_hash = $1 WHERE phone = ANY($2) AND role = $3', [hash, cands, userRole]);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/profile/phone-otp/send', auth(['RIDER', 'DRIVER']), async (req, res) => {
    try {
      const dial = req.body.dial_code || '+880';
      const rawNew = String(req.body.new_phone || '').trim();
      if (rawNew.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'সঠিক নতুন মোবাইল নম্বর দিন' });
      const cleanNew = formatCleanPhone(rawNew, dial);
      const cands = normalizePhoneCandidates(cleanNew, dial);
      if (req.user.role === 'RIDER') {
        const dup = await pool.query("SELECT id FROM users WHERE id != $1 AND role = 'RIDER' AND phone = ANY($2) LIMIT 1", [req.user.id, cands]);
        if (dup.rows.length) return res.status(400).json({ error: 'এই মোবাইল নম্বর দিয়ে আগেই একটি রাইডার অ্যাকাউন্ট খোলা আছে!' });
      } else {
        const me = (await pool.query('SELECT vehicle_key FROM users WHERE id = $1', [req.user.id])).rows[0];
        const dup = await pool.query("SELECT id FROM users WHERE id != $1 AND role = 'DRIVER' AND vehicle_key = $2 AND phone = ANY($3) LIMIT 1", [req.user.id, me?.vehicle_key || '', cands]);
        if (dup.rows.length) return res.status(400).json({ error: 'এই ক্যাটাগরিতে নম্বরটি আগেই ব্যবহার হয়েছে!' });
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      await pool.query("INSERT INTO otp_verifications (target, channel, purpose, role, code, expires_at) VALUES ($1,'WHATSAPP','CHANGE_PHONE',$2,$3, NOW() + INTERVAL '10 minutes')", [cleanNew, req.user.role, code]);
      await sendWhatsAppMessage(cleanNew, dial, `*ZODDIR Phone Verification*\n\nনতুন মোবাইল নম্বর নিশ্চিত করতে আপনার কোড: *${code}*\nমেয়াদ: ১০ মিনিট।`);
      res.json({ sent: true, new_phone: cleanNew });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post('/api/profile/phone-otp/verify', auth(['RIDER', 'DRIVER']), async (req, res) => {
    try {
      const dial = req.body.dial_code || '+880';
      const cleanNew = formatCleanPhone(String(req.body.new_phone || '').trim(), dial);
      const code = String(req.body.code || '').trim();
      const otpRes = await pool.query("SELECT id FROM otp_verifications WHERE target = $1 AND purpose = 'CHANGE_PHONE' AND role = $2 AND code = $3 AND used = FALSE AND expires_at > NOW() ORDER BY id DESC LIMIT 1", [cleanNew, req.user.role, code]);
      if (!otpRes.rows.length) return res.status(400).json({ error: 'ভুল অথবা মেয়াদোত্তীর্ণ WhatsApp কোড!' });
      await pool.query('UPDATE otp_verifications SET used = TRUE WHERE id = $1', [otpRes.rows[0].id]);
      const upd = (await pool.query('UPDATE users SET phone = $1 WHERE id = $2 RETURNING id, name, phone, email, gender, role, vehicle_key, avatar_url, bkash_number, nagad_number', [cleanNew, req.user.id])).rows[0];
      res.json({ success: true, user: upd });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}

module.exports = { initWhatsAppOtp, registerWhatsAppOtpRoutes };
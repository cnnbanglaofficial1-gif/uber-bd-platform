const path = require('path');
const axios = require('axios');
async function initRideChat(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ride_messages (
      id SERIAL PRIMARY KEY,
      ride_id INT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
      sender_id INT NOT NULL,
      sender_role VARCHAR(20) NOT NULL,
      msg_type VARCHAR(20) DEFAULT 'TEXT',
      content TEXT DEFAULT '',
      audio_b64 TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);
}

function registerRideChatRoutes(app, { pool, io, auth }) {
  app.get('/webrtc-call.html', (req, res) => res.sendFile(path.join(__dirname, 'webrtc-call.html')));
  let cfIceCache = { ts: 0, servers: null };

  async function getTurnConfig() {
    const res = await pool.query("SELECT key, value FROM app_settings WHERE key IN ('turn_provider','metered_turn_user','metered_turn_pass','cf_turn_key_id','cf_turn_api_token')");
    const m = {};
    res.rows.forEach(r => { m[r.key] = r.value; });
    return {
      provider: m.turn_provider || 'METERED',
      metered_user: m.metered_turn_user || '',
      metered_pass: m.metered_turn_pass || '',
      cf_key_id: m.cf_turn_key_id || '',
      cf_api_token: m.cf_turn_api_token || ''
    };
  }

  async function buildIceServers(forceRefresh = false) {
    const cfg = await getTurnConfig();
    const stunBase = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

    if (cfg.provider === 'CLOUDFLARE' && cfg.cf_key_id && cfg.cf_api_token) {
      if (!forceRefresh && cfIceCache.servers && Date.now() - cfIceCache.ts < 600000) {
        return { provider: 'CLOUDFLARE', iceServers: cfIceCache.servers };
      }
      const cfRes = await axios.post(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${cfg.cf_key_id.trim()}/credentials/generate-ice-servers`,
        { ttl: 86400 },
        { headers: { Authorization: `Bearer ${cfg.cf_api_token.trim()}`, 'Content-Type': 'application/json' }, timeout: 6000 }
      );
      const cfList = Array.isArray(cfRes.data?.iceServers) ? cfRes.data.iceServers : (cfRes.data?.iceServers ? [cfRes.data.iceServers] : []);
      const combined = [...stunBase, ...cfList];
      cfIceCache = { ts: Date.now(), servers: combined };
      return { provider: 'CLOUDFLARE', iceServers: combined };
    }

    if (cfg.provider === 'METERED' && cfg.metered_user && cfg.metered_pass) {
      const u = cfg.metered_user.trim(), p = cfg.metered_pass.trim();
      return {
        provider: 'METERED',
        iceServers: [
          ...stunBase,
          { urls: 'stun:stun.relay.metered.ca:80' },
          { urls: 'turn:global.relay.metered.ca:80', username: u, credential: p },
          { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: u, credential: p },
          { urls: 'turn:global.relay.metered.ca:443', username: u, credential: p },
          { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: u, credential: p }
        ]
      };
    }

    return { provider: 'STUN_ONLY', iceServers: stunBase };
  }

  app.get('/api/webrtc/ice', async (req, res) => {
    try { res.json(await buildIceServers(false)); }
    catch { res.json({ provider: 'STUN_ONLY', iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }); }
  });

  app.get('/api/admin/turn-settings', auth(['ADMIN']), async (req, res) => {
    try { res.json(await getTurnConfig()); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.put('/api/admin/turn-settings', auth(['ADMIN']), async (req, res) => {
    try {
      const pairs = [
        ['turn_provider', String(req.body.provider || 'METERED')],
        ['metered_turn_user', String(req.body.metered_user || '').trim()],
        ['metered_turn_pass', String(req.body.metered_pass || '').trim()],
        ['cf_turn_key_id', String(req.body.cf_key_id || '').trim()],
        ['cf_turn_api_token', String(req.body.cf_api_token || '').trim()]
      ];
      for (const [k, v] of pairs) {
        await pool.query('INSERT INTO app_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [k, v]);
      }
      cfIceCache = { ts: 0, servers: null };
      res.json({ ok: true, ...(await getTurnConfig()) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/admin/turn-settings/test', auth(['ADMIN']), async (req, res) => {
    try {
      const out = await buildIceServers(true);
      res.json({ ok: true, provider: out.provider, server_count: out.iceServers.length });
    } catch (e) { res.status(400).json({ error: e.response?.data?.errors?.[0]?.message || e.message }); }
  });
  app.get('/api/rides/:id/chat', auth(['RIDER', 'DRIVER']), async (req, res) => {
    try {
      const r = (await pool.query('SELECT id, rider_id, driver_id FROM rides WHERE id = $1', [req.params.id])).rows[0];
      if (!r || (r.rider_id !== req.user.id && r.driver_id !== req.user.id)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const msgs = (await pool.query('SELECT id, ride_id, sender_id, sender_role, msg_type, content, audio_b64, created_at FROM ride_messages WHERE ride_id = $1 ORDER BY id ASC LIMIT 100', [r.id])).rows;
      res.json({ messages: msgs });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/api/rides/:id/chat', auth(['RIDER', 'DRIVER']), async (req, res) => {
    try {
      const r = (await pool.query('SELECT id, rider_id, driver_id, status FROM rides WHERE id = $1', [req.params.id])).rows[0];
      if (!r || (r.rider_id !== req.user.id && r.driver_id !== req.user.id)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      if (!['ACCEPTED', 'ARRIVED', 'STARTED'].includes(r.status)) {
        return res.status(400).json({ error: 'ট্রিপটি এখন সক্রিয় নয়' });
      }
      const msgType = req.body.msg_type === 'VOICE' ? 'VOICE' : 'TEXT';
      const content = String(req.body.content || '').trim();
      const audioB64 = req.body.audio_b64 || null;
      if (msgType === 'TEXT' && !content) return res.status(400).json({ error: 'মেসেজ লিখুন' });
      if (msgType === 'VOICE' && !audioB64) return res.status(400).json({ error: 'ভয়েস পাওয়া যায়নি' });

      const msg = (await pool.query(
        'INSERT INTO ride_messages (ride_id, sender_id, sender_role, msg_type, content, audio_b64) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
        [r.id, req.user.id, req.user.role, msgType, content, audioB64]
      )).rows[0];

      if (r.rider_id) io.to(`rider_${r.rider_id}`).emit('ride_chat_message', msg);
      if (r.driver_id) io.to(`driver_${r.driver_id}`).emit('ride_chat_message', msg);
      res.json({ message: msg });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
  const ridePeersCache = new Map();
  async function getTargetRoom(d) {
    if (d?.toRole && d?.toId) return `${d.toRole.toLowerCase()}_${d.toId}`;
    if (!d?.rideId) return null;
    let peers = ridePeersCache.get(Number(d.rideId));
    if (!peers) {
      const r = (await pool.query('SELECT rider_id, driver_id FROM rides WHERE id = $1', [d.rideId])).rows[0];
      if (r) { peers = r; ridePeersCache.set(Number(d.rideId), peers); }
    }
    if (!peers) return null;
    if (d.toRole === 'DRIVER' && peers.driver_id) return `driver_${peers.driver_id}`;
    if (d.toRole === 'RIDER' && peers.rider_id) return `rider_${peers.rider_id}`;
    return null;
  }

  io.on('connection', (socket) => {
    socket.on('online_call_ring', async (d) => {
      const rm = await getTargetRoom(d);
      if (rm) io.to(rm).emit('online_call_incoming', d);
    });
    socket.on('online_call_answer', async (d) => {
      const rm = await getTargetRoom(d);
      if (rm) io.to(rm).emit('online_call_answered', d);
    });
    socket.on('online_call_end', async (d) => {
      const rm = await getTargetRoom(d);
      if (rm) io.to(rm).emit('online_call_ended', d);
    });
    socket.on('online_call_voice', async (d) => {
      const rm = await getTargetRoom(d);
      if (rm) io.to(rm).emit('online_call_voice_chunk', d);
    });
    socket.on('online_call_signal', async (d) => {
      const rm = await getTargetRoom(d); if (rm) io.to(rm).emit('online_call_signal', d);
    });
  });
}

module.exports = { initRideChat, registerRideChatRoutes };
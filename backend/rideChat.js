const path = require('path');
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
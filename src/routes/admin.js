import { Router } from 'express';
import { supabaseAdmin } from '../supabase.js';
import { requireAdmin } from '../middleware/auth.js';

const router = Router();
router.use(requireAdmin);

/* Trips CRUD */
router.get('/trips', async (_req, res) => {
  const { data, error } = await supabaseAdmin
    .from('trips').select('*, collections(name)').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/trips', async (req, res) => {
  const { data, error } = await supabaseAdmin.from('trips').insert(req.body).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/trips/:id', async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('trips').update(req.body).eq('id', req.params.id).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

router.delete('/trips/:id', async (req, res) => {
  // Soft delete: keep history, hide from public site
  const { error } = await supabaseAdmin
    .from('trips').update({ is_active: false }).eq('id', req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ ok: true });
});

/* Departures (dated batches) */
router.get('/departures', async (req, res) => {
  let query = supabaseAdmin.from('departures').select('*, trips(title, slug)').order('start_date', { ascending: false });
  if (req.query.trip_id) query = query.eq('trip_id', req.query.trip_id);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

const DEPARTURE_FIELDS = ['trip_id', 'start_date', 'end_date', 'start_time', 'seats_total',
  'seats_booked', 'price_override', 'status'];
const pickDeparture = (body = {}) =>
  Object.fromEntries(DEPARTURE_FIELDS.filter(k => k in body).map(k => [k, body[k] === '' ? null : body[k]]));

router.post('/departures', async (req, res) => {
  const row = pickDeparture(req.body);
  if (!row.trip_id || !row.start_date)
    return res.status(400).json({ error: 'trip_id and start_date are required' });
  const { data, error } = await supabaseAdmin.from('departures').insert(row).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/departures/:id', async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('departures').update(pickDeparture(req.body)).eq('id', req.params.id).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

router.delete('/departures/:id', async (req, res) => {
  const { error } = await supabaseAdmin.from('departures').delete().eq('id', req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.json({ ok: true });
});

/* Bookings inbox */
router.get('/bookings', async (_req, res) => {
  const { data, error } = await supabaseAdmin
    .from('bookings').select('*, trips(title)').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.put('/bookings/:id', async (req, res) => {
  const { status } = req.body || {};
  const { data: before } = await supabaseAdmin
    .from('bookings').select('status, travellers, departure_id').eq('id', req.params.id).single();
  if (!before) return res.status(404).json({ error: 'Booking not found' });

  const { data, error } = await supabaseAdmin
    .from('bookings').update({ status }).eq('id', req.params.id).select().single();
  if (error) return res.status(400).json({ error: error.message });

  // Keep seat counts in sync: confirmed bookings hold seats.
  if (before.departure_id) {
    const wasConfirmed = before.status === 'confirmed';
    const isConfirmed = status === 'confirmed';
    if (wasConfirmed !== isConfirmed) {
      const delta = (isConfirmed ? 1 : -1) * (before.travellers || 1);
      const { data: dep } = await supabaseAdmin
        .from('departures').select('seats_booked').eq('id', before.departure_id).single();
      if (dep) {
        await supabaseAdmin.from('departures')
          .update({ seats_booked: Math.max(dep.seats_booked + delta, 0) }).eq('id', before.departure_id);
      }
    }
  }
  res.json(data);
});

/* Contact inbox */
router.get('/contact', async (_req, res) => {
  const { data, error } = await supabaseAdmin
    .from('contact_messages').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

export default router;

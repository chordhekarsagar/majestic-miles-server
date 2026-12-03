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

/* Collections (name, text, cover photo, display order) */
const COLLECTION_FIELDS = ['name', 'tagline', 'description', 'cover_image'];
const pickCollection = (body = {}) =>
  Object.fromEntries(COLLECTION_FIELDS.filter(k => k in body)
    .map(k => [k, typeof body[k] === 'string' ? body[k].trim() || null : body[k]]));

const slugify = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

router.get('/collections', async (_req, res) => {
  const { data, error } = await supabaseAdmin
    .from('collections').select('*, trips(count)').order('sort_order');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data.map(({ trips, ...c }) => ({ ...c, trip_count: trips?.[0]?.count ?? 0 })));
});

router.post('/collections', async (req, res) => {
  const row = pickCollection(req.body);
  const slug = slugify(row.name || '');
  if (!slug) return res.status(400).json({ error: 'A name is required' });

  const { data: last } = await supabaseAdmin
    .from('collections').select('sort_order').order('sort_order', { ascending: false }).limit(1);
  const { data, error } = await supabaseAdmin.from('collections')
    .insert({ ...row, slug, sort_order: (last?.[0]?.sort_order ?? 0) + 1 }).select().single();
  if (error) {
    const msg = error.code === '23505' ? 'A collection with this name already exists' : error.message;
    return res.status(400).json({ error: msg });
  }
  res.status(201).json(data);
});

/* Declared before /collections/:id so "order" isn't treated as an id. */
router.put('/collections/order', async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids are required' });
  const results = await Promise.all(ids.map((id, i) =>
    supabaseAdmin.from('collections').update({ sort_order: i + 1 }).eq('id', id)));
  const failed = results.find(r => r.error);
  if (failed) return res.status(400).json({ error: failed.error.message });
  res.json({ ok: true });
});

router.put('/collections/:id', async (req, res) => {
  // The slug is deliberately not editable: it is the page's public URL.
  const row = pickCollection(req.body);
  if ('name' in row && !row.name) return res.status(400).json({ error: 'A name is required' });
  const { data, error } = await supabaseAdmin
    .from('collections').update(row).eq('id', req.params.id).select().single();
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

router.delete('/collections/:id', async (req, res) => {
  // Only empty collections, so trips are never silently left without one.
  const { count, error: countError } = await supabaseAdmin
    .from('trips').select('id', { count: 'exact', head: true }).eq('collection_id', req.params.id);
  if (countError) return res.status(400).json({ error: countError.message });
  if (count) return res.status(409).json({ error: `Move its ${count} trip(s) to another collection first` });
  const { error } = await supabaseAdmin.from('collections').delete().eq('id', req.params.id);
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

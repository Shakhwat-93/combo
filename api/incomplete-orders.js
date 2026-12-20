import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { getClientIp } from './_lib/duplicateProtectionService.js';
import { normalizeBdPhone, isValidBdPhone } from '../src/lib/phoneNormalizer.js';

function parseBody(rawBody) {
  if (!rawBody) return {};
  if (typeof rawBody === 'object') return rawBody;
  if (typeof rawBody === 'string') {
    try {
      return JSON.parse(rawBody);
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Clean up incomplete_orders rows matching draft_key and/or canonical phone.
 */
export async function resolveIncompleteOrders({ draft_key, phone } = {}) {
  const canonicalPhone = phone ? normalizeBdPhone(phone) : '';
  const cleanDraftKey = draft_key ? String(draft_key).trim() : '';

  if (!cleanDraftKey && !isValidBdPhone(canonicalPhone)) {
    return { deleted: 0 };
  }

  let deleted = 0;

  if (cleanDraftKey) {
    const { data, error } = await supabaseAdmin
      .from('incomplete_orders')
      .delete()
      .eq('draft_key', cleanDraftKey)
      .select('id');
    if (!error && Array.isArray(data)) deleted += data.length;
  }

  if (isValidBdPhone(canonicalPhone)) {
    const { data, error } = await supabaseAdmin
      .from('incomplete_orders')
      .delete()
      .eq('phone', canonicalPhone)
      .select('id');
    if (!error && Array.isArray(data)) deleted += data.length;
  }

  return { deleted };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const body = parseBody(req.body);
  const action = String(body.action || (req.method === 'DELETE' ? 'resolve' : 'upsert')).toLowerCase();

  try {
    // 1. RESOLVE / CLEANUP when customer completes the real order
    if (action === 'resolve' || req.method === 'DELETE') {
      const result = await resolveIncompleteOrders({
        draft_key: body.draft_key || req.query?.draft_key,
        phone: body.phone || req.query?.phone
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method Not Allowed' });
    }

    // 2. STRICT 11-DIGIT BD PHONE VALIDATION
    const canonicalPhone = normalizeBdPhone(body.phone || '');
    if (!isValidBdPhone(canonicalPhone)) {
      return res.status(200).json({
        success: false,
        skipped: 'invalid_or_incomplete_phone'
      });
    }

    // 3. ANTI-DUPLICATE GUARD: If customer already placed a real order in the last 10 minutes, ignore stale beacon/draft
    const tenMinsAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: recentRealOrders } = await supabaseAdmin
      .from('orders')
      .select('id, created_at')
      .eq('phone', canonicalPhone)
      .gte('created_at', tenMinsAgoIso)
      .limit(1);

    if (recentRealOrders && recentRealOrders.length > 0) {
      await resolveIncompleteOrders({ draft_key: body.draft_key, phone: canonicalPhone });
      return res.status(200).json({
        success: true,
        skipped: 'already_ordered'
      });
    }

    const cleanDraftKey = String(body.draft_key || '').trim() || `draft_${canonicalPhone}_${Date.now()}`;
    const clientIp = body.ip_address && body.ip_address !== 'unknown'
      ? String(body.ip_address)
      : getClientIp(req);

    const qty = Math.max(1, parseInt(body.quantity, 10) || 1);
    const totalPrice = Number(body.total_price ?? body.total ?? 0) || 0;
    const unitPrice = Number(body.unit_price) || (qty > 0 ? Math.round(totalPrice / qty) : totalPrice);
    const subtotal = Number(body.subtotal ?? totalPrice) || 0;
    const deliveryFee = Number(body.delivery_fee ?? body.delivery_charge ?? 0) || 0;

    const recordFields = {
      name: String(body.name || '').trim(),
      phone: canonicalPhone,
      address: String(body.address || '').trim(),
      package_id: body.package_id ? String(body.package_id) : null,
      product_name: String(body.product_name || body.package_name || '').trim(),
      package_name: String(body.package_name || body.product_name || '').trim(),
      quantity: qty,
      unit: String(body.unit || 'প্যাকেজ'),
      unit_price: unitPrice,
      subtotal,
      delivery_charge: deliveryFee,
      delivery_fee: deliveryFee,
      total_price: totalPrice,
      items: Array.isArray(body.items) ? body.items : [],
      ip_address: clientIp,
      updated_at: new Date().toISOString()
    };

    // 4. DEDUPLICATED UPSERT: Match existing draft by draft_key OR recent same phone (6 hours)
    let existingRow = null;

    if (cleanDraftKey) {
      const { data } = await supabaseAdmin
        .from('incomplete_orders')
        .select('id, order_id, status')
        .eq('draft_key', cleanDraftKey)
        .maybeSingle();
      if (data) existingRow = data;
    }

    if (!existingRow) {
      const sixHoursAgoIso = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
      const { data } = await supabaseAdmin
        .from('incomplete_orders')
        .select('id, order_id, status')
        .eq('phone', canonicalPhone)
        .gte('updated_at', sixHoursAgoIso)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (data && data.length > 0) {
        existingRow = data[0];
      }
    }

    if (existingRow) {
      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('incomplete_orders')
        .update({
          ...recordFields,
          draft_key: cleanDraftKey
        })
        .eq('id', existingRow.id)
        .select('*')
        .maybeSingle();

      if (updateErr) throw updateErr;
      return res.status(200).json({ success: true, mode: 'updated', order: updated });
    }

    const incOrderId = `INC-${Date.now().toString(36).toUpperCase()}`;
    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('incomplete_orders')
      .insert([
        {
          draft_key: cleanDraftKey,
          order_id: incOrderId,
          status: 'pending',
          ...recordFields
        }
      ])
      .select('*')
      .maybeSingle();

    if (insertErr) throw insertErr;
    return res.status(200).json({ success: true, mode: 'created', order: inserted });
  } catch (err) {
    console.error('[API /api/incomplete-orders error]:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to save incomplete order'
    });
  }
}

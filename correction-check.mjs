// فحص تصحيح Delivered → Shipped (v4.10.0) — node correction-check.mjs
// الـ Worker الفعلي على Shopify/D1 وهميين: الأهلية · تعارض المندوب · ترتيب الأفعال · عقد D1 · fail-closed.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8').replace(/export default \{/, 'const __default = {');
const api = new Function(`${src}\nreturn { __default };`)();
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('❌', m)); };

const ROW = (id, ts, ex) => ({ order_id: id, timestamp: ts, extra: JSON.stringify({ result: 'success', ...ex }) });
function makeWorld({ order = {}, d1 = null, returns = [], failD1 = false } = {}) {
  const w = { calls: [], sets: [], logs: [], order: { s1: 'Delivered', s2: null, courier: 'Ali', cancelled: false, ...order } };
  const rows = d1 || [ROW('1', '2026-11-29T08:00:00Z', { targetLabel: 'Shipped', courier: 'Ali' }),
                       ROW('1', '2026-11-29T12:00:00Z', { targetLabel: 'Delivered', courier: 'Ali' })];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 't' }));
    const { query, variables } = JSON.parse(init.body);
    const op = (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1] || 'anon';
    w.calls.push(op);
    const o = w.order, res = d => new Response(JSON.stringify({ data: d }));
    if (op === 'OrderStates') return res({ nodes: variables.ids.map(id => ({ id, name: '#70001', cancelledAt: o.cancelled ? 'x' : null,
      displayFulfillmentStatus: 'FULFILLED', fulfillments: [], fulfillmentOrders: { nodes: [] },
      s1: { value: o.s1 }, s2: o.s2 ? { value: o.s2 } : null, courier: o.courier ? { value: o.courier } : null,
      zone: { value: 'Cairo+Giza' }, cancelReason: null, returnReason: null })) });
    if (op === 'OpenReturns') return res({ nodes: variables.ids.map(id => ({ id, returns: { nodes: returns } })) });
    if (op === 'MetafieldsSet') { w.sets.push(...variables.metafields); return res({ metafieldsSet: { metafields: variables.metafields.map(m => ({ id: '1', key: m.key, value: m.value })), userErrors: [] } }); }
    if (op === 'TagsAdd' || op === 'TagsRemove') { (w.tags ||= []).push({ op, ...variables }); return res({ [op === 'TagsAdd' ? 'tagsAdd' : 'tagsRemove']: { node: { id: variables.id }, userErrors: [] } }); }
    return res({});
  };
  w.env = { WORKER_SECRET: 's', SHOP_DOMAIN: 'x.myshopify.com', CLIENT_ID: 'a', CLIENT_SECRET: 'b', LOCATION_ID: '1',
    DB: { prepare: sql => ({ bind: (...a) => ({
      run: async () => { w.logs.push({ sql, a }); return {}; },
      first: async () => null,
      all: async () => {
        if (failD1) throw new Error('D1 down');
        if (/tool = 'order_status'/.test(sql) && /SELECT order_id, timestamp, extra/.test(sql)) return { results: [...rows].sort((a, b) => b.timestamp.localeCompare(a.timestamp)) };
        if (/tool = 'cod_payment'/.test(sql)) return { results: d1?.pay || w.pay || [] };
        return { results: [] };
      } }) }) } };
  return w;
}
async function call(w, action, body) {
  const r = await api.__default.fetch(new Request(`https://w/?action=${action}`, { method: 'POST',
    headers: { Authorization: 'Bearer s', Origin: 'https://ecommoda-dev.github.io', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), w.env);
  return { status: r.status, json: await r.json() };
}
const upd = (w, extra = {}) => call(w, 'update_status', { orderIds: ['1'], targetLabel: 'Shipped', employee: 'ahmed', flow: 'correction', ...extra });
const rowExtra = w => { const l = w.logs.find(x => /INSERT INTO logs/.test(x.sql) && x.a[1] === 'order_status'); return l ? JSON.parse(l.a[12]) : null; };

// 1) نجاح عادي — S1=Shipped + whereabouts=Courier، بلا fulfillment ولا pickup_date ولا مندوب
{
  const w = makeWorld(); const { status, json } = await upd(w); const r = json.results?.[0];
  ok(status === 200 && r?.status === 'success', `نجح: ${JSON.stringify(r)}`);
  ok(w.sets.some(m => m.key === 'manual_status' && m.value === 'Shipped'), 'S1=Shipped');
  ok(w.sets.some(m => m.key === 'package_whereabouts_s1' && m.value === 'Courier'), 'whereabouts=Courier');
  ok(!w.sets.some(m => m.key === 'pickup_date' || m.key === 'courier'), 'مفيش pickup_date ولا كتابة مندوب');
  ok(w.tags?.length === 1 && w.tags[0].op === 'TagsRemove' && w.tags[0].tags[0] === 'in_OFFICE_S1', 'v4.11.0: شيل تاج in_OFFICE_S1 (Courier ≠ Office)');
  ok(!w.calls.includes('FulfillmentCreate') && !w.calls.includes('FulfillmentCancel') && !w.calls.includes('OrderCancel'), 'مفيش لمس للـ fulfillment/إلغاء');
  const ex = rowExtra(w);
  ok(ex?.targetLabel === 'Shipped' && ex?.flow === 'correction' && ex?.correctionOf === 'Delivered' && ex?.result === 'success' && ex?.courier === 'Ali', `عقد D1: ${JSON.stringify(ex)}`);
  ok(w.logs.find(x => x.a[1] === 'order_status')?.a[2] === 'update', 'type=update');
}
// 2) رفض بدون أي كتابة
const rejectCase = async (name, opts, re) => {
  const w = makeWorld(opts); const { json } = await upd(w); const r = json.results?.[0];
  ok(r?.status === 'error' && re.test(r.error || ''), `${name}: ${r?.error}`);
  ok(w.sets.length === 0, `${name}: صفر كتابة على شوبيفاي`);
};
await rejectCase('S1 مش Delivered', { order: { s1: 'Shipped' } }, /Delivered بس/);
await rejectCase('S2 موجود', { order: { s2: 'Ready' } }, /S2=/);
await rejectCase('ملغي', { order: { cancelled: true } }, /ملغي/);
await rejectCase('مرتجع مفتوح', { returns: [{ id: 'r', status: 'OPEN' }] }, /مرتجع مفتوح/);
{ const w = makeWorld(); w.pay = [{ order_id: '1', batch: 'abc-123' }];
  const { json } = await upd(w); const r = json.results[0];
  ok(r.status === 'error' && /تحصيل/.test(r.error) && /abc-123/.test(r.error) && w.sets.length === 0, `اتحصّل = رفض تام: ${r.error}`); }
await rejectCase('بوسطة/مش من الأداة', { d1: [] }, /مش مسجّل من الأداة/);
await rejectCase('شو روم', { d1: [ROW('1', '2026-11-29T12:00:00Z', { targetLabel: 'Delivered', courier: 'Showroom', flow: 'showroom' })] }, /شو روم/);
// مرتجع مقفول (CLOSED) مش مانع
{ const w = makeWorld({ returns: [{ id: 'r', status: 'CLOSED' }] }); const { json } = await upd(w); ok(json.results[0].status === 'success', 'مرتجع CLOSED مش مانع'); }
// بدون نافذة زمنية: Delivered عمره سنة
{ const w = makeWorld({ d1: [ROW('1', '2025-01-01T00:00:00Z', { targetLabel: 'Shipped', courier: 'Ali' }), ROW('1', '2025-01-02T00:00:00Z', { targetLabel: 'Delivered', courier: 'Ali' })] });
  const { json } = await upd(w); ok(json.results[0].status === 'success', 'مفيش نافذة زمنية'); }

// 3) تعارض المندوب (شُحن بـ Sobhy واتسلّم بـ Ali)
const conflictD1 = [ROW('1', '2026-11-29T08:00:00Z', { targetLabel: 'Shipped', courier: 'Sobhy' }), ROW('1', '2026-11-29T12:00:00Z', { targetLabel: 'Delivered', courier: 'Ali' })];
{ const w = makeWorld({ d1: conflictD1 }); const { json } = await upd(w); const r = json.results[0];
  ok(r.status === 'error' && /اختار المندوب/.test(r.error) && w.sets.length === 0, `من غير اختيار = رفض بلا كتابة: ${r.error}`); }
{ const w = makeWorld({ d1: conflictD1 }); const { json } = await upd(w, { couriers: { 1: 'Sobhy' } });
  ok(json.results[0].status === 'success' && w.sets.some(m => m.key === 'courier' && m.value === 'Sobhy'), 'اختيار مندوب الشحن بيكتبه');
  const ex = rowExtra(w); ok(ex.courier === 'Sobhy' && ex.courierBefore === 'Ali' && ex.courierChanged === true, `D1 بيسجّل المندوب النهائي: ${JSON.stringify(ex)}`); }
{ const w = makeWorld({ d1: conflictD1 }); const { json } = await upd(w, { couriers: { 1: 'Ali' } });
  ok(json.results[0].status === 'success' && !w.sets.some(m => m.key === 'courier'), 'اختيار المندوب الحالي = مفيش كتابة مندوب'); }
{ const w = makeWorld({ d1: conflictD1 }); const { json } = await upd(w, { couriers: { 1: 'Hacker' } });
  ok(json.results[0].status === 'error' && w.sets.length === 0, 'مندوب بره الاختيارين مرفوض'); }

// 4) idempotency: تاني مرة (الأوردر بقى Shipped) = رفض
{ const w = makeWorld({ order: { s1: 'Shipped' } }); const { json } = await upd(w); ok(json.results[0].status === 'error', 'إعادة المحاولة بعد النجاح مرفوضة'); }
// 5) fail-closed لو D1 وقعت
{ const w = makeWorld({ failD1: true }); const { status, json } = await upd(w);
  ok(status === 500 && /مفيش أي تغيير/.test(json.error || '') && w.sets.length === 0, `D1 واقعة = وقف: ${json.error}`); }
// 6) مسارات تانية
{ const w = makeWorld(); const { status } = await upd(w, { targetLabel: 'Delivered' }); ok(status === 400, 'التصحيح لـ Shipped بس'); }
{ const w = makeWorld({ order: { s1: 'Delivered' } }); const { json } = await call(w, 'update_status', { orderIds: ['1'], targetLabel: 'Shipped', courier: 'Ali', employee: 'a' });
  ok(json.results[0].status === 'error' && /انتقال غير مسموح/.test(json.results[0].error), 'بدون flow الانتقال لسه ممنوع'); }
// 7) correction_check
{ const w = makeWorld({ d1: conflictD1 }); const { json } = await call(w, 'correction_check', { orderIds: ['1'] }); const r = json.results?.['1'];
  ok(json.ok && r.eligible && r.needsChoice && r.options.join() === 'Ali,Sobhy' && w.sets.length === 0, `correction_check: ${JSON.stringify(r)}`); }
{ const w = makeWorld({ order: { s2: 'Ready' } }); const { json } = await call(w, 'correction_check', { orderIds: ['1'] }); const r = json.results['1'];
  ok(!r.eligible && /S2/.test(r.why), `correction_check رفض: ${r.why}`); }
console.log(fail ? `\n❌ ${fail} فشل · ${pass} عدّى` : `✅ ${pass} بند عدّى`);
process.exit(fail ? 1 : 0);

// فحص v4.12.0 — node --no-warnings v412-check.mjs
// الـ Worker الفعلي على Shopify/D1 وهميين: قفل بوسطة (كل المسارات) · شيل التاج مشروط بنجاح whereabouts ·
// صفوف metafields_change · orderType من دفتر agreements · DETAILS_CHUNK=8 · returns المقصوصة = رفض.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8').replace(/export default \{/, 'const __default = {');
const api = new Function(`${src}\nreturn { __default };`)();
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('❌', m)); };

function makeWorld(o0 = {}, opt = {}) {
  const w = { calls: [], sets: [], tags: [], logs: [], detailCalls: 0, failWhere: !!opt.failWhere,
    order: { s1: 'Shipped', s2: null, courier: 'Sobhy', zone: 'Cairo+Giza', returnsTrunc: false, ...o0 }, details: opt.details || {} };
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 't' }));
    const { query, variables } = JSON.parse(init.body);
    const op = (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1] || (query.includes('metafieldDefinitions') ? 'ReasonChoices' : 'anon');
    w.calls.push(op);
    const o = w.order, res = d => new Response(JSON.stringify({ data: d }));
    if (op === 'OrderStates') return res({ nodes: variables.ids.map(id => ({ id, name: '#1', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
      fulfillments: [], fulfillmentOrders: { nodes: [] }, s1: { value: o.s1 }, s2: o.s2 ? { value: o.s2 } : null,
      courier: o.courier ? { value: o.courier } : null, zone: { value: o.zone }, cancelReason: null, returnReason: null,
      returns: { pageInfo: { hasNextPage: o.returnsTrunc }, nodes: [] } })) });
    if (op === 'OpenReturns') return res({ nodes: variables.ids.map(id => ({ id, returns: { pageInfo: { hasNextPage: o.returnsTrunc }, nodes: [] } })) });
    if (op === 'orderDetails' || op === 'OrderDetails') { w.detailCalls++; return res({ nodes: variables.ids.map(id => w.details[id] || { id, name: '#9', returns: { nodes: [] }, agreements: { nodes: [] } }) }); }
    if (op === 'MetafieldsSet') {
      if (w.failWhere && variables.metafields.some(m => m.key.startsWith('package_whereabouts'))) return res({ metafieldsSet: { metafields: [], userErrors: [{ message: 'nope' }] } });
      w.sets.push(...variables.metafields);
      return res({ metafieldsSet: { metafields: variables.metafields.map(m => ({ id: '1', key: m.key, value: m.value })), userErrors: [] } });
    }
    if (op === 'TagsAdd' || op === 'TagsRemove') {
      const k = op === 'TagsAdd' ? 'tagsAdd' : 'tagsRemove';
      w.tags.push({ op, tag: variables.tags[0] }); return res({ [k]: { node: { id: variables.id }, userErrors: [] } });
    }
    if (op === 'FulfillmentCancel') return res({ fulfillmentCancel: { fulfillment: { id: 'f' }, userErrors: [] } });
    if (op === 'ReasonChoices') return res({ metafieldDefinitions: { nodes: [] } });
    return res({});
  };
  w.env = { WORKER_SECRET: 's', SHOP_DOMAIN: 'x.myshopify.com', CLIENT_ID: 'a', CLIENT_SECRET: 'b', LOCATION_ID: '1',
    DB: { prepare: sql => ({ bind: (...a) => ({ run: async () => { w.logs.push({ sql, a }); return {}; }, all: async () => ({ results: [] }), first: async () => null }) }) } };
  return w;
}
const H = { Authorization: 'Bearer s', Origin: 'https://ecommoda-dev.github.io', 'Content-Type': 'application/json' };
const call = async (w, action, body) => (await api.__default.fetch(new Request(`https://w/?action=${action}`, { method: 'POST', headers: H, body: JSON.stringify(body) }), w.env));
const upd = async (w, body) => (await call(w, 'update_status', { orderIds: ['1'], employee: 'a', reasons: { 1: 'x' }, ...body })).json();
const rowsOf = (w, tool) => w.logs.filter(l => /INSERT INTO logs/.test(l.sql) && l.a[1] === tool).map(l => ({ type: l.a[2], before: l.a[9], after: l.a[10], extra: JSON.parse(l.a[12]) }));

// ── ① قفل بوسطة ──
{ const w = makeWorld({ s1: 'Ready', courier: 'Bosta' }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(j.results[0].status === 'error' && /بوسطة/.test(j.results[0].error), 'بوسطة على الأوردر: مرفوض بسبب');
  ok(w.sets.length === 0 && w.tags.length === 0 && !w.calls.some(c => /Fulfillment|OrderCancel|Metafields/.test(c)), 'بوسطة: صفر كتابة (لا ميتافيلد ولا تاج ولا fulfillment)');
  ok(rowsOf(w, 'metafields_change').length === 0, 'بوسطة: مفيش صفوف metafields_change'); }
{ const w = makeWorld({ s1: 'Ready', courier: 'BOSTA ' }); const j = await upd(w, { targetLabel: 'Cancelled' });
  ok(j.results[0].status === 'error' && w.sets.length === 0, 'Bosta بحروف/مسافات مختلفة: مرفوض برضه'); }
{ const w = makeWorld({ s1: 'Ready', courier: 'Sobhy' }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'bosta' });
  ok(j.results[0].status === 'error' && w.sets.length === 0, 'المندوب المختار Bosta على أوردر مندوب عادي: مرفوض'); }
{ const w = makeWorld({ s1: 'Delivered', courier: 'Bosta' }); const j = await upd(w, { flow: 'correction', targetLabel: 'Shipped' });
  ok(j.results[0].status === 'error' && w.sets.length === 0, 'تصحيح على أوردر بوسطة: مرفوض'); }
{ const w = makeWorld({ s1: 'Ready', courier: 'Bosta', zone: 'Show_Room' }); const j = await upd(w, { flow: 'showroom', targetLabel: 'Delivered' });
  ok(j.results[0].status === 'error' && w.sets.length === 0, 'شو روم على courier Bosta: مرفوض'); }
{ const w = makeWorld({ s1: 'Ready', courier: 'Sobhy', zone: 'Other_Regions' }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(j.results[0].status === 'success', 'zone=Other_Regions + مندوب عادي: مش مرفوض (بالمندوب بس)'); }
{ const w = makeWorld({ courier: 'Bosta' }); const r = await (await call(w, 'order_statuses', { orderIds: ['1'] })).json();
  ok(r.statuses['1'].blocked === 'bosta' && r.statuses['1'].blockedWhy, 'order_statuses: blocked=bosta'); 
  const w2 = makeWorld({ courier: 'Sobhy' }); const r2 = await (await call(w2, 'order_statuses', { orderIds: ['1'] })).json();
  ok(r2.statuses['1'].blocked === null, 'order_statuses: مندوب عادي blocked=null'); }
{ const w = makeWorld(); const r = await call(w, 'search_courier_orders', { courier: 'Bosta', targetLabel: 'Shipped' });
  ok(r.status === 400, 'search_courier_orders بمندوب Bosta: 400'); }
{ const w = makeWorld({ s1: 'Delivered', courier: 'Bosta' }); const r = await (await call(w, 'correction_check', { orderIds: ['1'] })).json();
  ok(r.results['1'].eligible === false && /بوسطة/.test(r.results['1'].why), 'correction_check: بوسطة مش مؤهل'); }

// ── ② شيل التاج مشروط بنجاح whereabouts ──
{ const w = makeWorld({ s1: 'Ready', courier: null }, { failWhere: true }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(j.results[0].status === 'warning', 'Shipped + فشل whereabouts: warning');
  ok(!w.tags.some(t => t.op === 'TagsRemove'), 'فشل whereabouts: التاج ما اتشالش (العهدة لسه Office)');
  const x = rowsOf(w, 'order_status')[0].extra; ok(x.tagSkipped === true && x.tagRemoved === false, 'D1: tagSkipped=true'); }
{ const w = makeWorld({ s1: 'Shipped' }, { failWhere: true }); await upd(w, { targetLabel: 'Ready' });
  ok(w.tags.length === 1 && w.tags[0].op === 'TagsAdd', 'Ready + فشل whereabouts: إضافة التاج لسه بتتحاول (اتجاه آمن)'); }
{ const w = makeWorld({ s1: 'Ready', courier: null }); await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(w.tags.length === 1 && w.tags[0].op === 'TagsRemove', 'نجاح whereabouts: الشيل شغّال زي الأول'); }
{ const w = makeWorld({ s1: 'Delivered', courier: 'Sobhy' }, { failWhere: true }); const j = await upd(w, { flow: 'correction', targetLabel: 'Shipped' });
  ok(w.tags.length === 0, 'تصحيح + فشل whereabouts: التاج ما اتشالش'); }

// ── ③ metafields_change ──
{ const w = makeWorld({ s1: 'Ready', courier: null }); await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  const m = rowsOf(w, 'metafields_change');
  ok(m.length >= 2 && m.every(r => r.type === 'update' && r.extra.sourceTool === 'order_status'), 'metafields_change: صفوف بـ sourceTool');
  ok(m.some(r => r.extra.metafieldKey === 'manual_status' && r.extra.newValue === 'Shipped' && r.before === 'Ready'), 'صف الحالة: manual_status Ready→Shipped');
  ok(m.some(r => r.extra.metafieldKey === 'package_whereabouts_s1' && r.extra.newValue === 'Courier'), 'صف whereabouts');
  ok(m.some(r => r.extra.metafieldKey === 'courier' && r.extra.newValue === 'Sobhy'), 'صف المندوب');
  ok(!m.some(r => r.extra._unregistered), 'metafields_change مسجّلة في LOG_REGISTRY (مفيش _unregistered)'); }
{ const w = makeWorld({ s1: 'Ready', courier: 'Bosta' }); await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(rowsOf(w, 'metafields_change').length === 0, 'صف error: مفيش صفوف مشتركة'); }

// ── ④ orderType من دفتر agreements ──
const ag = (id, reason, happenedAt, sales, ret) => ({ id: `gid://shopify/SalesAgreement/${id}`, reason, happenedAt, ...(ret ? { return: { id: ret } } : {}), sales: { nodes: sales } });
const sale = (actionType, quantity, line) => ({ actionType, lineType: 'PRODUCT', quantity, lineItem: { id: line } });
const R = (n, createdAt, extra = {}) => ({ id: `gid://shopify/Return/${n}`, status: 'CLOSED', createdAt, closedAt: null, ...extra });
const ord = (n, returns, agreements, trunc = false) => ({ id: `gid://shopify/Order/${n}`, name: `#${n}`, totalOutstandingSet: { shopMoney: { amount: '0' } },
  shippingAddress: null, returns: { pageInfo: { hasNextPage: false }, nodes: returns }, agreements: { pageInfo: { hasNextPage: trunc }, nodes: agreements } });
const details = {
  'gid://shopify/Order/10': ord(10, [], []),                                                                   // عادي
  'gid://shopify/Order/11': ord(11, [R(1, '2026-01-01T00:00:00Z')], [ag(1, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L1')], 'gid://shopify/Return/1')]),   // استرجاع
  'gid://shopify/Order/12': ord(12, [R(2, '2026-01-01T00:00:00Z')], [ag(2, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L1'), sale('ORDER', 1, 'L2')], 'gid://shopify/Return/2')]),  // استبدال
  // استبدال اتحذف بديله بعد كده ⇒ RETURN + TYPE_CONFLICT
  'gid://shopify/Order/13': ord(13, [R(3, '2026-01-01T00:00:00Z')], [ag(3, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L1'), sale('ORDER', 1, 'L2')], 'gid://shopify/Return/3'),
                                                                        ag(4, 'ORDER_EDIT', '2026-01-02T00:00:00Z', [sale('RETURN', -1, 'L2')])]),
  // مرتجع + قطعة اتضافت بعده (exchangeLineItems كانت فاضية) ⇒ EXCHANGE + TYPE_CONFLICT
  'gid://shopify/Order/14': ord(14, [R(4, '2026-01-01T00:00:00Z')], [ag(5, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L1')], 'gid://shopify/Return/4'),
                                                                        ag(6, 'ORDER_EDIT', '2026-01-02T00:00:00Z', [sale('ORDER', 1, 'L9')])]),
  'gid://shopify/Order/15': ord(15, [R(5, '2026-01-01T00:00:00Z', { status: 'REQUESTED' })], []),            // لسه ما اتعالجش ⇒ unknown
  'gid://shopify/Order/16': ord(16, [R(6, '2026-01-01T00:00:00Z')], [], true),                               // الدفتر مقصوص ⇒ unknown
  // دورتين في نفس الثانية: الأحدث بالـ id (8) = استبدال، رغم إنها تيجي الأولى في المصفوفة
  'gid://shopify/Order/17': ord(17, [R(8, '2026-01-01T00:00:00Z'), R(7, '2026-01-01T00:00:00Z')],
    [ag(7, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L1')], 'gid://shopify/Return/7'),
     ag(8, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'L2'), sale('ORDER', 1, 'L3')], 'gid://shopify/Return/8')]),
  // سطر أصلي اتحذف بعد استبدال على سطر تاني ⇒ لسه EXCHANGE (#66895) بلا TYPE_CONFLICT
  'gid://shopify/Order/18': ord(18, [R(9, '2026-01-01T00:00:00Z')], [ag(9, 'ORDER', '2025-12-01T00:00:00Z', [sale('ORDER', 1, 'LA'), sale('ORDER', 1, 'LB')]),
    ag(10, 'RETURN', '2026-01-01T00:00:01Z', [sale('RETURN', -1, 'LA'), sale('ORDER', 1, 'LC')], 'gid://shopify/Return/9'),
    ag(11, 'ORDER_EDIT', '2026-01-02T00:00:00Z', [sale('RETURN', -1, 'LB')])]),
};
{ const w = makeWorld({}, { details }); const ids = [10, 11, 12, 13, 14, 15, 16, 17, 18];
  const r = await (await call(w, 'order_details', { orderIds: ids.map(String) })).json();
  const d = id => r.details[String(id)];
  ok(r.ok && w.detailCalls === 2, `DETAILS_CHUNK=8: 9 أوردرات = نداءين (طلع ${w.detailCalls})`);
  ok(d(10).orderType === 'normal', 'normal'); ok(d(11).orderType === 'return', 'return من الدفتر');
  ok(d(12).orderType === 'exchange', 'exchange من الدفتر');
  ok(d(13).orderType === 'return' && d(13).orderTypeFlags.includes('TYPE_CONFLICT'), 'بديل اتحذف ⇒ return + TYPE_CONFLICT');
  ok(d(14).orderType === 'exchange' && d(14).orderTypeFlags.includes('TYPE_CONFLICT'), 'مرتجع + قطعة اتضافت ⇒ exchange + TYPE_CONFLICT');
  ok(d(15).orderType === 'unknown' && d(15).orderTypeFlags.includes('NO_AGREEMENT'), 'بلا سجل في الدفتر ⇒ unknown + NO_AGREEMENT');
  ok(d(16).orderType === 'unknown' && d(16).orderTypeFlags.includes('AGREEMENTS_TRUNCATED'), 'دفتر مقصوص ⇒ unknown');
  ok(d(17).orderType === 'exchange' && d(17).cycleCount === 2, 'نفس الثانية: الأحدث بالـ id');
  ok(d(18).orderType === 'exchange' && !d(18).orderTypeFlags.includes('TYPE_CONFLICT'), '#66895: حذف سطر أصلي مايقلبش النوع');
  ok(!JSON.stringify(r).includes('exchangeLineItems'), 'مفيش اعتماد على exchangeLineItems'); }
{ const w = makeWorld({}, {}); let q = ''; const f = globalThis.fetch; globalThis.fetch = async (u, i) => { if (!String(u).includes('oauth')) q = JSON.parse(i.body).query; return f(u, i); };
  await call(w, 'order_details', { orderIds: ['1'] });
  ok(/agreements\(first: 50\)/.test(q) && /pageInfo \{ hasNextPage \}/.test(q) && /ProductSale \{ lineItem \{ id \} \}/.test(q) && !/exchangeLineItems/.test(q), 'الاستعلام: agreements(first:50) + hasNextPage + lineItem{id}'); }

// ── ⑤ returns المقصوصة = رفض ──
{ const w = makeWorld({ s1: 'Delivered', s2: 'Shipped', returnsTrunc: true }); const j = await upd(w, { targetLabel: 'Returned', courier: 'Sobhy' });
  ok(j.results[0].status === 'error' && /10 دورات/.test(j.results[0].error) && w.sets.length === 0, 'Returned_S2 + أكتر من 10 دورات: رفض بلا كتابة'); }
{ const w = makeWorld({ s1: 'Delivered', courier: 'Sobhy', returnsTrunc: true }); const r = await (await call(w, 'correction_check', { orderIds: ['1'] })).json();
  ok(r.results['1'].eligible === false && /10 دورات/.test(r.results['1'].why), 'correction_check: دورات مقصوصة = مش مؤهل'); }

console.log(fail ? `\n❌ ${fail} فشل · ${pass} عدّى` : `\n✅ ${pass} بند عدّى`);
process.exit(fail ? 1 : 0);

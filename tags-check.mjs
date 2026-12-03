// فحص تاج «في المكتب» (v4.11.0) — node --no-warnings tags-check.mjs
// الـ Worker الفعلي على Shopify/D1 وهميين: ترتيب (whereabouts ثم التاج) · الماكينة الصح · الحذف · إعادة المحاولة ·
// فشل التاج = warning + extra.tagAdded:false · فشل whereabouts = مفيش تاج · Ready مابيمسحش المندوب.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8').replace(/export default \{/, 'const __default = {');
const api = new Function(`${src}\nreturn { __default };`)();
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('❌', m)); };

function makeWorld(o0 = {}, opt = {}) {
  const w = { calls: [], sets: [], tags: [], logs: [], tagFails: opt.tagFails || 0, failWhere: !!opt.failWhere,
    order: { s1: 'Shipped', s2: null, courier: 'Sobhy', zone: 'Cairo+Giza', ...o0 } };
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 't' }));
    const { query, variables } = JSON.parse(init.body);
    const op = (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1] || (query.includes('metafieldDefinitions') ? 'ReasonChoices' : 'anon');
    w.calls.push(op === 'TagsAdd' || op === 'TagsRemove' ? `${op}:${variables.tags[0]}` : op);
    const o = w.order, res = d => new Response(JSON.stringify({ data: d }));
    if (op === 'OrderStates') return res({ nodes: variables.ids.map(id => ({ id, name: '#1', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
      fulfillments: [], fulfillmentOrders: { nodes: [] }, s1: { value: o.s1 }, s2: o.s2 ? { value: o.s2 } : null,
      courier: o.courier ? { value: o.courier } : null, zone: { value: o.zone }, cancelReason: null, returnReason: null, returns: { nodes: [] } })) });
    if (op === 'MetafieldsSet') {
      if (w.failWhere && variables.metafields.some(m => m.key.startsWith('package_whereabouts'))) return res({ metafieldsSet: { metafields: [], userErrors: [{ message: 'nope' }] } });
      w.sets.push(...variables.metafields);
      return res({ metafieldsSet: { metafields: variables.metafields.map(m => ({ id: '1', key: m.key, value: m.value })), userErrors: [] } });
    }
    if (op === 'MetafieldsDelete') return res({ metafieldsDelete: { deletedMetafields: [{}], userErrors: [] } });
    if (op === 'TagsAdd' || op === 'TagsRemove') {
      const k = op === 'TagsAdd' ? 'tagsAdd' : 'tagsRemove';
      if (w.tagFails > 0) { w.tagFails--; return res({ [k]: { node: null, userErrors: [{ message: 'tag boom' }] } }); }
      w.tags.push({ op, tag: variables.tags[0] }); return res({ [k]: { node: { id: variables.id }, userErrors: [] } });
    }
    if (op === 'FulfillmentCancel') return res({ fulfillmentCancel: { fulfillment: { id: 'f' }, userErrors: [] } });
    if (op === 'OrderCancel') return res({ orderCancel: { job: { id: 'gid://shopify/Job/1' }, orderCancelUserErrors: [] } });
    if (op === 'ReasonChoices') return res({ metafieldDefinitions: { nodes: [] } });
    return res({});
  };
  w.env = { WORKER_SECRET: 's', SHOP_DOMAIN: 'x.myshopify.com', CLIENT_ID: 'a', CLIENT_SECRET: 'b', LOCATION_ID: '1',
    DB: { prepare: sql => ({ bind: (...a) => ({ run: async () => { w.logs.push({ sql, a }); return {}; }, all: async () => ({ results: [] }), first: async () => null }) }) } };
  return w;
}
async function upd(w, body) {
  const r = await api.__default.fetch(new Request('https://w/?action=update_status', { method: 'POST',
    headers: { Authorization: 'Bearer s', Origin: 'https://ecommoda-dev.github.io', 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderIds: ['1'], employee: 'a', reasons: { 1: 'x' }, ...body }) }), w.env);
  return r.json();
}
const rowExtra = w => { const l = w.logs.find(x => /INSERT INTO logs/.test(x.sql) && x.a[1] === 'order_status'); return l ? JSON.parse(l.a[12]) : null; };
const whereVal = w => w.sets.find(m => m.key.startsWith('package_whereabouts'))?.value;

// 1) Ready (S1): Office + in_OFFICE_S1 + التاج بعد whereabouts + المندوب ما اتمسحش
{ const w = makeWorld(); const j = await upd(w, { targetLabel: 'Ready' }); const r = j.results[0];
  ok(r.status === 'success', 'Ready: success'); ok(whereVal(w) === 'Office', 'Ready: whereabouts=Office');
  ok(JSON.stringify(w.tags) === JSON.stringify([{ op: 'TagsAdd', tag: 'in_OFFICE_S1' }]), 'Ready: tagsAdd in_OFFICE_S1 بس');
  ok(w.calls.indexOf('TagsAdd:in_OFFICE_S1') > w.calls.lastIndexOf('MetafieldsSet'), 'التاج بعد آخر كتابة ميتافيلد');
  ok(!w.calls.includes('MetafieldsDelete'), 'Ready مابيمسحش custom.courier');
  const x = rowExtra(w); ok(x.tag === 'in_OFFICE_S1' && x.tagAdded === true && !('tagRemoved' in x), 'D1: tagAdded=true'); }

// 2) Ready_S2 → in_OFFICE_S2 (ماكينة S2)
{ const w = makeWorld({ s1: 'Delivered', s2: 'In-Return' }); const j = await upd(w, { targetLabel: 'Ready' });
  ok(j.results[0].status === 'success' && w.sets.some(m => m.key === 'package_whereabouts_s2' && m.value === 'Office'), 'Ready_S2: whereabouts_s2=Office');
  ok(w.tags.length === 1 && w.tags[0].tag === 'in_OFFICE_S2', 'Ready_S2: in_OFFICE_S2 بس'); }

// 3) Shipped → Courier ← شيل in_OFFICE_S1
{ const w = makeWorld({ s1: 'Ready', courier: null }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(j.results[0].status === 'success' && whereVal(w) === 'Courier', 'Shipped: Courier');
  ok(JSON.stringify(w.tags) === JSON.stringify([{ op: 'TagsRemove', tag: 'in_OFFICE_S1' }]), 'Shipped: tagsRemove in_OFFICE_S1');
  const x = rowExtra(w); ok(x.tagRemoved === true && !('tagAdded' in x), 'D1: tagRemoved=true'); }

// 4) Delivered → Client ← شيل التاج
{ const w = makeWorld(); const j = await upd(w, { targetLabel: 'Delivered', courier: 'Sobhy' });
  ok(whereVal(w) === 'Client' && w.tags[0]?.op === 'TagsRemove', 'Delivered: Client + tagsRemove'); }

// 5) Returned (S1) → Office ← تاج S1
{ const w = makeWorld(); const j = await upd(w, { targetLabel: 'Returned', courier: 'Sobhy' });
  ok(whereVal(w) === 'Office' && w.tags[0]?.op === 'TagsAdd' && w.tags[0].tag === 'in_OFFICE_S1', 'Returned: Office + tagsAdd S1'); }

// 6) Cancelled → Office ← تاج
{ const w = makeWorld({ s1: 'Ready' }); await upd(w, { targetLabel: 'Cancelled' });
  ok(whereVal(w) === 'Office' && w.tags[0]?.tag === 'in_OFFICE_S1', 'Cancelled: Office + تاج'); }

// 7) فشل التاج مرة واحدة ← إعادة المحاولة تنجح (success)
{ const w = makeWorld({}, { tagFails: 1 }); const j = await upd(w, { targetLabel: 'Ready' });
  ok(j.results[0].status === 'success' && w.tags.length === 1, 'محاولة تانية نجحت = success');
  ok(w.calls.filter(c => c === 'TagsAdd:in_OFFICE_S1').length === 2, 'اتعملت محاولتين'); }

// 8) فشل التاج في المحاولتين ← warning ظاهر + extra.tagAdded=false
{ const w = makeWorld({}, { tagFails: 5 }); const j = await upd(w, { targetLabel: 'Ready' }); const r = j.results[0];
  ok(r.status === 'warning' && r.warnings.some(m => /in_OFFICE_S1/.test(m)), 'فشل التاج = warning بنص فيه اسم التاج');
  ok(whereVal(w) === 'Office', 'whereabouts فضلت Office');
  const x = rowExtra(w); ok(x.result === 'warning' && x.tagAdded === false && x.tag === 'in_OFFICE_S1' && x.tagAttempts === 2 && /tag boom/.test(x.tagError), 'D1: tagAdded=false + tagError'); }

// 9) فشل شيل التاج ← tagRemoved=false
{ const w = makeWorld({ s1: 'Ready', courier: null }, { tagFails: 5 }); const j = await upd(w, { targetLabel: 'Shipped', courier: 'Sobhy' });
  ok(j.results[0].status === 'warning' && rowExtra(w).tagRemoved === false, 'فشل الشيل = warning + tagRemoved=false'); }

// 10) فشل whereabouts ← التاج لسه بيتحاول (طلب أحمد) والنتيجة warning بتحذير whereabouts
{ const w = makeWorld({}, { failWhere: true }); const j = await upd(w, { targetLabel: 'Ready' }); const r = j.results[0];
  ok(r.status === 'warning' && r.warnings.some(m => /package_whereabouts_s1/.test(m)), 'whereabouts فشل = warning');
  ok(w.tags.length === 1 && w.tags[0].tag === 'in_OFFICE_S1' && rowExtra(w).tagAdded === true, 'التاج اتحاول ونجح رغم فشل whereabouts'); }

// 11) الشو روم: Returned ← إضافة، Delivered ← شيل (S1)
for (const [label, op] of [['Returned', 'TagsAdd'], ['Delivered', 'TagsRemove']]) {
  const w = makeWorld({ s1: 'Ready', zone: 'Show_Room', courier: 'Showroom' });
  const j = await upd(w, { targetLabel: label, flow: 'showroom' });
  ok(j.results[0].status !== 'error' && w.tags[0]?.op === op && w.tags[0].tag === 'in_OFFICE_S1', `الشو روم ${label}: ${op} in_OFFICE_S1 (${j.results[0].error || j.results[0].status})`); }

// (التصحيح — ملف correction-check.mjs)
console.log(pass ? '' : '', `✅ ${pass} بند عدّى${fail ? ` · ❌ ${fail} فشل` : ''}`);
process.exit(fail ? 1 : 0);

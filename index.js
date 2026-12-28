// ═══════════════════════════════════════════════════════════════════════════
// Order Status Updater — Worker  v4.14.0
// skills: worker-builder v4.6.1 · constants v6.5.0 · order-lifecycle v1.14.0 · graphql-helper v3.4.0 — 28-12-2026
// Account : ecommoda-dev   |   D1: ecommoda-dev-logs (binding: DB)
// ---------------------------------------------------------------------------
// 🔗🔗 قارئ خارجي لسجل الأداة دي — اقرا قبل أي تعديل على شكل `extra`
// ---------------------------------------------------------------------------
// من 31-08-2026، **cod-payment-center-worker** (COD Payment Center · أداة
// مالية) بيقرا صفوف الأداة دي من D1 **مباشرة** — مش عبر نداء Worker-to-Worker.
// بيستعلم على: tool='order_status' · type ≠ login/logout · order_id ·
// extra.result ∈ ('success','warning') · extra.courier · extra.targetLabel
// (مع fallback على extra.specifier) · timestamp — عشان يجيب أوردرات المندوب
// اللي اتسجّلت Delivered النهارده ويعرضها لموظف التحصيل.
//
// 🔴 أي تغيير في أسماء أو قيم مفاتيح `extra` دي — أو في قيمة TOOL_NAME —
// **بيكسر أداة التحصيل في صمت تام**: هترجّع ليستة فاضية من غير أي رسالة خطأ،
// والموظف هيشوف "مفيش أوردرات النهاردة" ويقفل من غير ما يحصّل فلوس.
// مفيش أي حماية تلقائية ضد ده — التحذير ده هو الحماية.
//
// ✅ قبل ما تعدّل أي حاجة في بلوك الـ `extra` تحت (دوّر على §CONTRACT::extra)
// أو في TOOL_NAME: افتح §TODAY-IMPORT في cod-payment-center-worker وعدّله
// معاه في نفس التسليم. الأداتين على نفس قاعدة D1 (ecommoda-dev-logs).
// ---------------------------------------------------------------------------
// v4.14.0 — مطابقة worker-builder v4.6.1 (28-12-2026) — §CONTRACT::extra سليم، صفر تغيير في منطق الحالات:
//   • getAccessToken بإعادة محاولة OAUTH_MAX_ATTEMPTS = 3 (backoff على 429/5xx/فشل شبكة — ⑯ ②) بنفس التوقيع ونفس جسم الطلب.
//   • shopifyGQL بتلتقط extensions.cost (throttleStatus + actualQueryCost — ⑮) — باراميتر costLog اختياري سادس.
//   • diag: سطرين `تطبيق شوبيفاي (Custom App)` و`شوبيفاي API version` (المطلوب · الفعلي من هيدر X-Shopify-API-Version)
//     من نفس ثابت API_VERSION + سطري معلومة للرصيد والتكلفة. المفاتيح القديمة في رد diag باقية زي ما هي.
//   • check-log-values.mjs → v3.2 · log-values.json: `update` بقى معلَن تحت order_status و metafields_change (زي LOG_REGISTRY).
// ---------------------------------------------------------------------------
// v4.13.0 — ترقية Shopify Admin API `2026-01` → `2026-10` (27-12-2026) — `API_VERSION` بس، §CONTRACT::extra سليم:
//   • كل وثائق GraphQL (٢١) اتفحصت على 2026-10 (probe) — PASS (orderCancel اتراجع على الـ schema — الـ MCP بيمنع فحصه).
//   • فلاتر البحث (runCourierSearch · runShowroomSearch): المفاتيح ثابتة في الكود (courier · manual_status · status_2_r_e ·
//     zone — الأربعة filterable)، وكل شكل اتجرّب قراءة حية على 2026-10 — منهم `-metafields.custom.courier:*` (النفي بالـ wildcard
//     بيفلتر فعلًا: 7609 بلا مندوب + 18673 بمندوب = 26282 الكل). صفر خطأ.
//   • 🟡 `orderCancel(refund:)` deprecated على 2026-10 (لسه مقبول؛ البديل refundMethod؛ أداة schema بتاعة الـ Shopify MCP
//     بتخفيه) — متساب. fulfillBeforeWrite: أوردر
//     FULFILLMENT_NOT_REQUIRED من غير FO مفتوح بيترمي (fail-closed) زي أي حالة غير FULFILLED — مفيش تغيير.
// ---------------------------------------------------------------------------
// v4.12.0 — مطابقة order-lifecycle v1.14.0 (طلب أحمد 03-12-2026) — مفاتيح `extra` القديمة ما اتغيّرتش (§CONTRACT::extra سليم):
//   • 🔴 قفل بوسطة بالكامل: أي أوردر `custom.courier = Bosta` (أو مندوب مختار Bosta) بيترفض بلا أي كتابة — حالة ولا whereabouts ولا تاج
//     ولا مندوب (كل المسارات: عادي · شو روم · تصحيح). بالمندوب بس — الـ zone مابتتفحصش (قرار أحمد). `order_statuses` بيرجّع `blocked`.
//   • شيل التاج in_OFFICE_* بقى **مشروط بنجاح** كتابة whereabouts (§8.2 في package-whereabouts) — لو فشلت العهدة تفضل Office والتاج يفضل.
//     الإضافة لسه بتتحاول حتى لو whereabouts فشلت (اتجاه آمن). extra.tagSkipped=true لما الشيل اتخطّى.
//   • الأداة بقت بتكتب صفوف السجل المشترك tool='metafields_change' type='update' بنفسها (extra.sourceTool='order_status') —
//     بدل الاعتماد على Shopify Flow وحده (خطوة تأمين إضافية). ⚠️ الـ Flow لسه بيكتب صف تاني لنفس التغيير → أي استعلام مدد لازم
//     يفرّق بـ sourceTool أو يعمل dedupe على (order_id, metafieldKey, newValue, دقيقة).
//   • order_details: `orderType` بقى من دفتر المبيعات order.agreements (Rule 8 · classification-rules §2-D) مش من exchangeLineItems:
//     'normal' | 'exchange' | 'return' | 'unknown' (NO_AGREEMENT أو الدفتر مقصوص) + orderTypeFlags (TYPE_CONFLICT · EDITED_AFTER_RETURN ·
//     EDIT_AFTER_CLOSE · EDIT_BETWEEN_CYCLES · NO_AGREEMENT · AGREEMENTS_TRUNCATED). الدورات بترتيب (createdAt, id). DETAILS_CHUNK=8.
//   • returns(first:10): hasNextPage اتفحص في fetchOrderStates وتصحيح Delivered — الدورات المقصوصة = رفض fail-closed بدل قرار على قايمة ناقصة.
// ---------------------------------------------------------------------------
// v4.11.0 — تاج «في المكتب» + إلغاء مسح المندوب عند Ready (طلب أحمد 03-12-2026) — إضافي، §CONTRACT::extra سليم:
//   • بعد محاولة كتابة package_whereabouts_sN (حتى لو فشلت — التاج ليه محاولته): Office ← tagsAdd `in_OFFICE_S1`/`in_OFFICE_S2` (ماكينة الأوردر بس)،
//     أي قيمة تانية (Courier/Client) ← tagsRemove لتاج نفس الماكينة بس. بيسري على الشو روم (S1) والتصحيح (Courier).
//   • فشل التاج بعد محاولتين = warning للموظف + extra.tagAdded/tagRemoved=false (+ tag · tagError · tagAttempts).
//   • ⛔ Ready/Ready_S2 **مابقاش بيمسح** custom.courier (كان metafieldsDelete من v3.6.0).
// ---------------------------------------------------------------------------
// v4.10.0 — تاب «⚠️ تصحيح» (طلب أحمد 29-11-2026) — إضافي بالكامل:
//   • `update_status` + `flow:'correction'` (Shipped بس): Delivered ← Shipped + package_whereabouts_s1=Courier. الأهلية
//     بيحكم عليها الـ Worker: S1=Delivered · S2 فاضي · مفيش مرتجع مفتوح · مفيش تحصيل في D1 (رفض تام) · آخر تسليم من الأداة
//     نفسها (مش بوسطة) · مش شو روم · مش ملغي. بدون نافذة زمنية. مابيلمسش fulfillment ولا pickup_date.
//   • تعارض المندوب (اتغيّر وقت Delivered عن اللي في صف Shipped): `couriers:{orderId: name}` — الموظف يختار.
//   • `correction_check` (POST) — الأهلية + خيارات المندوب لكل أوردر (قراءة بحتة).
//   • `extra.flow='correction'` · `correctionOf` · `courierBefore` · `courierChanged` (مفاتيح مضافة). 🔴 cod-payment-center
//     v3.29.1 بيقرا `flow='correction'` (§TODAY-IMPORT) — **انشره قبل الـ Worker ده**.
// ---------------------------------------------------------------------------
// v4.9.1 — Delivered بيكتب package_whereabouts_s1 = Client (طلب أحمد 29-11-2026) بدل مسح القيمة.
//   • WHEREABOUTS_BY_LABEL.Delivered: null ← 'Client' (نفس قيمة Bosta-Webhook-Status-Receiver عند 45).
//   • ✅ مفيش تغيير في §CONTRACT::extra أو TOOL_NAME. بيسري على مسار الشو روم كمان.
// ---------------------------------------------------------------------------
// v4.9.0 — مسار الشو روم (طلب أحمد 25-11-2026) — إضافي بالكامل، مفيش اسم قديم اتغيّر:
//   • أوردر Ready (S1 فقط) بـ custom.zone = Show_Room و custom.courier = Showroom بيتحدّث
//     مباشرة لـ Delivered أو Returned **بعد Fulfillment** — من غير ما يعدّي على Shipped.
//     (الشو روم مفيهوش شحن فعلي: العميل بيعاين وبعدين بيستلم أو بيرفض.)
//   • `update_status` بيقبل `flow:'showroom'` — الـ Worker هو اللي بيحكم على الأهلية من قراءة
//     جديدة (Ready + S2 فاضي + zone/courier شو روم + مش ملغي)؛ الواجهة مابتحكمش.
//   • 🔴 الـ Fulfillment **قبل أي كتابة** وفشله **بيوقف الأوردر** (error بلا أي تغيير) — عكس
//     Shipped العادي (warning بعد الكتابة). ليه: الأوردر لسه Ready فإعادة المحاولة آمنة وبتتخطى
//     الـ fulfillment لو اتعمل. Returned: fulfillment ← orderCancel(restock) ← الحالة، عشان
//     event الـ Fulfillment يظهر على الأوردر (طلب أحمد).
//   • `search_showroom_orders` (POST) — قايمة أوردرات الشو روم المؤهلة (للتاب الجديد).
//   • `zone` اتضاف لرد `order_statuses` (حقل جديد مضاف).
//   • `extra.flow = 'showroom'` على صفوف D1 — مفتاح **مضاف**. `targetLabel` و`courier` زي ما هم
//     بالحرف (§TODAY-IMPORT في cod-payment-center-worker بيقراهم؛ الصف بيظهر في تسليمات
//     Showroom النهارده). `extra.courier` = قيمة custom.courier الفعلية على الأوردر.
// v4.8.0 — فلاتر السجل بقت على معيار الجداول v8.6.0 (طلب أحمد 18-11-2026):
//   • orders=a,b  توكنز رقم الأوردر (OR، تطابق جزئي) — جنب `search` القديم.
//   • timeFrom/timeTo (HH:MM بتوقيت القاهرة) — وقت اليوم محسوب في SQL بإزاحة كل صف
//     (صيفي/شتوي من Intl) مش ثابت.
//   • okIn/okFrom/okTo · warnIn/… · errIn/… — فلاتر عدّادات ✓/⚠/✗ على **الدفعة كلها**
//     (batchId، أو `single-<id>` للصف بلا دفعة) بغض النظر عن باقي الفلاتر.
//   • sortKey جديد: time · ok · warn · err.
//   • get_log_suggest (اقتراحات رقم الأوردر) · get_log_num_values (قيم ✓/⚠/✗).
//   • get_logs بيرجّع batchStats { batchId: {n, ok, warn, err} } للدفعات الظاهرة —
//     عدّادات الدفعة الكاملة حتى لو متقسّمة على صفحتين أو متفلترة بنتيجة.
//
// v4.7.0 — عمود COD في المانفيست كان بيطبع رقم مخترع لأوردرات الاستبدال
//          والاسترجاع + عمود «نوع الأوردر» (16-09-2026، بلاغ أحمد):
//
//   🔴 كاسر (إصلاح فلوس) — `order_details.cod`:
//      الصيغة القديمة `Math.abs(outstanding > 0 ? outstanding : current)`
//      كانت بترجع لـ `currentTotalPriceSet` **بس** لما `outstanding <= 0` —
//      وده بالظبط شرط أوردر الاستبدال/الاسترجاع (مدفوع بالكامل أو عليه
//      استرداد). يعني الـ fallback ماكانش بيغطّي حالة ناقصة، كان **مضمون
//      يشتغل غلط** على كل أوردر R/E. و`Math.abs` كان بيمسح إشارة الاسترداد.
//      القياس الحي (16-09-2026، أربع أوردرات من مانفيست Sobhy):
//        #54869 عادي     out  2675 · cur 2675 → 2675 ✅
//        #53987 استبدال  out     0 · cur 2950 → 2950 ❌  (المندوب بيحصّل من
//                                                        عميل **دافع خلاص**)
//        #54173 استرجاع  out -2125 · cur  150 →  150 ❌  (المفروض يدفع 2125)
//        #53648 استرجاع  out -1750 · cur   75 →   75 ❌  (المفروض يدفع 1750)
//      دلوقتي `cod` = `totalOutstandingSet` **موقّع** وبس — نفس المصدر اللي
//      cod-payment-center-worker بيحصّل بيه (`getOrderOutstanding`) ونفس
//      `totalDue` في فاتورة order-printer-worker. `currentTotalPriceSet`
//      **اتشال من الاستعلام خالص** — مستهلكه الوحيد كان الـ fallback الغلط.
//      🔴 و`null` بقت `null` مش صفر: غياب الرقم ≠ «مفيش تحصيل».
//
//   🆕 `order_details.orderType` — `normal` / `exchange` / `return`.
//      المصدر أحدث دورة إرجاع غير ملغية (فلترة CANCELED/DECLINED + ترتيب
//      بـ createdAt — قاعدة R7 بتاعة order-printer-worker)، والفاصل
//      `exchangeLineItems`. ⛔ مش من `status_2_r_e` — قيمته وقت رحلة المندوب
//      بتبقى Ready/Shipped/Returned فالتفرقة مش موجودة فيه أصلاً.
//
//   🆕 `order_details.missing[]` — الـ IDs اللي شوبيفاي ما رجّعتهاش. من
//      غيرها الواجهة كانت بترسم صف فاضي بـ COD صفر وتضيفه للمجموع في صمت.
//
//   🆕 DETAILS_CHUNK = 10 — بلوك `returns` بيرفع تكلفة النداء، و٥٠ أوردر
//      (سقف MAX_ORDER_IDS) في نداء واحد ممكن يعدّي سقف تكلفة شوبيفاي
//      فترجع الدفعة كلها فاشلة (نفس درس STATES_CHUNK_RETURNS في v4.5.0).
//
//   ✅ صفر تغيير في §CONTRACT::extra أو TOOL_NAME — `order_details` قراءة
//      بحتة ومابيكتبش أي صف D1، والقارئ الخارجي (أداة التحصيل) مالوش أي
//      علاقة بالمسار ده. §TODAY-IMPORT **ما اتلمسش**.
// ---------------------------------------------------------------------------
// v4.7.1 — الطبقة ٥: الحارس الديناميكي لقيم اللوج (24-09-2026،
//          ecommoda-worker-builder Step 7-ج):
//   🆕 check-log-values.mjs اتستبدل بالنسخة المصلَّحة (كانت بتدوّر على
//      `type:` بنقطتين بس، فـ object shorthand كان بيعدّي في صمت).
//   🆕 §LOG-REG فوق writeLog — LOG_REGISTRY مبني من log-values.json
//      (login · logout · update). قيمة (tool,type) غير مسجّلة بتتكتب
//      عادي مع extra._unregistered=true + UPSERT صامت في log_value_alerts
//      بعد الكتابة — مفيش رفض كتابة أبدًا.
//   ✅ مفيش قيم ديناميكية أو shorthand في الملف ده — التلات نداءات
//      (login/logout/update) كلهم type: نص ثابت صريح، فـ dynamicTypes
//      فضلت فاضية.
// v4.6.0 — كتابة custom.package_whereabouts_s1/_s2 (15-09-2026، طلب أحمد):
//   🆕 كل تحديث حالة بيكتب معاه (best-effort، نداء منفصل بعد كتابة الحالة —
//   فشله warning مش error):
//     Ready / Returned / Cancelled → "Office"
//     Shipped                      → "Courier"
//     Delivered                    → مسح القيمة (metafieldsDelete)
//   على S1 أو S2 حسب field الـ specifier المتحلّل (نفس منطق resolveSpecifier).
//   ⚠️ ده **مش** مصدر الحقيقة المعتمد لعقد الحقل ده — ecommoda-order-lifecycle
//   Rule 17 بتحدد ٣ أدوات مخصّصة (تغليف/شحن/نقل مخزن↔مكتب) كمصدر رسمي مبني
//   على حركة فيزيائية فعلية للطرد، وبتحصر النطاق على zone ∈ {Cairo+Giza,
//   Show_Room} فقط. الكتابة هنا **إضافية** جنبهم (قرار أحمد) وعلى **كل**
//   الأوردرات بغض النظر عن zone — فبتتكتب كمان على أوردرات Other_Regions
//   (بوسطة) اللي المهارة بتقول إنها برّه النطاق أصلاً. القيمة هنا تقريب من
//   حالة الأوردر مش قراءة لموقع فعلي، ومفيش فحص zone قبل الكتابة (قرار صريح،
//   مش سهو). ✅ صفر تغيير في §CONTRACT::extra أو TOOL_NAME.
// ---------------------------------------------------------------------------
// v4.5.0 — مراجعة عميقة شاملة (08-09-2026) — راجع order-status-updater-review.md:
//   ٢٢ بند اتقفلوا في تسليم واحد. كل بند 🔴 هنا كان **مثبت بدليل من الإنتاج**
//   (استعلامات D1 على ١٢٬١٤٨ صف + حالة أوردرات حقيقية على شوبيفاي)، مش نظري.
//
//   🔴 كاسر:
//   - In-Return بقت مصدر انتقال شرعي في الماكينتين. كانت ناقصة خالص، فكل أوردر
//     بوسطة بيوصل In-Return كان **مقفول نهائيًا** في الأداة: "انتقال غير مسموح"،
//     و disposeReturns عمره ما بيشتغل، فالمخزون مايرجعش. ٤ أوردرات كانت معلّقة
//     وقت المراجعة (#52457 · #52704 · #53027 · #53517) كلها Other_Regions،
//     أقدمها من ٢٨-٠٨. الانتقالات المضافة (قرار أحمد 08-09-2026):
//       S1: In-Return → Returned          (جدول state-machines §1.4)
//       S2: In-Return → Returned          (جدول state-machines §2.2)
//       S2: In-Return → Ready   🆕 قرار جديد — الأوردر بيرجع للمكتب ويطلع
//           في دورة تسليم جديدة. مش في المهارة لسه، متسجّل في skills-updates.md
//     ⚠️ S1: In-Return → Ready **ما اتضافش** — مش في الجدول المعتمد ولا اتقرر.
//   - السبب بيتفحص ضد قايمة الاختيارات الحية **قبل** أي فعل لا رجعة فيه.
//     #52732 (03-09): orderCancel نجحت، وبعدها metafieldsSet اترفضت لأن السبب
//     المختار ("لا يوجد سبب") كان اتشال من تعريف الميتافيلد — فالأوردر فضل
//     ملغي على شوبيفاي و S1 = "Ready"، واتصلّح **باليد** بعدها بـ٢١ ثانية،
//     والسبب الإلزامي ضاع. دلوقتي الفحص بيرمي قبل cancelOrder فمفيش إلغاء أصلاً.
//   - cancelOrder بقت idempotent: أوردر ملغي على شوبيفاي أصلاً بتتكتب حالته
//     من غير نداء إلغاء تاني (warning). قبل كده إعادة المحاولة كانت **مستحيلة**
//     — cancelOrder بترفض على أوردر ملغي، فالصف يفضل أحمر للأبد.
//   - حارس WORKER_SECRET الغايب: من غيره المقارنة بتبقى مع السلسلة الحرفية
//     "Bearer undefined" — يعني سر ناقص = **الحماية اتشالت** مش "كل حاجة 401".
//
//   🟠 خطر عالي:
//   - فشل أي فعل **بعد** كتابة الحالة بقى warning مش error (Step 5A ④).
//     cancelFulfillments · createFulfillment · disposeReturns كانوا بيرموا،
//     فالصف يتقال عليه "فشل" والحالة متكتبة فعلاً — وإعادة المحاولة بترجع
//     "انتقال غير مسموح" لأن S1/S2 اتحركوا. حصل مرتين على الأقل في السجل
//     (reverseDispose 18-08 · fulfillmentCreate 14-08). deleteMetafields كانت
//     الوحيدة المتعاملة صح — دلوقتي الأربعة بنفس النمط.
//   - سقف صريح على عدد الـ IDs في كل endpoint بياخد orderIds (MAX_ORDER_IDS).
//   - fetchOrderStates بقت مقسّمة: ٥ أوردرات للنداء لما بلوك المرتجعات مطلوب
//     (~١٠٨ نقطة/أوردر → دفعة ٢٠ كانت ≈٢١٦٠ نقطة، فوق سقف الاستعلام الواحد).
//   - ⏰ توقيت القاهرة بقى **محسوب** بـ Intl/Africa/Cairo مش ثابت مكتوب باليد.
//     CAIRO_OFFSET_HOURS اتشال. التوقيت الصيفي بيخلص 29-10-2026 وكان هيبوّظ كل
//     وقت معروض وكل فلتر تاريخ و **يكتب pickup_date غلط** لأي شحنة بين
//     ٢٣:٠٠ و٠٠:٠٠ — من غير ما يتغيّر سطر واحد في الكود.
//
//   🔵 تصليب:
//   - GraphQL variables بدل التضفير النصي في كل استعلام بياخد إدخال من العميل.
//   - LIKE بـ ESCAPE، وحارس NaN على limit/offset، و opName لكل نداء.
//   - createFulfillment بترجّع id الـ fulfillment من الرد مش عدد المدخلات،
//     وبتفحص الـ status كمان.
//   - get_logs بترجّع batchSizes — الواجهة بتكشف بيها الدفعة المقسومة على
//     صفحتين (كانت بتتعرض كمجموعتين بعدادات ناقصة من غير أي إشارة).
//   - search_courier_orders بترجّع cap — الواجهة ماتكتبش "1000" عندها.
//   - diag بقى بيرجّع checks كمصفوفة [{ok,label,detail}] (worker-builder v2.1.0)
//     **مع الإبقاء على المفاتيح القديمة** فترة انتقالية عشان أي واجهة متكاشة
//     ما تكسرش. ده "أول تعديل مقصود" اللي CLAUDE.md كان مستنيه.
//   - ✅ صفر تغيير في §CONTRACT::extra أو TOOL_NAME — العقد مع
//     cod-payment-center-worker سليم بالكامل (result · courier · targetLabel ·
//     specifier زي ما هم بالحرف). §TODAY-IMPORT ما اتلمسش.
//
// v4.4.0 — مطابقة worker-builder v2.1.0 (06-09-2026):
//   البندان الكاسران في worker-builder v2.0.0 كانوا لسه مفتوحين هنا — البصمة
//   كانت v1.1.0، يعني الأداة ما اتراجعتش على المهارة من 30-08.
//   - 🔴 get_logs_export بقى يرجّع { cap, total, truncated } جنب entries،
//     و LOG_EXPORT_MAX بقى ثابت مسمّى بدل رقم 2000 في نص استعلام SQL.
//     السجل فيه ١١٤٥٥+ صف update، فأي تصدير بفلتر واسع كان بيرجّع ٢٠٠٠ صف
//     والواجهة بتقول "تم التصدير ✓" على ملف ناقص من غير أي إشارة.
//   - 🔴 verifyCancels بقت على نمط waitForJobConfirmation: backoff متصاعد
//     [400,700,1100,1600,2200] + سؤال job(id){ done } قبل قراءة الأوردر،
//     وبتوقف على أول تأكيد. cancelOrder بترجّع jobId بدل ما ترميه.
//     الانتظار كان موجود أصلاً من v3.3.0 (فالأداة ما وقعتش في باج Order-Cancel
//     بتاع القراءة الفورية) — الناقص كان **التشخيص**: دلوقتي بيرجع
//     { jobDone, attempts, waitedMs } في التحذير وفي extra.cancelVerify،
//     وفشل استعلام التحقق بيتسجّل بدل ما يتبلع في catch فاضي.
//   - ⚪ تصحيح رقم النسخة: بلوك الرأس كان مكتوب v4.3.1 والثابت VERSION مكتوب
//     4.3.0 (فخ موثّق في CLAUDE.md، كان مؤجَّل لأول تعديل حقيقي — وده هو).
//   - ✅ صفر تغيير في §CONTRACT::extra أو TOOL_NAME. cancelVerify مفتاح
//     **مضاف** على الصفوف الصفرا بس؛ كل المفاتيح اللي
//     cod-payment-center-worker بيقراها (result · courier · targetLabel ·
//     specifier) زي ما هي بالحرف.
//
// v4.3.1 — توثيق العقد العابر للأدوات (31-08-2026):
//   - 🔗 تحذير في الرأس وعند بناء `extra` بإن cod-payment-center-worker بقى
//     بيقرا صفوف الأداة دي من D1 مباشرة (بدل Service Binding اللي اتشال).
//   - ⚪ صفر تغيير في السلوك أو في أي استعلام — تعليقات بس.
//
// v4.3.0 — احترام سبب الإلغاء/الإرجاع المسجّل مسبقًا (24-08-2026):
//   السياق: خدمة العملاء بتكتب custom.cancel_manual_reason /
//   custom.return_manual_reason على الأوردر وقت ما العميل يبلّغ بالسبب — قبل
//   ما الأوردر يوصل لموظف العمليات خالص. لحد v4.2.0 الأداة ماكانتش بتشوف
//   القيمة دي أصلاً، فكانت بتطلب من الموظف يختار سبب لأوردر السبب بتاعه
//   متسجّل قدامه في شوبيفاي — يعني بتجبره يخمّن، وأول خيار في القايمة بيبقى
//   أسهل حاجة يضغطها، والنتيجة سبب غلط بيتكتب فوق سبب صح.
//
//   - 🆕 fetchOrderStates بقت تجيب الميتافيلدين دول (cancelReason/returnReason،
//     مع .trim() — ميتافيلد فيه مسافات بس مايتحسبش سبب موجود).
//   - 🆕 order_statuses بترجّعهم للواجهة (statuses[id].cancelReason/.returnReason)
//     — الواجهة بتعرض السبب مختار سلفًا وبتشيل الإلزام عن الصف.
//   - 🔧 فحص "السبب مطلوب" في update_status: الأوردر بيترفض بس لو مفيش سبب
//     من الواجهة **ولا** على شوبيفاي. قبل كده كان بيبص على reasons{} بس.
//   - 🔧 applyDirect: كتابة الميتافيلد بقت مشروطة بـ reasonIsNew (الموظف اختار
//     قيمة **مختلفة** عن الموجودة) مش بمجرد وجود reason. لو ساب السبب زي ما
//     هو، البند مابيتضافش لـ mfs خالص — قيمة خدمة العملاء بتفضل حرفيًا زي ما
//     هي، والنداء بيفضل أصغر (كل بند زيادة في metafieldsSet = مساحة فشل زيادة
//     ممكن تسقّط النداء كله بما فيه كتابة الحالة نفسها — نفس فئة عطل v3.6.0).
//   - 🆕 extra.reasonSource في D1: 'operator' (الموظف اختاره من الأداة) |
//     'existing' (كان مسجّل على شوبيفاي والأداة ما كتبتش فوقه) | null.
//     extra.reason بقى بيحمل السبب **الفعلي** للأوردر مهما كان مصدره، مش بس
//     اللي موظف العمليات لمسه — ونص السجل بيوسمه بـ "(مسجّل مسبقًا)".
//   - ⚠️ الواجهة v4.3.0 بتعتمد على cancelReason/returnReason في رد
//     order_statuses — لازم الملفين يترفعوا مع بعض. واجهة أقدم مع Worker
//     v4.3.0 هتشتغل بس من غير الميزة (هتفضل تطلب السبب زي v4.2.0)؛ واجهة
//     v4.3.0 مع Worker أقدم هتفضل تطلب السبب برضه (القيم هتيجي undefined)
//     — الاتنين آمنين، بس الميزة مش هتشتغل غير بالملفين مع بعض.
//
// v4.2.0 — مزامنة رقم النسخة بس (23-08-2026):
//   - 🔧 لا يوجد تغيير في منطق الـ Worker. رقم النسخة اتزوّد بس عشان يفضل
//     مطابق لـ TOOL_VERSION في الواجهة — التعديل الفعلي HTML-only: جدول
//     الأوردرات بقى بيتفتح تلقائي لو فيه أوردر ناقصه سبب إلغاء/إرجاع، وزرار
//     "تحديث الكل" بقى بيعرض نافذة تأكيد صريحة بأسماء الأوردرات الناقصة
//     بدل توست بس. راجع HTML v4.2.0 changelog للتفاصيل.
//
// v4.1.0 — سبب الإلغاء/الإرجاع إلزامي بس لـ S1 (23-08-2026):
//   - 🔧 تعديل على v4.0.0: سبب الإلغاء/الإرجاع بقى بيتسجّل وبقى إلزامي **بس**
//     لما التحديث يتحل لـ S1 (specifier === 'Cancelled' أو specifier ===
//     'Returned'). لما "Returned" يتحل لـ S2 (specifier === 'Returned_S2')
//     السبب مش بيتكتب على الأوردر وبقى مش إلزامي خالص — السبب: في حالة S2
//     غالبًا فريق خدمة العملاء يكون سجّل سبب الاسترجاع/الاستبدال وقت إنشاء
//     طلب الاسترجاع، قبل ما نوصل لتحديث الحالة في الأداة دي أصلاً.
//   - 🔧 applyDirect(): شيلنا specifier === 'Returned_S2' من شرط كتابة
//     MF.RETURN_REASON — دلوقتي بس specifier === 'Returned' (S1) بيكتب السبب.
//   - 🔧 update_status: فحص "السبب مطلوب" بقى بعد ما نجيب حالة كل أوردر
//     (fetchOrderStates) ونحل specifier بتاعه (resolveSpecifier) — الفحص
//     بقى لكل أوردر لوحده حسب الـ specifier المتحل له، مش فحص عام على مستوى
//     targetLabel زي ما كان في v4.0.0. لسه فحص دفعي (كل الدفعة بترفض 400 لو
//     أي أوردر من اللي هيتحل لـ S1 جاله من غير سبب) — مجرد أدق في تحديد مين
//     محتاج سبب فعلاً.
//
// v4.0.0 — سبب الإلغاء/الإرجاع إلزامي (23-08-2026):
//   - 🆕 عمود جديد "سبب الإلغاء/الإرجاع" في جدول الأوردرات (الواجهة) — يظهر
//     فقط لما الحالة المستهدفة تكون Cancelled أو Returned. القيم مسحوبة من
//     قوائم الاختيار (choices) في تعريفي الميتافيلد custom.cancel_manual_reason
//     و custom.return_manual_reason عن طريق endpoint جديد: reason_values.
//   - 🆕 السبب إلزامي — الـ Worker بيرفض الدفعة كلها (400) لو أي أوردر من
//     المطلوب تحديثهم بالحالتين دول جاله من غير سبب في reasons{}. الواجهة
//     بتمنع الضغط على "تحديث الكل" أصلاً قبل ما تبعت، فالفحص هنا خط دفاع تاني.
//   - 🆕 MF.CANCEL_REASON / MF.RETURN_REASON — نفس نوع S1/S2 بالظبط
//     (single_line_text_field، Choice list). بيتكتبوا في **نفس** نداء
//     metafieldsSet اللي بيكتب الحالة (applyDirect) — كتابة ذرية واحدة؛ لو
//     شوبيفاي رفضت القيمة (خارج الـ choices المعرّفة) الأوردر كله يترفض
//     بدل ما تتكتب الحالة والسبب ينفصل عنها.
//   - 🆕 Returned بيكتب السبب في الحالتين S1 (Returned) و S2 (Returned_S2) —
//     نفس الحدث الحقيقي (العميل رجّع الأوردر) بغض النظر عن مين المسار اللي
//     resolveSpecifier قرره لكل أوردر.
//   - 🆕 السبب بيتسجّل في D1 كمان (extra.reason) لأي صف تحديث Cancelled/Returned.
//
// v3.7.0 — مواءمة مع ecommoda-worker-builder (Step 5 + Step 5A) (23-08-2026):
//   - 🆕 orderId رقمي جوّه كل response فيه بيانات أوردر (worker-builder Step 5،
//     قاعدة إلزامية مضافة حديثًا) — عشان orderLink() في الواجهة يقدر يبني
//     هايبر لينك لشوبيفاي فعليًا بدل ما يرجع لـ fallback بدون لينك:
//       • order_statuses  → statuses[id].orderId اتضاف (كان الرقم مفتاح الـ dict بس)
//       • order_details   → details[id].orderId اتضاف
//       • search_courier_orders (runCourierSearch) → الحقل كان اسمه `id` غلط،
//         بقى `orderId` — الاسم الموحّد المقروء في كل الأدوات.
//   - 🐛 3 نداءات ميوتيشن كانت بتفوّت الفحص التالت من عقد Step 5A (تأكيد الـ
//     payload من رد شوبيفاي، مش مجرد userErrors فاضية):
//       • cancelOrder — بقت تتحقق إن `job.id` رجع فعلاً قبل ما ترجّع true.
//       • cancelFulfillments — بقت تتحقق إن `fulfillment` مش فاضي لكل نداء،
//         وترجّع عدد مؤكَّد من الرد مش `fulfillments.length` (عدد المدخلات).
//       • createFulfillment — نفس الفحص على `fulfillment`، قبل ما ترجّع العدد.
//     الفشل الصامت المحتمل هنا هو نفس فئة عطل bosta-orders-returned-scanner
//     (userErrors:[] مع payload فاضي بيتحسب نجاح) — ماكانش وقع فعليًا لحد
//     دلوقتي على الحالات دي، بس العقد بيقول "تلات فحوصات دايمًا" من غير استثناء.
//   - 🐛 trailing-slash fix (`.replace(/\/$/,'')`) كان بيتطبق على الـ URL
//     الكامل بعد التجميع (بينتهي بـ `/access_token` أو `/graphql.json` — الشرطة
//     مش هتتلاقي هناك أبدًا، فالفحص كان no-op فعليًا). اتنقل لـ
//     `env.SHOP_DOMAIN.replace(/\/$/,'')` قبل التجميع — نفس مكانه في باقي أدوات الستاك.
//   - 🆕 verify_employee / log_logout: فشل writeLog بقى `logged:false` في الرد
//     بدل ما يسقط على الـ catch العام ويرجّع 500 لدخول/خروج تم فعليًا (الـ PIN
//     كان اتأكد قبل الكتابة). ⚠️ نفس النمط (writeLog من غير try/catch) موجود
//     في auth-endpoints.md نفسه — يستاهل مراجعة على مستوى الستاك، مش بس هنا.
//   - 🆕 get_logs بقت تقبل sortKey/sortDir (timestamp/employee/courier/status،
//     allow-list صريحة — html-builder data-table-standard.md § 8). عمود
//     `result` عمداً مش في القائمة: بيختلف من صف لصف جوه نفس الـ batch، وترتيبه
//     هيكسر تجميع الصفوف بالـ batchId اللي الواجهة مبنية عليه. الترتيب
//     server-side لازم لأن تاب السجل مقسّم صفحات (100/صفحة)، ترتيب client-side
//     كان هيرتّب صفحة واحدة بس. get_logs_count/get_logs_export زي ما هم.
//   - ⚠️ الواجهة v3.7.0 بتستهلك orderId الجديد في جدول تجميع المندوب (Step 3)
//     وبتبعت sortKey/sortDir لتاب السجل — لازم الملفين يترفعوا مع بعض.
//
// v3.6.0 — إصلاح Ready + تضييق قاعدة Cancelled (23-08-2026):
//   - 🐛 عطل Ready (كان بيفشّل كل أوردر عليه مندوب فعلي): applyDirect كانت
//     بتمسح المندوب بكتابة سلسلة فاضية `value: ''` جوه نفس نداء metafieldsSet.
//     شوبيفاي **بترفض** القيمة الفاضية وبترجّع
//     `userErrors: [{ message: "Value can't be blank" }]` — فـ setMetafields
//     بترمي. والأخطر إن metafieldsSet نداء واحد مجمّع، فرفض البند الواحد
//     بيرفض النداء كله: يعني حتى `manual_status = Ready` ما كانش بيتكتب
//     والأوردر بيفضل زي ما هو. لما custom.courier يبقى فاضي أصلاً كان الشرط
//     `&& order.courier` بيمنع إضافة البند فالتحديث بيعدّي عادي — ده بالظبط
//     سبب إن العطل كان بيظهر على الأوردرات اللي عليها مندوب بس.
//     الإصلاح: مسح ميتافيلد بيعدّي على `metafieldsDelete` (نداء منفصل بعد ما
//     setMetafields تنجح) — مش كتابة سلسلة فاضية.
//   - 🆕 المسح ده **مقاوم للفشل الجزئي**: لو الحالة اتكتبت وفشل مسح المندوب،
//     النتيجة بتبقى `warning` (مش `error`) لأن الفعل الأساسي تم فعلاً —
//     والتحذير بيقول بالنص إن المندوب لسه مسجّل على الأوردر.
//   - 🔒 ممنوع الانتقال من S1=Shipped إلى Cancelled. القاعدة دي بترجّع الأداة
//     لجدول الانتقالات المعتمد في ecommoda-order-lifecycle: بعد ما الأوردر
//     يبقى Fulfilled الحالة النهائية الصح هي `Returned` مش `Cancelled`.
//     اتغيّرت في TRANSITION_RULES.Cancelled و TRANSITION_SOURCES['S1:Cancelled'].
//   - ⚠️ الواجهة v3.6.0 بتنسخ نفس القاعدتين — لازم الملفين يترفعوا مع بعض.
//
// v3.3.0 — إصلاحات التدقيق (23-08-2026) — راجع order-status-updater-audit.md:
//   - 🐛 عطل A: disposeReturns كانت بترجّع الكمية الكاملة (totalQuantity) بدل
//     المتبقية وبترمي "Invalid disposition quantity" على أي مرتجع اتسترجع
//     جزء منه قبل كده (الـ RFO بيفضل OPEN حتى بعد الاسترجاع الكامل — الحارس
//     الحقيقي هو الكمية المتبقية مش الـ status، متحقَّق على #50469·#48383·
//     #49231·#48465·#50243). دلوقتي بتحسب rest = total - Σ(dispositions) لكل
//     بند، وتعتبر "مسترجَع بالكامل قبل كده" حالة طبيعية (تحذير مش خطأ).
//     fetchOrderStates بقت تجيب dispositions{id type quantity location{id}}.
//   - 🐛 عطل B (الأخطر): applyDirect كانت بترجّع actions في الآخر — لو رمت
//     استثناء في النص (زي فشل reverseDispose بعد ما orderCancel/setMetafields
//     نجحوا فعلاً — #50243) الإسناد ما بيحصلش والسجل بيقول "actions: []" رغم
//     إن أفعال حقيقية ولا رجعة فيها (إلغاء أوردر) اتنفذت. actions بقت بتتمرر
//     من بره كمصفوفة وبتتملي أول بأول.
//   - 🆕 عطل C: verifyCancels — تحقق مجمّع بعد الدفعة لكل orderCancel (بترجّع
//     job غير متزامن) عن طريق cancelledAt + دليل استرجاع مخزون من
//     refundLineItems. الأوردر اللي ما اتأكدش إلغاؤه بيتحول لحالة "warning".
//   - 🆕 النتيجة بقت 3 حالات مش 2: success | warning | error (extra.result).
//     الكتابة في D1 بقت مرحلة منفصلة بعد معالجة كل أوردرات الدفعة (بعد
//     verifyCancels)، مش جوه نفس لوب المعالجة — عشان النتيجة النهائية تتحسم
//     الأول.
//   - 🐛 عطل E: getAccessToken كانت بترجّع null بصمت، وshopifyGQL ما كانتش
//     بتفحص resp.ok ولا data.errors العليا (نفس عطل النجاح الكاذب اللي كلّف
//     bosta-orders-returned-scanner ٤ أيام). shopifyGQL بقت نسخة العقد
//     الإلزامي (worker-builder Step 5A) — بترمي على فشل شبكة/HTTP status/رد
//     مش JSON/أخطاء GraphQL عليا/data فاضية + إعادة محاولة على THROTTLED.
//   - 🆕 assertEnv + requireLocationId قبل أي كتابة — متغير ناقص بيوقف
//     العملية برسالة باسمه بدل فشل صامت (LOCATION_ID الناقص كان بيتحوّل لـ
//     gid://shopify/Location/undefined).
//   - 🆕 ?action=diag — فحص ذاتي بدون كتابة (متغيرات env بأطوالها، صلاحيات
//     تطبيق Logistics-App، هل LOCATION_ID بيتحل لموقع حقيقي، D1، Origin).
//   - 🐛 writeLog على مستوى الأوردر بقى بيرجّع logged:false بدل
//     .catch(()=>{}) الصامت.
//   - 🧹 ALLOWED_ORIGINS: شيل الدومين المهجور ecommoda24.github.io.
//   - 🆕 get_logs / get_logs_count / get_logs_export بقوا يقبلوا فلتر
//     `result` (success/warning/error، comma-separated) — عمود "النتيجة"
//     الجديد في فلاتر تاب السجل بالواجهة.
//   - ⚠️ متلمسش: resolveSpecifier · TRANSITION_RULES · isTransitionValid ·
//     شكل buildLogFilterSQL الحالي (غير إضافة فلتر result) — زي ما نص عليه
//     التقرير بالظبط.
//
// v3.2.0 — إصلاحات وتحسينات (16-08-2026):
//   - 🐛 إصلاح: فلتر "الحالة" في get_logs/get_logs_count/get_logs_export كان
//     بيقارن على extra.targetLabel بس — أي صف قديم مسجَّل بـ extra.specifier
//     فقط (من غير targetLabel) كان بيختفي من نتائج الفلتر لأي حالة غير اللي
//     اتسجّلت logs جديدة ليها بعد v3.1.0. دلوقتي buildLogFilterSQL() بيقارن
//     على targetLabel أو specifier (بعد شيل لاحقة _S2) مع بعض.
//   - 🆕 search_courier_orders بقت تدعم noCourier:true — بحث عن الأوردرات
//     اللي مفيش عليها أي مندوب مسجَّل خالص (custom.courier فاضي)، عن طريق
//     صيغة النفي -metafields.custom.courier:* بدل قيمة مندوب محددة.
//
// v3.1.0 — دعم فلاتر تاب السجل الجديدة في الـ HTML (16-08-2026):
//   - get_logs / get_logs_count / get_logs_export بقوا يقبلوا status/courier
//     (اختيار متعدد، comma-separated) + dateFrom/dateTo (تاريخ القاهرة
//     YYYY-MM-DD)، وemployee بقى برضو بيقبل قايمة comma-separated مش قيمة
//     واحدة بس. status/courier بيتفلتروا بـ json_extract على عمود extra
//     (targetLabel/courier) لأنهم مش أعمدة مستقلة في جدول logs.
//   - buildLogFilterSQL() دالة مشتركة جديدة بتبني الـ WHERE clause لتلات
//     الدوال مع بعض (getLogs/getLogsCount/getLogsExport) عشان يفضلوا متطابقين.
//
// v3.0.0 — إعادة تصميم كاملة لدورة التحديث:
//   - اتلغى اختيار S1/S2 اليدوي كخطوة منفصلة. الموظف بيختار "الحالة المستهدفة"
//     فقط (Ready/Shipped/Delivered/Cancelled/Returned) والـ Worker هو اللي بيقرر
//     لكل أوردر لوحده هل ده S1 ولا S2 (resolveSpecifier) اعتماداً على القيمة
//     الحالية لـ S2 — نفس القاعدة اللي كانت مطبّقة يدوياً قبل كده، بس بقت تلقائية
//     وبتتقيّم لكل أوردر على حدة، فممكن يتسكان أوردرات S1 وS2 مع بعض في نفس الدفعة.
//   - search_courier_orders بقت بتبحث في الاتنين (S1 و S2) مع بعض في نفس النداء
//     لما تكون الحالة المستهدفة عندها نظير S2 (Ready/Shipped/Returned)، وتدمج
//     النتائج (مفيش تكرار).
//   - order_statuses بترجّع الآن قيمة custom.courier الحالية لكل أوردر — ده اللي
//     بيسمح للواجهة تكتشف المندوب تلقائياً من الأوردرات المضافة بدل ما يتختار يدوي.
//   - applyDirect: أي انتقال لحالة Ready (S1 أو S2) بيمسح أي مندوب مسجّل مسبقاً على
//     الأوردر (لو موجود) — الأوردر ده هيخرج تاني يوم غالباً مع مندوب مختلف.
//
// Writes metafields directly (Shopify Flow / Flow Companion is no longer used).
//
// SECRETS  (Dashboard → Settings → Variables, encrypted):
//   WORKER_SECRET · CLIENT_ID · CLIENT_SECRET
// PLAIN VARS (must be added MANUALLY in Dashboard — [vars] are ignored on upload):
//   SHOP_DOMAIN = 6c7e1a-53.myshopify.com
//   LOCATION_ID = 98849620290
// ═══════════════════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════════════════════════
// §CONSTANTS
// ══════════════════════════════════════════════════════════════════════════

const TOOL_NAME   = 'order_status';
const API_VERSION = '2026-10';
const VERSION     = '4.14.0';

// §CONSTANTS::logExport — سقف تصدير السجل. اسم مسمّى مش رقم في نص استعلام:
// القيمة دي بترجع للواجهة كـ `cap` عشان الواجهة **ماتكتبهاش عندها** وتتعتّق.
// (worker-builder v2.0.0 🔴 — «تصدير مقصوص من غير إبلاغ = علامة صح خضرا على
// ملف ناقص». السجل هنا فيه ١١٤٥٥+ صف `update`، فالقص وارد جدًا.)
const LOG_EXPORT_MAX = 2000;

// §CONSTANTS::limits — v4.5.0
// سقف صريح على عدد الـ IDs في أي نداء واحد. الواجهة بتقسّم عندها كمان، لكن
// الحارس هنا هو اللي بيمنع نداء `nodes(ids:)` عملاق يفشل ويرجّع الدفعة كلها
// فاضية (سيناريو "تحديد الكل" في بحث المندوب — بيرجّع لحد ٢٠٠٠ أوردر).
const MAX_ORDER_IDS = 50;

// §CONSTANTS::statesChunk — v4.5.0
// بلوك المرتجعات (returns/reverseFulfillmentOrders/dispositions) تكلفته
// ~١٠٨ نقطة للأوردر الواحد. دفعة ٢٠ في نداء واحد ≈ ٢١٦٠ نقطة — فوق سقف تكلفة
// الاستعلام الواحد عند شوبيفاي، فالنداء بيترفض والدفعة كلها بتفشل. التقسيم
// هنا هو الحارس؛ ومن غيره الفشل بيظهر كخطأ GraphQL مبهم على دفعة كاملة.
const STATES_CHUNK          = 50;   // بدون بلوك المرتجعات
const STATES_CHUNK_RETURNS  = 5;    // مع بلوك المرتجعات

// §CONSTANTS::detailsChunk — v4.7.0
// `order_details` بقى بيجيب بلوك `returns` (عشان نوع الأوردر في المانفيست).
// البلوك ده أخف بكتير من بلوك reverseFulfillmentOrders اللي فوق (مفيش
// dispositions ولا RFO — دورات بس + exchangeLineItems(first:1))، بس هو برضه
// connection متداخلة فبيرفع تكلفة النداء الواحد. ٥٠ أوردر (سقف MAX_ORDER_IDS)
// في نداء واحد بيقرّب من سقف تكلفة الاستعلام عند شوبيفاي، وتخطّيه بيرجّع
// **الدفعة كلها** فاشلة — يعني المانفيست مايتطبعش خالص. التقسيم هنا هو الحارس.
const DETAILS_CHUNK         = 8;   // v4.12.0 — 10 مع returns+agreements = 1022 > سقف 1000 (order-lifecycle classification-rules §2-D)

// §CONSTANTS::metafields
const MF = {
  S1:      { namespace: 'custom', key: 'manual_status', type: 'single_line_text_field' },
  S2:      { namespace: 'custom', key: 'status_2_r_e',  type: 'single_line_text_field' },
  COURIER: { namespace: 'custom', key: 'courier',       type: 'single_line_text_field' },
  PICKUP:  { namespace: 'custom', key: 'pickup_date',   type: 'date' },
  // v4.0.0 — سبب الإلغاء/الإرجاع، إلزامي في الواجهة لحالتي Cancelled/Returned فقط
  CANCEL_REASON: { namespace: 'custom', key: 'cancel_manual_reason', type: 'single_line_text_field' },
  RETURN_REASON: { namespace: 'custom', key: 'return_manual_reason', type: 'single_line_text_field' },
};

// §CONSTANTS::status — verbatim strings, casing is load-bearing
const S1_STATUS = {
  NEW_ORDER:      'New Order',
  CONFIRMED:      'Confirmed',
  WA_CONFIRMED:   'WhatsApp-Confirmed',
  WA_CANCELLED:   'WhatsApp-CANCELLED',
  CONFIRMED_EDIT: 'Confirmed + Edit',
  PENDING_EDIT:   'Pending Edit',
  READY:          'Ready',
  SHIPPED:        'Shipped',
  IN_RETURN:      'In-Return',
  DELIVERED:      'Delivered',
  RETURNED:       'Returned',
  CANCELLED:      'Cancelled',
};

const S2_STATUS = {
  CONFIRMED_RETURN:   'Confirmed + RETURN',
  CONFIRMED_EXCHANGE: 'Confirmed + EXCHANGE',
  READY:              'Ready',
  SHIPPED:            'Shipped',
  IN_RETURN:          'In-Return',
  RETURNED:           'Returned',
};

// §CONSTANTS::packageWhereabouts — v4.6.0 🆕
// كتابة إضافية best-effort جنب manual_status/status_2_r_e — مش مصدر الحقيقة
// المعتمد لعقد package_whereabouts (ecommoda-order-lifecycle Rule 17: الـ٣
// أدوات المخصّصة — التغليف · الشحن · نقل مخزن↔مكتب — هي المصدر الرسمي، وده
// بيكتب **بالإضافة** لهم مش بدل منهم). القيمة هنا مُشتقة من الحالة المكتوبة
// فقط، بغض النظر عن custom.zone (قرار أحمد 15-09-2026) — يعني ممكن تتكتب
// حتى على أوردرات Other_Regions (بوسطة) رغم إن المهارة بتقول إن الحقل أصلاً
// برّه نطاقهم؛ اعتبر القيمة هنا **تقريب**، مش دليل عهدة فعلي.
// فشل الكتابة دي بعد ما الحالة الأساسية اتكتبت = warning مش error (Step 5A ⑩②).
const WHEREABOUTS_MF = {
  S1: { namespace: 'custom', key: 'package_whereabouts_s1', type: 'single_line_text_field' },
  S2: { namespace: 'custom', key: 'package_whereabouts_s2', type: 'single_line_text_field' },
};

// null = امسح الميتافيلد (metafieldsDelete) — شوبيفاي بترفض value: '' (نفس
// فخ مسح المندوب في Ready، v3.6.0). ⚠️ مفيش حالة بتستخدم null دلوقتي (Delivered بقت Client
// في v4.9.1) — الفرع لسه موجود للتعميم.
const WHEREABOUTS_BY_LABEL = {
  [S1_STATUS.READY]:     'Office',
  [S1_STATUS.RETURNED]:  'Office',
  [S1_STATUS.CANCELLED]: 'Office',
  [S1_STATUS.SHIPPED]:   'Courier',
  [S1_STATUS.DELIVERED]: 'Client',   // v4.9.1 — كانت null (مسح)
};

// ─── v4.11.0 — تاج «في المكتب» (طلب أحمد 03-12-2026) ───
// مربوط بـ package_whereabouts: لما الحقل يتكتب Office → نضيف تاج الماكينة بتاعته بس،
// ولما يتكتب أي قيمة تانية (Courier / Client) → نشيل تاج الماكينة دي بس.
// الترتيب: whereabouts الأول، وبعدين التاج — والتاج بيتحاول **حتى لو whereabouts فشلت** (طلب أحمد).
// فشل التاج بعد محاولتين = warning ظاهر للموظف + extra.tagAdded/tagRemoved = false في D1.
const OFFICE_TAG = { S1: 'in_OFFICE_S1', S2: 'in_OFFICE_S2' };
const TAG_ATTEMPTS = 2;

// §CONSTANTS::specifiers
// The 8 actual write-paths the tool can perform. `label` is the value stored
// in the metafield — never the raw specifier (Ready_S2 stores "Ready", not
// "Ready_S2"). These are internal — the frontend never sends a specifier
// directly anymore, only a targetLabel (see §CONSTANTS::targetLabels below).
const SPECIFIERS = {
  Ready:       { field: 'S1', label: S1_STATUS.READY,     needsCourier: false },
  Shipped:     { field: 'S1', label: S1_STATUS.SHIPPED,   needsCourier: true  },
  Delivered:   { field: 'S1', label: S1_STATUS.DELIVERED, needsCourier: true  },
  Returned:    { field: 'S1', label: S1_STATUS.RETURNED,  needsCourier: true  },
  Cancelled:   { field: 'S1', label: S1_STATUS.CANCELLED, needsCourier: false },
  Ready_S2:    { field: 'S2', label: S2_STATUS.READY,     needsCourier: false },
  Shipped_S2:  { field: 'S2', label: S2_STATUS.SHIPPED,   needsCourier: true  },
  Returned_S2: { field: 'S2', label: S2_STATUS.RETURNED,  needsCourier: true  },
};

// §CONSTANTS::targetLabels
// The 5 buttons the employee actually sees. `hasS2` marks the 3 labels that
// have an S2 sibling (Ready/Shipped/Returned) — for those, resolveSpecifier()
// decides S1 vs S2 per order automatically. Delivered/Cancelled have no S2
// sibling and always resolve to their S1 specifier.
const TARGET_LABELS = {
  Ready:     { icon: '📦', needsCourier: false, hasS2: true  },
  Shipped:   { icon: '🚚', needsCourier: true,  hasS2: true  },
  Delivered: { icon: '✅', needsCourier: true,  hasS2: false },
  Returned:  { icon: '↩️', needsCourier: true,  hasS2: true  },
  Cancelled: { icon: '❌', needsCourier: false, hasS2: false },
};

// §CONSTANTS::transitions
// Source states an order may currently be in to legally reach each specifier.
// `s2Blank: true` → S2 must be empty. This is the authoritative copy — the
// frontend runs the same rules for instant feedback only.
const TRANSITION_RULES = {
  Ready: {
    s1From: [S1_STATUS.CONFIRMED, S1_STATUS.CONFIRMED_EDIT, S1_STATUS.SHIPPED],
    s2Blank: true,
  },
  Shipped: {
    s1From: [S1_STATUS.READY],
    s2Blank: true,
  },
  Delivered: {
    s1From: [S1_STATUS.SHIPPED],
    s2In: ['', S2_STATUS.CONFIRMED_RETURN, S2_STATUS.CONFIRMED_EXCHANGE, S2_STATUS.READY],
  },
  // v3.6.0 🔒 — Shipped اتشالت من مصادر Cancelled. بعد ما الأوردر يبقى
  // Fulfilled (أي بعد Shipped) الحالة النهائية الصح هي Returned مش Cancelled —
  // نافذتا الإلغاء الوحيدتان هما بعد New Order وبعد Ready قبل الخروج فعلاً
  // (ecommoda-order-lifecycle §1.2). الأداة كانت بتسمح بـ Shipped → Cancelled
  // بالمخالفة لجدول الانتقالات المعتمد.
  Cancelled: {
    s1From: [S1_STATUS.READY],
    s2Blank: true,
  },
  // v4.5.0 🔓 — In-Return اتضافت كمصدر شرعي. كانت ناقصة خالص، فكل أوردر بوسطة
  // بيوصل In-Return كان مقفول نهائيًا في الأداة (٤ أوردرات معلّقة وقت المراجعة).
  // جدول state-machines §1.4 بيقول `In-Return → Returned`، و Rule 12 بتقول
  // In-Return تتعامل زي Shipped في **الماكينتين**.
  // ⚠️ S1: In-Return → Ready **مش** مضافة عمدًا — مش في الجدول المعتمد ولا اتقررت.
  Returned: {
    s1From: [S1_STATUS.SHIPPED, S1_STATUS.IN_RETURN],
    s2Blank: true,
  },
  // v4.5.0 🆕 — S2: In-Return → Ready قرار أحمد (08-09-2026): القطعة بترجع
  // للمكتب وممكن تطلع في دورة تسليم جديدة، أو العميل يلغي أصلاً. القرار ده
  // **لسه مش في المهارة** — متسجّل في skills-updates-2026-09-08.md.
  Ready_S2: {
    s1From: [S1_STATUS.SHIPPED, S1_STATUS.DELIVERED],
    s2In:   [S2_STATUS.CONFIRMED_RETURN, S2_STATUS.CONFIRMED_EXCHANGE, S2_STATUS.SHIPPED, S2_STATUS.IN_RETURN],
  },
  Shipped_S2: {
    s1From: [S1_STATUS.DELIVERED],
    s2In:   [S2_STATUS.READY],
  },
  Returned_S2: {
    s1From: [S1_STATUS.DELIVERED],
    s2In:   [S2_STATUS.SHIPPED, S2_STATUS.IN_RETURN],
  },
};

// §CONSTANTS::searchSources
// Used by search_courier_orders — queries orders by their CURRENT state.
// "blank S2" cannot be queried server-side (Shopify has no blank-metafield
// search); the frontend catches those and flags the row invalid.
const TRANSITION_SOURCES = {
  'S1:Ready':     { s1Sources: [S1_STATUS.CONFIRMED, S1_STATUS.CONFIRMED_EDIT, S1_STATUS.SHIPPED] },
  'S1:Shipped':   { s1Sources: [S1_STATUS.READY] },
  'S1:Delivered': { s1Sources: [S1_STATUS.SHIPPED] },
  'S1:Cancelled': { s1Sources: [S1_STATUS.READY] },   // v3.6.0 🔒 — Shipped اتشالت
  // v4.5.0 — لازم تفضل مطابقة لـ TRANSITION_RULES فوق، وإلا البحث بيرجّع
  // أوردرات الأداة بترفضها (أو بيخفي أوردرات مسموح بيها) من غير أي رسالة.
  'S1:Returned':  { s1Sources: [S1_STATUS.SHIPPED, S1_STATUS.IN_RETURN] },
  'S2:Ready':     { s1Constraint: [S1_STATUS.SHIPPED, S1_STATUS.DELIVERED],
                    s2Sources: [S2_STATUS.CONFIRMED_RETURN, S2_STATUS.CONFIRMED_EXCHANGE, S2_STATUS.SHIPPED, S2_STATUS.IN_RETURN] },
  'S2:Shipped':   { s1Constraint: [S1_STATUS.DELIVERED], s2Sources: [S2_STATUS.READY] },
  'S2:Returned':  { s1Constraint: [S1_STATUS.DELIVERED], s2Sources: [S2_STATUS.SHIPPED, S2_STATUS.IN_RETURN] },
};

const SEARCH_MAX_PAGES = 10;   // 10 × 100 = 1000 orders ceiling، لكل استعلام فرعي (S1 أو S2)


// ══════════════════════════════════════════════════════════════════════════
// §CORS — Option B (strict allow-list) — أداة كتابة/مالية
// ══════════════════════════════════════════════════════════════════════════

const ALLOWED_ORIGINS = [
  'https://ecommoda-dev.github.io',
];

function getCORS(request) {
  const origin  = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin':  allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}


// ══════════════════════════════════════════════════════════════════════════
// §HELPERS
// ══════════════════════════════════════════════════════════════════════════

function json(data, status = 200, request = null) {
  const headers = { 'Content-Type': 'application/json' };
  Object.assign(headers, request ? getCORS(request) : { 'Access-Control-Allow-Origin': '*' });
  return new Response(JSON.stringify(data), { status, headers });
}

// ─── §HELPERS::assertEnv — v3.3.0 (عطل F) ───
// متغير ناقص لازم يوقف العملية برسالة باسمه. LOCATION_ID الناقص مثلاً كان
// بيتحوّل بصمت لـ "gid://shopify/Location/undefined" ويفشل جوه الميوتيشن.
const ENV_REQUIRED = {
  shopify: ['SHOP_DOMAIN', 'CLIENT_ID', 'CLIENT_SECRET'],
  stock:   ['LOCATION_ID'],
};

function assertEnv(env, ...groups) {
  const missing = [];
  for (const g of groups) {
    for (const key of (ENV_REQUIRED[g] || [])) {
      if (env[key] === undefined || env[key] === null || String(env[key]).trim() === '') missing.push(key);
    }
  }
  if (!env.DB) missing.push('DB (D1 binding)');
  if (missing.length) {
    throw new Error(
      `متغيرات ناقصة في الـ Worker: ${missing.join('، ')} — ضِفها من ` +
      `Dashboard → Settings → Variables ثم Promote النسخة. (شغّل ?action=diag)`
    );
  }
}

// ─── §HELPERS::requireLocationId ───
function requireLocationId(env) {
  if (env.LOCATION_ID === undefined || env.LOCATION_ID === null || String(env.LOCATION_ID).trim() === '') {
    throw new Error('LOCATION_ID ناقص من متغيرات الـ Worker — أضِفه ثم Promote النسخة. (شغّل ?action=diag)');
  }
}

// ─── §HELPERS::cairoTime — v4.5.0 ⏰ ───
// الإزاحة **بتتحسب** من قاعدة بيانات المناطق الزمنية، مش مكتوبة ثابت.
// الثابت القديم (CAIRO_OFFSET_HOURS = 3) كان صح لحد 29-10-2026 وبعدها بيغلط
// بساعة **من غير ما يتغيّر سطر واحد في الكود** — وقتها كان هيبوّظ:
//   • كل وقت معروض في تاب السجل   • حدود فلتر التاريخ (cairoDayBoundsUTC)
//   • و **الأخطر**: cairoDate() بتكتب custom.pickup_date على الأوردر، فأي
//     شحنة بين ٢٣:٠٠ و٠٠:٠٠ بتوقيت القاهرة كانت هتتسجّل بتاريخ اليوم اللي بعده.
// Workers ومتصفحات الموظفين الاتنين بيدعموا Intl بالمناطق الزمنية الكاملة.
const CAIRO_TZ = 'Africa/Cairo';
const _cairoFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

// { year, month, day, hour, minute, second } — كلها سلاسل مبطّنة بأصفار
function cairoParts(d) {
  const o = {};
  for (const p of _cairoFmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = p.value;
  if (o.hour === '24') o.hour = '00';   // حارس: بعض المحركات بترجّع 24 لمنتصف الليل
  return o;
}

// إزاحة القاهرة عن UTC بالدقايق في اللحظة دي (١٨٠ صيفًا · ١٢٠ شتاءً)
function cairoOffsetMinutes(d) {
  const p = cairoParts(d);
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUTC - d.getTime()) / 60000);
}

// §HELPERS::toCairo — display timestamp (DD-MM-YYYY HH:MM بتوقيت القاهرة)
function toCairo(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const p = cairoParts(d);
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

// §HELPERS::cairoDate — YYYY-MM-DD in Cairo, for the pickup_date metafield
function cairoDate() {
  const p = cairoParts(new Date());
  return `${p.year}-${p.month}-${p.day}`;
}

// §HELPERS::intParam — v4.5.0
// parseInt على قيمة مش رقم بيرجّع NaN، و Math.min/Math.max بيمرّروه زي ما هو.
// NaN في LIMIT/OFFSET = خطأ D1 خام بدل قيمة افتراضية.
function intParam(raw, dflt, min, max) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(Math.max(n, min), max);
}

const gid       = id => `gid://shopify/Order/${id}`;
const numericId = g  => String(g || '').replace('gid://shopify/Order/', '');


// ══════════════════════════════════════════════════════════════════════════
// §SHARED — copy verbatim — never modify
// ⚠️ EXCEPTION (16-08-2026): getLogs / getLogsCount / getLogsExport في الأداة
// دي بالذات اتعدّلوا عن قصد لدعم فلاتر الحالة/المندوب/فترة التاريخ في تاب
// السجل (طلب صريح من صاحب الأداة). لو الفلاتر دي هتتعمم على أدوات تانية في
// المستقبل، حدّث الـ shared template المركزي بنفس المنطق بدل ما تتكرر يدوي.
// ══════════════════════════════════════════════════════════════════════════

async function verifyEmployee(db, username, pin) {
  const row = await db.prepare(
    'SELECT display_name, is_active FROM employees WHERE username = ? AND pin = ?'
  ).bind(username, pin).first();

  if (!row) return null;

  if (!row.is_active) {
    throw new Error('الحساب موقوف — تواصل مع المسؤول');
  }

  db.prepare('UPDATE employees SET last_login = ? WHERE username = ?')
    .bind(new Date().toISOString(), username)
    .run()
    .catch(() => {});

  return row.display_name;
}

async function checkEmployee(db, username) {
  const row = await db.prepare(
    'SELECT is_active, pin FROM employees WHERE username = ?'
  ).bind(username).first();

  if (!row) return { exists: false, hasPin: false, isActive: false };
  return {
    exists:   true,
    hasPin:   !!row.pin,
    isActive: !!row.is_active,
  };
}

async function registerPin(db, username, pin) {
  const row = await db.prepare(
    'SELECT pin, is_active FROM employees WHERE username = ?'
  ).bind(username).first();

  if (!row)           throw new Error('اسم المستخدم غير موجود');
  if (!row.is_active) throw new Error('الحساب موقوف — تواصل مع المسؤول');
  if (row.pin)        throw new Error('هذا المستخدم مسجّل بالفعل — تواصل مع المسؤول لإعادة الضبط');

  await db.prepare('UPDATE employees SET pin = ? WHERE username = ?')
    .bind(pin, username)
    .run();

  return true;
}

// ════════════════════════════════════════════════════════════
// §LOG-REG — الحارس الديناميكي لقيم اللوج (الطبقة ٥) — v4.7.1
// ════════════════════════════════════════════════════════════
// قطعة الأداة دي بس من log-values.json اللي جنبها — بتتحدّث معاه في نفس
// الـ commit (ecommoda-worker-builder Step 7-ج). ممنوع شحن سجل الـ٣٢ أداة هنا.
const LOG_REGISTRY = {
  order_status: new Set(['login', 'logout', 'update']),
  // v4.12.0 — السجل المشترك لتغييرات الميتافيلد (ecommoda-constants §7): الأداة بتكتب فيه بنفسها جنب الـ Flow
  metafields_change: new Set(['update']),
};

const isRegisteredLogValue = (tool, type) => !!LOG_REGISTRY[tool]?.has(type);

// UPSERT على (source_tool, tool, type) — صف واحد لكل قيمة، hits بيعدّ.
// الحدث الكامل مش بيضيع: الصف الأصلي موجود في logs وعليه _unregistered،
// والجدول ده فهرس مش سجل تاني — عشان كده dedupe مش صف لكل حدث.
const LOG_ALERT_SQL = `
  INSERT INTO log_value_alerts
    (source_tool, tool, type, first_seen, last_seen, hits,
     worker_version, sample_order_name, sample_employee, sample_notes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(source_tool, tool, type) DO UPDATE SET
    last_seen         = excluded.last_seen,
    hits              = log_value_alerts.hits + excluded.hits,
    worker_version    = excluded.worker_version,
    sample_order_name = excluded.sample_order_name,
    sample_employee   = excluded.sample_employee,
    sample_notes      = excluded.sample_notes,
    status            = CASE WHEN log_value_alerts.status = 'ignored'
                             THEN 'ignored' ELSE 'open' END
`;

// فشل التنبيه ممنوع يأثر على أي حاجة — try/catch صامت. بتجمّع التكرار جوّه
// نفس الدفعة في صف واحد (hits) قبل ما تكتب.
async function noteUnregisteredLogValues(db, entries) {
  const byPair = new Map();
  for (const e of entries) {
    const key = `${e.tool}\u0000${e.type}`;
    const acc = byPair.get(key);
    if (acc) { acc.hits++; continue; }
    byPair.set(key, { entry: e, hits: 1 });
  }
  const now = new Date().toISOString();
  for (const { entry, hits } of byPair.values()) {
    try {
      await db.prepare(LOG_ALERT_SQL).bind(
        TOOL_NAME, entry.tool ?? '(بدون tool)', entry.type ?? '(بدون type)',
        now, now, hits, VERSION,
        entry.orderName ?? null, entry.employee ?? null,
        entry.notes ? String(entry.notes).slice(0, 200) : null,
      ).run();
    } catch (e) { /* متعمّد: التنبيه فهرس، وفشله أهون من تعطيل الأداة */ }
  }
}

// ─── §SHARED-LOG (v4.12.0) — صفوف metafields_change/update (نفس شكل صفوف الـ Flow: metafieldKey + newValue) ───
// extra.sourceTool='order_status' بيفرّق صفوفنا عن صفوف الـ Flow (sourceTool فاضي). بيرجّع عدد الصفوف اللي اتكتبت.
async function writeSharedMetafieldLogs(db, { row, spec, employee, batchId, flow }) {
  const stampNow = new Date().toISOString();
  const items = [];
  const statusKey = spec.field === 'S1' ? MF.S1.key : MF.S2.key;
  items.push({ key: statusKey, before: spec.field === 'S1' ? row.s1Before : row.s2Before, after: spec.label });
  if ((row.mfKeys || []).includes('courier') && row.courier) items.push({ key: MF.COURIER.key, before: row.courierBefore ?? null, after: row.courier });
  if (row.whereInfo?.ok && row.whereInfo.value) items.push({ key: row.whereInfo.key, before: null, after: row.whereInfo.value });
  let n = 0;
  for (const it of items) {
    await writeLog(db, {
      tool: 'metafields_change', type: 'update', employee,
      orderId: row.orderId, orderName: row.orderName,
      valueBefore: it.before ?? null, valueAfter: it.after,
      timestamp: stampNow,
      extra: { sourceTool: TOOL_NAME, metafieldKey: it.key, newValue: it.after, batchId, result: row.status,
               ...(flow ? { flow } : {}), workerTimestamp: stampNow },
    });
    n++;
  }
  return n;
}

async function writeLog(db, entry) {
  const unregistered = !isRegisteredLogValue(entry.tool, entry.type);
  const extra = unregistered
    ? { ...(entry.extra || {}), _unregistered: true }
    : entry.extra;

  await db.prepare(`
    INSERT INTO logs
      (timestamp, tool, type, employee, order_id, order_name,
       sku, product_title, delta, value_before, value_after, notes, extra)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    entry.timestamp    ?? new Date().toISOString(),
    entry.tool,
    entry.type,
    entry.employee     ?? null,
    entry.orderId      ?? null,
    entry.orderName    ?? null,
    entry.sku          ?? null,
    entry.productTitle ?? null,
    entry.delta        ?? null,
    entry.valueBefore  ?? null,
    entry.valueAfter   ?? null,
    entry.notes        ?? null,
    extra ? JSON.stringify(extra) : null
  ).run();

  // بعد الكتابة، مش قبلها — الصف الأصلي بيتكتب دايمًا، مفيش رفض كتابة أبدًا.
  if (unregistered) await noteUnregisteredLogValues(db, [entry]);
}

// ─── §SHARED::logFilters — shared WHERE-clause builder ───
// Powers getLogs / getLogsCount / getLogsExport together so the three stay
// in lock-step. employee/status/courier all accept either a single string or
// an array (comma-separated strings from the HTML are split here) → SQL IN().
// status/courier live inside the `extra` JSON blob (per-order write result),
// not as their own columns, hence json_extract. dateFrom/dateTo are Cairo
// calendar dates (YYYY-MM-DD) — converted to UTC timestamp bounds before
// comparing against the UTC `timestamp` column.
function parseListParam(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean);
  return String(v).split(',').map(s => s.trim()).filter(Boolean);
}

// Cairo calendar day (YYYY-MM-DD) → UTC ISO bounds for that day
// v4.5.0 — الإزاحة بتتقاس عند ظهر اليوم ده بالظبط (مش ثابت). الظهر مقصود:
// أي تحويل توقيت صيفي بيحصل فجرًا، فقياس الإزاحة من الظهر بيدّي إزاحة اليوم
// الصحيحة. يوم التحويل نفسه ممكن يزيد/ينقص ساعة على الحد — فرق مقبول جدًا
// مقارنة بثابت بيغلط **كل يوم** لنص السنة.
function cairoDayBoundsUTC(dateStr) {
  const offMin = cairoOffsetMinutes(new Date(`${dateStr}T12:00:00.000Z`));
  const start  = Date.parse(`${dateStr}T00:00:00.000Z`) - offMin * 60000;
  const end    = Date.parse(`${dateStr}T23:59:59.999Z`) - offMin * 60000;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

// §SHARED::logFilters::status — بند 6 (v3.2.0، 16-08-2026): fallback لسجلات
// قديمة كانت بتخزّن extra.specifier (مثلاً "Ready_S2") من غير extra.targetLabel
// ("Ready"). قبل الإصلاح ده الفلتر كان بيقارن على targetLabel بس، فأي صف قديم
// من غير الحقل ده كان بيختفي من نتائج الفلتر لكل الحالات ما عدا الحالات اللي
// اتسجلت logs جديدة ليها بعد v3.1.0 (زي Shipped وقت الاختبار) — رغم إنه كان
// ظاهر عادي في التاب لأن renderLog() في الـ HTML عندها نفس الـ fallback من
// الأساس للعرض بس، مش للفلترة. دلوقتي الفلتر بيقارن على الاتنين مع بعض.
// §SHARED::logFilters::result — v3.3.0 (طلب صريح: فلتر عمود "النتيجة" في
// تاب السجل). extra.result بيتكتب على كل صف منذ الأساس (success/error، ودلوقتي
// كمان warning) — فلا حاجة لأي fallback زي فلتر الحالة، القيمة موجودة دايمًا.
// ─── §SHARED::logFilters::v4.8.0 — طلب أحمد 18-11-2026 (html-builder v8.6.0) ───
const LOG_FILTER_KEYS = [
  'employee', 'status', 'courier', 'result', 'search', 'orders', 'dateFrom', 'dateTo', 'timeFrom', 'timeTo',
  'okIn', 'okFrom', 'okTo', 'warnIn', 'warnFrom', 'warnTo', 'errIn', 'errFrom', 'errTo',
];
function readLogFilters(url) {
  const f = {};
  for (const k of LOG_FILTER_KEYS) f[k] = url.searchParams.get(k) || null;
  return f;
}

// مفتاح الدفعة — نفس مفتاح تجميع الواجهة بالظبط (`x.batchId || 'single-' + id`)
const jx = path => `(CASE WHEN json_valid(extra) THEN json_extract(extra, '$.${path}') END)`;
const BATCH_KEY_SQL = `COALESCE(${jx('batchId')}, 'single-' || id)`;
// عدّادات الدفعة: err = أي نتيجة مش success/warning (بما فيها الفاضية) — نفس حساب الواجهة (rows − ok − warn)
const BATCH_AGG_SQL = `(SELECT ${BATCH_KEY_SQL} AS bk,
    SUM(CASE WHEN ${jx('result')} = 'success' THEN 1 ELSE 0 END) AS ok,
    SUM(CASE WHEN ${jx('result')} = 'warning' THEN 1 ELSE 0 END) AS warn,
    SUM(CASE WHEN COALESCE(${jx('result')}, '') NOT IN ('success', 'warning') THEN 1 ELSE 0 END) AS err,
    COUNT(*) AS n,
    MAX(timestamp) AS last
  FROM logs WHERE tool = ? AND type NOT IN ('login', 'logout') GROUP BY bk)`;
const NUM_FIELDS = ['ok', 'warn', 'err'];

const digitsOnly = v => String(v == null ? '' : v).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/\D+/g, '');
const numOrNull = v => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const hmToMin = hm => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '')); if (!m) return null; const h = +m[1], mi = +m[2]; return (h > 23 || mi > 59) ? null : h * 60 + mi; };

// تحوّلات إزاحة القاهرة (صيفي/شتوي) بتتحسب من Intl مرة واحدة لكل isolate: [{ at: ISO, off: دقايق }]
let _cairoTransitions = null;
function cairoTransitions() {
  if (_cairoTransitions) return _cairoTransitions;
  const out = [], step = 6 * 3600000;
  let t = Date.UTC(2020, 0, 1);
  const end = Date.UTC(new Date().getUTCFullYear() + 3, 0, 1);
  let prev = cairoOffsetMinutes(new Date(t));
  const base = prev;
  for (t += step; t < end; t += step) {
    const off = cairoOffsetMinutes(new Date(t));
    if (off === prev) continue;
    let lo = t - step, hi = t;                       // أول دقيقة اتغيّرت فيها الإزاحة
    while (hi - lo > 60000) { const mid = Math.floor((lo + hi) / 2); if (cairoOffsetMinutes(new Date(mid)) === prev) lo = mid; else hi = mid; }
    out.push({ at: new Date(hi).toISOString(), off });
    prev = off;
  }
  _cairoTransitions = { base, list: out };
  return _cairoTransitions;
}
// دقيقة اليوم (0–1439) بتوقيت القاهرة لعمود `timestamp` — بإزاحة كل صف مش إزاحة ثابتة
function cairoMinuteOfDaySQL() {
  const { base, list } = cairoTransitions();
  let off = String(base);
  for (const tr of list) off = `CASE WHEN timestamp >= '${tr.at}' THEN ${tr.off} ELSE ${off} END`;
  return `(((CAST(strftime('%s', timestamp) AS INTEGER) + (${off}) * 60) % 86400) / 60)`;
}

function numCondition(f, field) {
  const ins = parseListParam(f[field + 'In']).map(Number).filter(Number.isFinite);
  if (ins.length) return { sql: `${field} IN (${ins.map(() => '?').join(',')})`, binds: ins };
  const from = numOrNull(f[field + 'From']), to = numOrNull(f[field + 'To']);
  const parts = [], binds = [];
  if (from !== null) { parts.push(`${field} >= ?`); binds.push(from); }
  if (to   !== null) { parts.push(`${field} <= ?`); binds.push(to); }
  return parts.length ? { sql: parts.join(' AND '), binds } : null;
}

function buildLogFilterSQL(f = {}) {
  const { tool = null, employee = null, status = null, courier = null, result = null, search = null, dateFrom = null, dateTo = null } = f;
  let sql = "FROM logs WHERE type NOT IN ('login','logout')";
  const b = [];

  if (tool) { sql += ' AND tool = ?'; b.push(tool); }

  const employees = parseListParam(employee);
  if (employees.length) {
    sql += ` AND employee IN (${employees.map(() => '?').join(',')})`;
    b.push(...employees);
  }

  const statuses = parseListParam(status);
  if (statuses.length) {
    const ph = statuses.map(() => '?').join(',');
    sql += ` AND (
      ${jx('targetLabel')} IN (${ph})
      OR REPLACE(${jx('specifier')}, '_S2', '') IN (${ph})
    )`;
    b.push(...statuses, ...statuses);
  }

  const couriers = parseListParam(courier);
  if (couriers.length) {
    sql += ` AND ${jx('courier')} IN (${couriers.map(() => '?').join(',')})`;
    b.push(...couriers);
  }

  const results = parseListParam(result);
  if (results.length) {
    sql += ` AND ${jx('result')} IN (${results.map(() => '?').join(',')})`;
    b.push(...results);
  }

  if (search) {
    // v4.5.0 — `%` و`_` محارف بدل في LIKE. من غير ESCAPE، بحث بـ `_` بيرجّع
    // نتايج عشوائية والموظف مش هيعرف إن بحثه اتفسّر غلط.
    const esc = String(search).replace(/[\\%_]/g, c => '\\' + c);
    sql += " AND (order_name LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\')";
    b.push(`%${esc}%`, `%${esc}%`);
  }

  // v4.8.0 — توكنز أرقام الأوردرات: OR بينهم، تطابق جزئي على order_name (أرقام بس — مفيش LIKE خام)
  const orders = [...new Set(parseListParam(f.orders).map(digitsOnly).filter(Boolean))].slice(0, 50);
  if (orders.length) {
    sql += ` AND (${orders.map(() => "order_name LIKE ? ESCAPE '\\'").join(' OR ')})`;
    b.push(...orders.map(t => `%${t}%`));
  }

  if (dateFrom) {
    const { start } = cairoDayBoundsUTC(dateFrom);
    sql += ' AND timestamp >= ?';
    b.push(start);
  }
  if (dateTo) {
    const { end } = cairoDayBoundsUTC(dateTo);
    sql += ' AND timestamp <= ?';
    b.push(end);
  }

  // v4.8.0 — وقت اليوم بتوقيت القاهرة (مستقل عن التاريخ — AND). "من" بعد "إلى" = لا نتايج (الواجهة بتنبّه).
  const tFrom = hmToMin(f.timeFrom), tTo = hmToMin(f.timeTo);
  if (tFrom !== null || tTo !== null) {
    const mod = cairoMinuteOfDaySQL();
    if (tFrom !== null) { sql += ` AND ${mod} >= ?`; b.push(tFrom); }
    if (tTo   !== null) { sql += ` AND ${mod} <= ?`; b.push(tTo); }
  }

  // v4.8.0 — عدّادات الدفعة (✓/⚠/✗): الفلتر على الدفعة كلها مش على الصفوف الظاهرة
  const conds = NUM_FIELDS.map(k => numCondition(f, k)).filter(Boolean);
  if (conds.length) {
    sql += ` AND ${BATCH_KEY_SQL} IN (SELECT bk FROM ${BATCH_AGG_SQL} WHERE ${conds.map(c => c.sql).join(' AND ')})`;
    b.push(f.tool || TOOL_NAME, ...conds.flatMap(c => c.binds));
  }

  return { sql, binds: b };
}

// ─── §SHARED::logSort — v3.7.0 (data-table-standard.md § 8) ───
// الجدول ده server-paginated (100/صفحة) — الترتيب لازم يكون server-side وإلا
// بيرتّب صفحة واحدة بس والباقي يفضل زي ما هو. allow-list صريحة عشان مفيش
// إدخال خام لاسم عمود جوه ORDER BY (SQL injection surface).
// ⚠️ `result` عمداً مش مضاف هنا: النتيجة (success/warning/error) بتتفرّق
// *جوّه* الدفعة الواحدة (لكل أوردر نتيجته)، فترتيب بيها كان هيفرّق صفوف نفس
// الـ batchId عن بعض ويكسر تجميع renderLog() في الواجهة (اللي بيعتمد على إن
// صفوف نفس batchId متجاورة في النتيجة). timestamp/employee/courier/status
// كلهم ثابتين على مستوى الدفعة كلها — ترتيب بيهم آمن.
const LOG_SORT_COLUMNS = {
  timestamp: 'timestamp',
  employee:  'employee',
  // v4.8.0 — jx() بدل json_extract الخام: صف extra باظ كان بيوقّع الاستعلام كله (malformed JSON)
  courier:   jx('courier'),
  status:    `COALESCE(NULLIF(${jx('targetLabel')}, ''), REPLACE(${jx('specifier')}, '_S2', ''))`,
};
// v4.8.0 — ترتيب بوقت اليوم (عمود «الوقت») وبعدّادات الدفعة (✓/⚠/✗). عدّادات الدفعة
// بتتجمّع من JOIN على BATCH_AGG_SQL، والترتيب الثانوي بآخر طابع للدفعة عشان صفوف
// الدفعة الواحدة تفضل متجاورة (الواجهة بتجمّعهم بالتجاور).
function buildLogSortSQL(sortKey, sortDir) {
  const dir = sortDir === 'asc' ? 'ASC' : 'DESC';
  if (sortKey === 'time')
    return { join: false, order: `ORDER BY ${cairoMinuteOfDaySQL()} ${dir}, timestamp DESC` };
  if (sortKey === 'n' || NUM_FIELDS.includes(sortKey))
    return { join: true, order: `ORDER BY a.${sortKey} ${dir}, a.last DESC, ${BATCH_KEY_SQL}, timestamp DESC` };
  // ترتيب ثانوي بالتاريخ دايمًا — عشان صفوف متساوية القيمة (زي كل النتايج success)
  // يفضل ترتيبها ثابت بدل ما يتلخبط بين الصفحات.
  return {
    join: false,
    order: sortKey && LOG_SORT_COLUMNS[sortKey]
      ? `ORDER BY ${LOG_SORT_COLUMNS[sortKey]} ${dir}, timestamp DESC`
      : 'ORDER BY timestamp DESC',
  };
}

async function getLogs(db, f = {}) {
  const { type = null, sortKey = null, sortDir = null, limit = 100, offset = 0 } = f;
  const { sql: whereSql, binds } = buildLogFilterSQL(f);
  const sort = buildLogSortSQL(sortKey, sortDir);
  const b = [];
  let sql;
  if (sort.join) {
    // `FROM logs WHERE …` → `FROM logs LEFT JOIN (agg) a ON a.bk = <مفتاح الدفعة> WHERE …`
    sql = `SELECT logs.* FROM logs LEFT JOIN ${BATCH_AGG_SQL} a ON a.bk = ${BATCH_KEY_SQL} ${whereSql.slice('FROM logs'.length)}`;
    b.push(f.tool || TOOL_NAME, ...binds);
  } else {
    sql = `SELECT * ${whereSql}`;
    b.push(...binds);
  }
  if (type) { sql += ' AND type = ?'; b.push(type); }
  sql += ` ${sort.order} LIMIT ? OFFSET ?`;
  b.push(Math.min(limit, 100), offset);

  return (await db.prepare(sql).bind(...b).all()).results;
}

// ─── §SHARED::batchSizes — v4.5.0 · batchStats v4.8.0 ───
// الصفحة ١٠٠ صف، والدفعة ممكن توقع على الحد فتتعرض **مجموعتين في صفحتين**
// بعدادات ✓/⚠/✗ مقسومة، وزرار الطباعة يطبع نصها — كله من غير أي إشارة.
// بنرجّع العدد الكامل (n) وعدّادات الدفعة الكاملة (ok/warn/err) لكل batchId ظاهر
// في الصفحة — الواجهة بتعرض العدّادات دي (مش عدّ الصفوف الظاهرة) وبتوسم المقسومة.
// النافذة الزمنية (±ساعة حوالين صفوف الصفحة) بتحدّ الفحص: صفوف الدفعة الواحدة
// بتتكتب في نفس النداء يعني في حدود ثواني، فساعة هامش آمنة جدًا.
async function getBatchStats(db, tool, entries) {
  const ids = [...new Set(entries.map(e => {
    try { return JSON.parse(e.extra || '{}').batchId || null; } catch { return null; }
  }).filter(Boolean))];
  if (!ids.length) return {};

  const stamps = entries.map(e => e.timestamp).filter(Boolean).sort();
  if (!stamps.length) return {};   // مفيش طوابع زمنية → مفيش نافذة نبحث فيها
  const lo = new Date(Date.parse(stamps[0]) - 3600000).toISOString();
  const hi = new Date(Date.parse(stamps[stamps.length - 1]) + 3600000).toISOString();

  const ph = ids.map(() => '?').join(',');
  const rows = await db.prepare(
    `SELECT ${jx('batchId')} AS b, COUNT(*) AS n,
            SUM(CASE WHEN ${jx('result')} = 'success' THEN 1 ELSE 0 END) AS ok,
            SUM(CASE WHEN ${jx('result')} = 'warning' THEN 1 ELSE 0 END) AS warn
       FROM logs
      WHERE tool = ? AND timestamp >= ? AND timestamp <= ?
        AND ${jx('batchId')} IN (${ph}) GROUP BY b`
  ).bind(tool, lo, hi, ...ids).all();

  const out = {};
  for (const r of (rows.results || [])) if (r.b) out[r.b] = { n: r.n, ok: r.ok || 0, warn: r.warn || 0, err: r.n - (r.ok || 0) - (r.warn || 0) };
  return out;
}

async function getLogsCount(db, f = {}) {
  const { sql: whereSql, binds } = buildLogFilterSQL(f);
  const row = await db.prepare(`SELECT COUNT(*) as total ${whereSql}`).bind(...binds).first();
  return row?.total ?? 0;
}

async function getLogsExport(db, f = {}) {
  const { sql: whereSql, binds } = buildLogFilterSQL(f);
  const sql = `SELECT * ${whereSql} ORDER BY timestamp DESC LIMIT ?`;

  return (await db.prepare(sql).bind(...binds, LOG_EXPORT_MAX).all()).results;
}

// ─── §SHARED::logSuggest — v4.8.0: اقتراحات رقم الأوردر (آخر جزء مكتوب) + عدد عملياته ───
async function getLogSuggest(db, tool, q, exclude) {
  const part = digitsOnly(String(q || '').split(/\D+/).filter(Boolean).pop() || '');
  if (!part) return { suggestions: [], total: 0 };
  const ex = parseListParam(exclude).map(digitsOnly).filter(Boolean);
  let where = "tool = ? AND type NOT IN ('login','logout') AND order_name LIKE ? ESCAPE '\\'";
  const b = [tool, `%${part}%`];
  if (ex.length) { where += ` AND REPLACE(order_name, '#', '') NOT IN (${ex.map(() => '?').join(',')})`; b.push(...ex); }
  const rows = (await db.prepare(
    `SELECT order_name AS name, COUNT(*) AS count, MAX(timestamp) AS last FROM logs WHERE ${where}
      GROUP BY order_name ORDER BY last DESC LIMIT 10`).bind(...b).all()).results;
  const tot = await db.prepare(`SELECT COUNT(DISTINCT order_name) AS n FROM logs WHERE ${where}`).bind(...b).first();
  return { suggestions: rows.map(r => ({ name: r.name, count: r.count })), total: tot?.n ?? 0 };
}

// ─── §SHARED::logNumValues — v4.8.0: القيم الموجودة لعدّاد ✓/⚠/✗ + عدد الدفعات لكل قيمة ───
async function getLogNumValues(db, tool, field) {
  if (!NUM_FIELDS.includes(field)) throw new Error('field غير معروف');
  const rows = (await db.prepare(
    `SELECT ${field} AS v, COUNT(*) AS n FROM ${BATCH_AGG_SQL} GROUP BY ${field} ORDER BY ${field}`).bind(tool).all()).results;
  return rows.map(r => ({ v: r.v, n: r.n }));
}

// ══════════════════════════════════════════════════════════════════════════
// END SHARED BLOCK
// ══════════════════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════════════════════════
// §SHOPIFY
// ══════════════════════════════════════════════════════════════════════════

// ─── §SHOPIFY::getAccessToken — v3.3.0 (عطل E) ───
// كانت بترجّع null بصمت لو فشل — أي endpoint مش بيفحص التوكن كان بيكمّل
// بتوكن null → 401 من شوبيفاي → قايمة فاضية من غير أي رسالة خطأ (عطل E).
// دلوقتي بترمي دايمًا بدل ما ترجّع null.
// v4.14.0 — retry + backoff (worker-builder Step 5A ⑯ ②): التوكن مشترك بين كل Workers الستاك
// (نفس الـ Custom App)، فالفشل العابر (429/5xx/شبكة) لازم يتعافى بدل ما يتحوّل لفشل كامل.
// ⚠️ `OAUTH_MAX_ATTEMPTS` اسم مقصود — وصفة الجرد `W-oauth-no-retry` بتدوّر عليه بالاسم.
// نفس التوقيع ونفس جسم الطلب (form-urlencoded) ونفس رسايل الخطأ — ولسه بترمي دايمًا، عمرها ما بترجّع null.
const OAUTH_MAX_ATTEMPTS = 3;

async function getAccessToken(env) {
  let lastErr = null;
  for (let attempt = 1; attempt <= OAUTH_MAX_ATTEMPTS; attempt++) {
    let resp;
    try {
      resp = await fetch(`https://${env.SHOP_DOMAIN.replace(/\/$/, '')}/admin/oauth/access_token`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type:    'client_credentials',
          client_id:     env.CLIENT_ID,
          client_secret: env.CLIENT_SECRET,
        }),
      });
    } catch (e) {
      lastErr = new Error(`OAuth: فشل الاتصال بشوبيفاي — ${e.message}`);
      if (attempt < OAUTH_MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 400 * attempt)); continue; }
      throw lastErr;
    }
    if (!resp.ok) {
      const retriable = resp.status === 429 || resp.status >= 500;
      lastErr = new Error(`OAuth failed: HTTP ${resp.status}`);
      if (retriable && attempt < OAUTH_MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 700 * attempt)); continue; }
      throw lastErr;
    }
    const data = await resp.json().catch(() => null);
    if (!data?.access_token) throw new Error('OAuth: مفيش access_token في الرد — تحقق من CLIENT_ID/CLIENT_SECRET/SHOP_DOMAIN');
    return data.access_token;
  }
  throw lastErr || new Error('OAuth: فشل غير معروف');
}

// ─── §SHOPIFY::shopifyGQL — العقد الإلزامي v3.3.0 (عطل E)، انسخها كما هي ───
// أي فشل بيترمي. مفيش رد بيعدّي وهو فاشل:
//   ① فشل شبكة  ② HTTP status  ③ رد مش JSON  ④ data.errors  ⑤ data فاضية
// ⚠️ ④ هو الخطير: لما ميوتيشن تترفض على مستوى الحقل (صلاحية ناقصة مثلاً)
// شوبيفاي بترد {"errors":[…],"data":null} — والـ userErrors بتبقى [] لأن مفيش
// payload أصلاً. كود بيفحص userErrors بس بيقرا ده **نجاح**. (نفس عطل
// bosta-orders-returned-scanner اللي كلّف ٤ أيام استرجاع مخزون وهمي.)
// v4.14.0 — ⑮: الرصيد المتبقي (throttleStatus) وتكلفة النداء (actualQueryCost) رقمان مختلفان،
// والقرار بيتبني على التاني. للقياس بس — صفر اعتماد من الواجهة. `costLog` اختياري.
let _lastThrottle = null, _lastQueryCost = null;

async function shopifyGQL(env, token, query, variables = {}, opName = 'shopify', costLog = null) {
  const MAX_ATTEMPTS = 3;
  let lastErr = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let resp, text;
    try {
      resp = await fetch(
        `https://${env.SHOP_DOMAIN.replace(/\/$/, '')}/admin/api/${API_VERSION}/graphql.json`,
        {
          method:  'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
          body:    JSON.stringify(variables ? { query, variables } : { query }),
        }
      );
      text = await resp.text();
    } catch (e) {
      lastErr = new Error(`${opName}: فشل الاتصال بشوبيفاي — ${e.message}`);
      if (attempt < MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 400 * attempt)); continue; }
      throw lastErr;
    }

    if (!resp.ok) {
      const retriable = resp.status === 429 || resp.status >= 500;
      lastErr = new Error(`${opName}: شوبيفاي ردّت HTTP ${resp.status} — ${text.slice(0, 180)}`);
      if (retriable && attempt < MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 700 * attempt)); continue; }
      throw lastErr;
    }

    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error(`${opName}: رد شوبيفاي مش JSON صالح — ${text.slice(0, 180)}`); }

    if (Array.isArray(data.errors) && data.errors.length) {
      const codes = data.errors.map(e => e?.extensions?.code).filter(Boolean);
      lastErr = new Error(
        `${opName}: ${data.errors.map(e => e.message).join(' | ')}` +
        (codes.length ? ` [${codes.join(',')}]` : '')
      );
      if (codes.includes('THROTTLED') && attempt < MAX_ATTEMPTS) {
        await new Promise(r => setTimeout(r, 1200 * attempt)); continue;
      }
      throw lastErr;
    }

    if (!data.data) throw new Error(`${opName}: رد شوبيفاي بدون data — ${text.slice(0, 180)}`);

    if (data.extensions?.cost) {
      const c = data.extensions.cost;
      if (c.throttleStatus) _lastThrottle = c.throttleStatus;
      _lastQueryCost = { op: opName, requested: c.requestedQueryCost ?? null, actual: c.actualQueryCost ?? null };
      if (costLog) costLog.push({ op: opName, requested: c.requestedQueryCost ?? null, actual: c.actualQueryCost ?? null });
    }
    return data;
  }
  throw lastErr || new Error(`${opName}: فشل غير معروف`);
}

// ─── §DIAG::shopifyApp — سطرين إلزاميين في `?action=diag` (worker-builder Step 5A ⑨) ───
// ① أنهي Custom App الـ Worker واخد منه صلاحياته ② الإصدار المطلوب ↔ اللي شوبيفاي نفّذت بيه فعلًا.
// مستقلة بنداءها: مابتحتاجش تعديل في `shopifyGQL`، ومابترميش — الفشل سطر أحمر لوحده.
// منسوخة كما هي من `templates/worker-skeleton.js` — والإصدار من نفس ثابت `SHOPIFY_API_VERSION`.
async function diagShopifyApp(env, token, apiVersion) {
  const A = 'تطبيق شوبيفاي (Custom App)', V = 'شوبيفاي API version';
  try {
    const resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query: '{ currentAppInstallation { app { title apiKey } } }' }),
    });
    const served = resp.headers.get('X-Shopify-API-Version');
    const version = {
      ok: served === apiVersion, label: V,
      detail: served
        ? `المطلوب ${apiVersion} · الفعلي ${served}` + (served === apiVersion ? '' : ' — الأداة شغّالة على إصدار غير المكتوب في الكود')
        : `المطلوب ${apiVersion} · شوبيفاي ما رجّعتش الهيدر X-Shopify-API-Version`,
    };
    const data = await resp.json().catch(() => null);
    const app = data?.data?.currentAppInstallation?.app;
    const why = data?.errors?.map?.(e => e.message).join(' | ') || `HTTP ${resp.status}`;
    return [
      { ok: !!app?.title, label: A, detail: app?.title ? `${app.title} · Client ID ${app.apiKey}` : `تعذّر — ${why}` },
      version,
    ];
  } catch (e) {
    return [{ ok: false, label: A, detail: e.message }, { ok: false, label: V, detail: `المطلوب ${apiVersion} · ${e.message}` }];
  }
}

// ─── §SHOPIFY::resolveOrderNames ───
async function resolveOrderNames(env, token, orderIds) {
  // v4.5.0 — GraphQL variables بدل تضفير الـ IDs في نص الاستعلام
  const data = await shopifyGQL(env, token, `
    query OrderNames($ids: [ID!]!) { nodes(ids: $ids) { ... on Order { id name } } }
  `, { ids: orderIds.map(gid) }, 'resolveOrderNames');
  const map = {};
  for (const n of (data?.data?.nodes || [])) {
    if (n?.id && n?.name) map[numericId(n.id)] = n.name;
  }
  return map;
}

// ─── §SHOPIFY::resolveOrderByName ───
async function resolveOrderByName(env, token, orderName) {
  const normalized = orderName.startsWith('#') ? orderName : `#${orderName}`;
  // v4.5.0 — اسم الأوردر جاي من العميل. تضفيره في نص الاستعلام كان بيكسر
  // المستند على أي `"` أو `\` ويرجّع خطأ GraphQL مبهم بدل "غير موجود".
  const data = await shopifyGQL(env, token, `
    query FindOrder($q: String!) { orders(first: 1, query: $q) { edges { node { id name } } } }
  `, { q: `name:${normalized}` }, 'resolveOrderByName');
  const node = data?.data?.orders?.edges?.[0]?.node;
  if (!node) return null;
  return { orderId: numericId(node.id), orderName: node.name };
}

// ─── §SHOPIFY::fetchOrderStates ───
// One bulk call. `withReturns` adds the reverse-fulfillment block (expensive,
// ~108 request points/order) — requested whenever the batch's targetLabel is
// "Returned" (we don't yet know per-order whether it'll resolve to S1 or S2,
// so the block is fetched defensively for the whole batch; harmless if unused).
// v4.5.0 — التقسيم إلزامي: بلوك المرتجعات ~١٠٨ نقطة/أوردر، ودفعة ٢٠ في نداء
// واحد بتعدّي سقف تكلفة الاستعلام الواحد فترجّع الدفعة كلها فاشلة.
async function fetchOrderStates(env, token, orderIds, withReturns = false) {
  const size = withReturns ? STATES_CHUNK_RETURNS : STATES_CHUNK;
  const out = {};
  for (let i = 0; i < orderIds.length; i += size) {
    Object.assign(out, await fetchOrderStatesChunk(env, token, orderIds.slice(i, i + size), withReturns));
  }
  return out;
}

async function fetchOrderStatesChunk(env, token, orderIds, withReturns = false) {
  // dispositions{quantity} أُضيفت v3.3.0 (عطل A) — لازمة عشان disposeReturns
  // تحسب الكمية المتبقية الفعلية بدل ما تفترض إن totalQuantity كله لسه محتاج
  // استرجاع (الـ RFO بيفضل OPEN حتى بعد الاسترجاع الكامل).
  const returnsBlock = withReturns ? `
      returns(first: 10) {
        pageInfo { hasNextPage }
        nodes {
          id
          status
          reverseFulfillmentOrders(first: 10) {
            nodes {
              id
              status
              lineItems(first: 50) {
                nodes {
                  id
                  totalQuantity
                  dispositions { id type quantity location { id } }
                }
              }
            }
          }
        }
      }` : '';

  const data = await shopifyGQL(env, token, `
    query OrderStates($ids: [ID!]!) { nodes(ids: $ids) {
        ... on Order {
          id
          name
          cancelledAt
          displayFulfillmentStatus
          fulfillments(first: 20) { id status }
          fulfillmentOrders(first: 20) { nodes { id status } }
          s1:      metafield(namespace: "custom", key: "manual_status") { value }
          s2:      metafield(namespace: "custom", key: "status_2_r_e")  { value }
          courier: metafield(namespace: "custom", key: "courier")       { value }
          zone:    metafield(namespace: "custom", key: "zone")          { value }
          cancelReason: metafield(namespace: "custom", key: "cancel_manual_reason") { value }
          returnReason: metafield(namespace: "custom", key: "return_manual_reason") { value }
          ${returnsBlock}
        }
      } }
  `, { ids: orderIds.map(gid) }, 'fetchOrderStates');

  const out = {};
  for (const n of (data?.data?.nodes || [])) {
    if (!n?.id) continue;
    out[numericId(n.id)] = {
      id:          numericId(n.id),
      gid:         n.id,
      name:        n.name,
      isCancelled: !!n.cancelledAt,
      fulfillmentStatus: n.displayFulfillmentStatus,
      s1:          n.s1?.value || null,
      s2:          n.s2?.value || null,
      courier:     n.courier?.value || null,
      zone:        n.zone?.value || null,   // v4.9.0 — مسار الشو روم
      // v4.3.0 — الأسباب المسجّلة أصلاً على الأوردر (غالبًا خدمة العملاء كتبتها
      // قبل ما الأوردر يوصل لموظف العمليات). `.trim()` مقصود: ميتافيلد فيه
      // مسافات بس مايتحسبش سبب موجود.
      cancelReason: (n.cancelReason?.value || '').trim() || null,
      returnReason: (n.returnReason?.value || '').trim() || null,
      fulfillments:      (n.fulfillments || []).filter(f => f.status !== 'CANCELLED'),
      fulfillmentOrders: (n.fulfillmentOrders?.nodes || []),
      returns:           (n.returns?.nodes || []),
      returnsTruncated:  n.returns?.pageInfo?.hasNextPage === true,   // v4.12.0 — أكتر من 10 دورات: ما نقررش على قايمة ناقصة
    };
  }
  return out;
}

// ─── §SHOPIFY::setMetafields ───
async function setMetafields(env, token, entries) {
  const data = await shopifyGQL(env, token, `
    mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key value }
        userErrors { field message }
      }
    }
  `, { metafields: entries }, 'metafieldsSet');

  const result = data?.data?.metafieldsSet;
  const errs   = result?.userErrors || [];
  if (errs.length) throw new Error('metafieldsSet: ' + errs.map(e => e.message).join(' | '));
  // §HELPERS::confirm-payload (Step 5A ③) — userErrors:[] يعني "مفيش اعتراض"،
  // مش "اتكتبت فعلاً". اتأكد إن شوبيفاي رجّعت نفس عدد الحقول اللي طلبناها.
  if ((result?.metafields || []).length !== entries.length) {
    throw new Error(`metafieldsSet: شوبيفاي أكدت ${result?.metafields?.length || 0} حقل من ${entries.length} — الكتابة غير مكتملة`);
  }
  return true;
}

// ─── §SHOPIFY::deleteMetafields — v3.6.0 (عطل Ready) ───
// مسح ميتافيلد **بيعدّي على metafieldsDelete**، مش على metafieldsSet بقيمة
// فاضية. شوبيفاي بترفض `value: ''` بـ "Value can't be blank"، ولأن
// metafieldsSet نداء واحد مجمّع فالرفض بيسقّط كل البنود اللي معاه في نفس
// النداء — بما فيهم كتابة الحالة نفسها. ده كان سبب فشل كل أوردر عليه مندوب
// فعلي وقت الانتقال لـ Ready قبل v3.6.0.
// identifiers: [{ ownerId, namespace, key }]
// بترجّع عدد الحقول اللي شوبيفاي **أكدت** مسحها (Step 5A ③ — العدّ من الرد مش
// من عدد المدخلات). بترمي على أي userErrors.
async function deleteMetafields(env, token, identifiers) {
  if (!identifiers.length) return 0;

  const data = await shopifyGQL(env, token, `
    mutation MetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) {
        deletedMetafields { key namespace ownerId }
        userErrors { field message }
      }
    }
  `, { metafields: identifiers }, 'metafieldsDelete');

  const result = data?.data?.metafieldsDelete;
  const errs   = result?.userErrors || [];
  if (errs.length) throw new Error('metafieldsDelete: ' + errs.map(e => e.message).join(' | '));

  // ⚠️ مش خطأ لو رجّعت أقل: الحقل ممكن يكون اتمسح قبل كده أو مش موجود أصلاً.
  // المُنادي هو اللي بيقرر هل النقص ده يستاهل تحذير ولا لأ.
  return (result?.deletedMetafields || []).filter(Boolean).length;
}

// ─── §SHOPIFY::syncOfficeTag — v4.11.0 ───
// tagsAdd/tagsRemove idempotent عند شوبيفاي (إضافة تاج موجود أو شيل تاج مش موجود مش خطأ)،
// فإعادة المحاولة آمنة. الـ payload لازم يرجّع node.id، مش userErrors:[] بس (Step 5A ③).
// بترجّع { tag, op, ok, attempts, error } ومابترميش أبدًا — المُنادي بيحوّل ok:false لـ warning.
async function mutateOrderTag(env, token, orderGid, tag, op) {
  const name = op === 'add' ? 'tagsAdd' : 'tagsRemove';
  const data = await shopifyGQL(env, token, `
    mutation ${op === 'add' ? 'TagsAdd' : 'TagsRemove'}($id: ID!, $tags: [String!]!) {
      ${name}(id: $id, tags: $tags) {
        node { id }
        userErrors { field message }
      }
    }
  `, { id: orderGid, tags: [tag] }, name);
  const result = data?.data?.[name];
  const errs = result?.userErrors || [];
  if (errs.length) throw new Error(`${name}: ` + errs.map(e => e.message).join(' | '));
  if (!result?.node?.id) throw new Error(`${name}: شوبيفاي ما أكدتش — node فاضي في الرد`);
}

async function syncOfficeTag(env, token, orderGid, field, whereValue) {
  const tag = OFFICE_TAG[field];
  const op  = whereValue === 'Office' ? 'add' : 'remove';
  let lastErr = null;
  for (let attempt = 1; attempt <= TAG_ATTEMPTS; attempt++) {
    try {
      await mutateOrderTag(env, token, orderGid, tag, op);
      return { tag, op, ok: true, attempts: attempt, error: null };
    } catch (e) {
      lastErr = e;
      if (attempt < TAG_ATTEMPTS) await new Promise(r => setTimeout(r, 300));
    }
  }
  return { tag, op, ok: false, attempts: TAG_ATTEMPTS, error: lastErr?.message || 'unknown' };
}

// بيحوّل نتيجة syncOfficeTag لـ action + warning (مكان واحد للصياغة، متشارك بين applyDirect و applyCorrection)
function recordTagResult(t, actions, warnings, statusWord) {
  if (t.skipped) {
    warnings.push(`${statusWord}، لكن موقع الطرد ما اتحدّثش فالتاج ${t.tag} اتساب زي ما هو (عشان مايختفيش الطرد من طابور المكتب) — راجع الاتنين يدويًا`);
    return;
  }
  if (t.ok) { actions.push(`${t.op === 'add' ? 'tagsAdd' : 'tagsRemove'}:${t.tag}`); return; }
  warnings.push(
    `${statusWord}، لكن ${t.op === 'add' ? 'إضافة' : 'شيل'} التاج ${t.tag} فشل بعد ${t.attempts} محاولات (${t.error}) — ` +
    `${t.op === 'add' ? 'ضيفه' : 'شيله'} يدويًا`
  );
}

// ─── §SHOPIFY::cancelOrder ───
// ⚠️ IRREVERSIBLE — no mutation undoes an order cancellation.
async function cancelOrder(env, token, orderGid) {
  const data = await shopifyGQL(env, token, `
    mutation OrderCancel($orderId: ID!, $reason: OrderCancelReason!,
                         $refund: Boolean!, $restock: Boolean!, $notifyCustomer: Boolean) {
      orderCancel(orderId: $orderId, reason: $reason, refund: $refund,
                  restock: $restock, notifyCustomer: $notifyCustomer) {
        job { id }
        orderCancelUserErrors { field message code }
      }
    }
  `, {
    orderId: orderGid,
    reason: 'CUSTOMER',
    refund: false,
    restock: true,
    notifyCustomer: false,
  }, 'orderCancel');

  const errs = data?.data?.orderCancel?.orderCancelUserErrors || [];
  if (errs.length) throw new Error('orderCancel: ' + errs.map(e => e.message).join(' | '));
  // §HELPERS::confirm-payload (Step 5A ③) — userErrors:[] مش دليل. لازم job.id
  // يكون موجود فعلاً، وإلا orderCancel اتقبلت شكلياً بس مفيش job اتفتح خالص.
  if (!data?.data?.orderCancel?.job?.id) {
    throw new Error('orderCancel: شوبيفاي ما رجّعتش job — الإلغاء لم يبدأ فعليًا');
  }
  // v4.4.0 — الـ jobId بيترجع دلوقتي بدل ما يترمي. verifyCancels بتسأل عليه
  // (`job(id){ done }`) قبل ما تقرا الأوردر، فالجولة اللي الـ Job لسه شغال
  // فيها ما بتستهلكش نداء قراءة على الفاضي. (worker-builder Step 5A ③)
  return { jobId: data.data.orderCancel.job.id };
}

// ─── §SHOPIFY::cancelFulfillments ───
// Returns the order to Unfulfilled — used when a courier brings it back
// to the warehouse before delivery (re-scheduled attempt).
// v3.7.0 (Step 5A ③) — العدّ من رد شوبيفاي (fulfillment غير null) مش من عدد
// المدخلات؛ userErrors:[] مع fulfillment:null كان بيتحسب نجاح قبل كده.
async function cancelFulfillments(env, token, fulfillments) {
  let confirmed = 0;
  for (const f of fulfillments) {
    const data = await shopifyGQL(env, token, `
      mutation FulfillmentCancel($id: ID!) {
        fulfillmentCancel(id: $id) {
          fulfillment { id status }
          userErrors { field message }
        }
      }
    `, { id: f.id }, 'fulfillmentCancel');
    const errs = data?.data?.fulfillmentCancel?.userErrors || [];
    if (errs.length) throw new Error('fulfillmentCancel: ' + errs.map(e => e.message).join(' | '));
    if (!data?.data?.fulfillmentCancel?.fulfillment) {
      throw new Error('fulfillmentCancel: شوبيفاي ما أكدتش الإلغاء — fulfillment فاضي في الرد');
    }
    confirmed++;
  }
  return confirmed;
}

// ─── §SHOPIFY::createFulfillment ───
// ONE call covering every OPEN fulfillment order. fulfillmentCreate (not the
// deprecated fulfillmentCreateV2).
// v3.7.0 (Step 5A ③) — بترجّع 0 لو الرد ما فيهوش fulfillment مؤكَّد، مش عدد
// الـ fulfillment orders اللي طلبناها.
// v4.5.0 — بقت ترجّع **معرّف الـ fulfillment اللي شوبيفاي أنشأته فعلاً** بدل
// عدد المدخلات (Step 5A ②: العدّ من الرد مش من المدخلات)، وبتفحص الـ status
// كمان — `CANCELLED`/`ERROR`/`FAILURE` كانوا بيعدّوا نجاح لأن الـ payload
// موجود والـ userErrors فاضية.
const FULFILLMENT_BAD_STATUS = ['CANCELLED', 'ERROR', 'FAILURE'];

async function createFulfillment(env, token, openFulfillmentOrders) {
  if (!openFulfillmentOrders.length) return null;

  const data = await shopifyGQL(env, token, `
    mutation FulfillmentCreate($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id status }
        userErrors { field message }
      }
    }
  `, {
    fulfillment: {
      notifyCustomer: false,
      lineItemsByFulfillmentOrder: openFulfillmentOrders.map(fo => ({ fulfillmentOrderId: fo.id })),
    },
  }, 'fulfillmentCreate');

  const errs = data?.data?.fulfillmentCreate?.userErrors || [];
  if (errs.length) throw new Error('fulfillmentCreate: ' + errs.map(e => e.message).join(' | '));
  const f = data?.data?.fulfillmentCreate?.fulfillment;
  if (!f?.id) {
    throw new Error('fulfillmentCreate: شوبيفاي ما أكدتش التنفيذ — fulfillment فاضي في الرد');
  }
  if (FULFILLMENT_BAD_STATUS.includes(f.status)) {
    throw new Error(`fulfillmentCreate: شوبيفاي رجّعت fulfillment بحالة ${f.status} — التنفيذ ما تمّش`);
  }
  // numericId مخصصة لـ gid الأوردر — الـ fulfillment gid شكله تاني، فبناخد
  // آخر جزء من المسار بدل ما نرجّع الـ gid كامل في نص الـ action.
  return { id: String(f.id).split('/').pop(), status: f.status };
}

// ─── §SHOPIFY::disposeReturns — v3.3.0 (عطل A + D) ───
// Restocks every returned piece back to the primary location.
// ⚠️ الـ reverseFulfillmentOrder بيفضل status: OPEN حتى بعد ما القطع ترجع
// للمخزن بالكامل (متحقَّق فعليًا على #50469·#48383·#49231·#48465·#50243) —
// يعني `status !== 'OPEN'` مش كافي كحارس. الحارس الحقيقي هو الكمية المتبقية:
// rest = totalQuantity - Σ(dispositions.quantity) لكل بند. "مسترجَع بالكامل
// قبل كده" (rest <= 0) حالة طبيعية بتترجع كـ warning، مش استثناء.
// العدّ (confirmed) من رد شوبيفاي (reverseFulfillmentOrderLineItems) مش من
// عدد المدخلات (عطل D) — لو شوبيفاي أكدت بنود أقل من المطلوب، ده خطأ.
async function disposeReturns(env, token, locationId, returns) {
  const locGid = `gid://shopify/Location/${locationId}`;
  const stats = { requested: 0, confirmed: 0, alreadyDone: 0, skippedNotOpen: 0, calls: 0 };
  const warnings = [];

  for (const ret of (returns || [])) {
    for (const rfo of (ret.reverseFulfillmentOrders?.nodes || [])) {
      if (rfo.status !== 'OPEN') { stats.skippedNotOpen++; continue; }

      const inputs = [];
      for (const li of (rfo.lineItems?.nodes || [])) {
        const total = li.totalQuantity || 0;
        const done  = (li.dispositions || []).reduce((s, d) => s + (d.quantity || 0), 0);
        const rest  = total - done;
        if (rest <= 0) { stats.alreadyDone += total; continue; }   // ← مسترجَع خلاص، مش خطأ
        inputs.push({
          reverseFulfillmentOrderLineItemId: li.id,
          quantity:        rest,
          locationId:      locGid,
          dispositionType: 'RESTOCKED',
        });
        stats.requested += rest;
      }
      if (!inputs.length) continue;

      const data = await shopifyGQL(env, token, `
        mutation ReverseDispose($dispositionInputs: [ReverseFulfillmentOrderDisposeInput!]!) {
          reverseFulfillmentOrderDispose(dispositionInputs: $dispositionInputs) {
            reverseFulfillmentOrderLineItems { id }
            userErrors { field message }
          }
        }
      `, { dispositionInputs: inputs }, 'reverseFulfillmentOrderDispose');
      stats.calls++;

      const result = data?.data?.reverseFulfillmentOrderDispose;
      const errs   = result?.userErrors || [];
      if (errs.length) throw new Error('reverseDispose: ' + errs.map(e => e.message).join(' | '));

      const acked    = result?.reverseFulfillmentOrderLineItems || [];
      const ackedIds = new Set(acked.map(li => li.id));
      const missing  = inputs.filter(i => !ackedIds.has(i.reverseFulfillmentOrderLineItemId));
      if (missing.length) {
        throw new Error(`reverseDispose: شوبيفاي أكدت ${acked.length} بند من ${inputs.length} — العملية غير مكتملة`);
      }
      stats.confirmed += inputs.reduce((s, i) => s + i.quantity, 0);
    }
  }

  if (stats.alreadyDone > 0 && stats.calls === 0) {
    warnings.push(`المرتجع كان مسترجَع بالكامل قبل كده (${stats.alreadyDone} قطعة) — مفيش استرجاع جديد اتنفذ الآن`);
  }
  return { stats, warnings };
}

// ─── §SHOPIFY::verifyCancels — v3.3.0 (عطل C) ───
// orderCancel بترجّع job { id } — الإلغاء الحقيقي بيحصل بعد الرد. تحقق مجمّع
// بعد الدفعة كلها (نداء واحد لكل مجموعة حتى 20)، مش نداء لكل أوردر. بيتأكد من
// حاجتين: (١) cancelledAt اتسجّل فعلاً، (٢) فيه دليل استرجاع مخزون من
// refundLineItems (orderCancel(restock:true) بيرجّع مخزون الأوردرات
// المُنفَّذة فعلاً — متحقَّق على #44245 و#50781).
// records: [{ orderId, gid, startedAt, jobId }] — بتتحدّث في مكانها بـ record.cancel.
//
// v4.4.0 (worker-builder v2.0.0 🔴 · Step 5A ③) — الانتظار بقى **مشروط ومتصاعد**
// وبيسأل الـ Job نفسه قبل ما يقرا الأوردر:
//   • VERIFY_DELAYS_MS متصاعدة، والحلقة بتوقف على أول تأكيد — مش نوم ثابت.
//   • isJobDone بترجّع true/false/null. **null ≠ false**: null معناها "معرفناش،
//     كمّل واقرا المورد"، و false معناها "الـ Job لسه شغال، ماتضيّعش نداء قراءة".
//     خلط الاتنين بيرجّعنا لنفس عيلة الباج.
//   • النتيجة بترجّع { jobDone, attempts, waitedMs } عشان الحالة الصفرا تبقى
//     **قابلة للتشخيص** بعدين، بدل ما تكون مجرد "مش عارفين" — دي كانت الفجوة
//     الفعلية في v3.3.0: الانتظار كان موجود، والتشخيص لأ.
const VERIFY_DELAYS_MS = [400, 700, 1100, 1600, 2200];   // ≈٦ ثوانٍ بحد أقصى

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// true = خلص · false = لسه شغال · null = معرفناش (فشل الاستعلام نفسه)
async function isJobDone(env, token, jobId) {
  try {
    const data = await shopifyGQL(env, token,
      `query JobStatus($id: ID!) { job(id: $id) { id done } }`, { id: jobId }, 'jobStatus');
    const done = data?.data?.job?.done;
    return typeof done === 'boolean' ? done : null;
  } catch { return null; }
}

async function verifyCancels(env, token, records) {
  if (!records.length) return;
  let waitedMs = 0, attempts = 0;

  for (const delay of VERIFY_DELAYS_MS) {
    const left = records.filter(r => !r.cancel?.verified);
    if (!left.length) break;   // ⚠️ break مش return — بند التشخيص تحت لازم يتنفّذ
    await sleep(delay);
    waitedMs += delay; attempts++;

    // ① اسأل الـ Job الأول — الأوردرات اللي Job بتاعها لسه شغال بتتأجل للجولة
    //    الجاية من غير ما تستهلك نداء قراءة على الفاضي. null (معرفناش) بتكمّل.
    const ready = [];
    for (const r of left) {
      if (r.jobId && r.cancel?.jobDone !== true) {
        const done = await isJobDone(env, token, r.jobId);
        r.cancel = { ...(r.cancel || {}), jobDone: done };
        if (done === false) continue;
      }
      ready.push(r);
    }
    if (!ready.length) continue;

    for (let i = 0; i < ready.length; i += 20) {
      const chunk = ready.slice(i, i + 20);
      let data;
      try {
        data = await shopifyGQL(env, token, `
          query VerifyCancel($ids: [ID!]!) {
            nodes(ids: $ids) {
              ... on Order {
                id cancelledAt
                refunds(first: 20) {
                  id createdAt
                  refundLineItems(first: 100) { nodes { quantity restockType location { id } } }
                }
              }
            }
          }
        `, { ids: chunk.map(r => r.gid) }, 'verifyCancel');
      } catch (e) {
        // نحاول تاني في الجولة الجاية (delay التالي). السبب بيتسجّل بدل ما
        // يتبلع — لو خلصت الجولات، الصف الأصفر بيقول **ليه** ما اتأكدش.
        for (const r of chunk) r.cancel = { ...(r.cancel || {}), verifyError: e.message };
        continue;
      }

      const byGid = {};
      for (const n of (data?.data?.nodes || [])) if (n?.id) byGid[n.id] = n;

      for (const r of chunk) {
        const node = byGid[r.gid];
        if (!node) continue;
        const restockedUnits = (node.refunds || [])
          .filter(rf => new Date(rf.createdAt).getTime() >= new Date(r.startedAt).getTime() - 120000)
          .flatMap(rf => rf.refundLineItems?.nodes || [])
          .filter(li => li.restockType && li.restockType !== 'NO_RESTOCK')
          .reduce((s, li) => s + (li.quantity || 0), 0);
        r.cancel = {
          ...(r.cancel || {}),
          verified: !!node.cancelledAt,
          restockedUnits,
          verifyError: null,
        };
      }
    }
  }

  // انتهت المهلة من غير تأكيد لبعض الصفوف — دي **"ما قدرناش نتأكد"** (warning)،
  // مش "تم" ومش "فشل". الأرقام بترجع للواجهة وبتتسجّل في extra.result.
  for (const r of records) {
    r.cancel = { verified: false, restockedUnits: 0, jobDone: null, ...(r.cancel || {}), attempts, waitedMs };
  }
}


// ══════════════════════════════════════════════════════════════════════════
// §STATUS — the tool's core logic
// ══════════════════════════════════════════════════════════════════════════

// ─── §STATUS::resolveSpecifier ───
// THE auto-detection rule. Delivered/Cancelled have no S2 sibling — always S1.
// Ready/Shipped/Returned: S1's rule always requires S2 blank, S2's rule always
// requires S2 non-blank (see TRANSITION_RULES) — so "is S2 currently blank?"
// is a complete, order-by-order answer to "does this order belong to S1 or S2
// right now?". Authoritative — mirrors the same read the frontend uses to
// paint the S1/S2 columns, so what the employee sees IS what gets validated.
function resolveSpecifier(targetLabel, currentS1, currentS2) {
  const cfg = TARGET_LABELS[targetLabel];
  if (!cfg) return null;
  if (!cfg.hasS2) return targetLabel;                 // Delivered / Cancelled
  const s2 = (currentS2 || '').trim();
  return s2 === '' ? targetLabel : `${targetLabel}_S2`;
}

// ─── §STATUS::isTransitionValid ───
// Authoritative server-side copy. The frontend runs the same rules for instant
// feedback, but this one decides whether a write actually happens.
function isTransitionValid(specifier, currentS1, currentS2) {
  const rule = TRANSITION_RULES[specifier];
  if (!rule) return false;

  const s1 = (currentS1 || '').trim();
  const s2 = (currentS2 || '').trim();

  if (!rule.s1From.includes(s1)) return false;
  if (rule.s2Blank) return s2 === '';
  if (rule.s2In)    return rule.s2In.includes(s2);
  return true;
}

// ─── §STATUS::applyDirect — v3.3.0 (عطل B، الأخطر) ───
// Executes one resolved specifier's full action plan against Shopify.
// ⚠️ `actions` بتتمرر من بره وبتتملي أول بأول (مش بترجع من الدالة في الآخر).
// لو رمينا استثناء في النص، اللي اتنفّذ فعلاً بيفضل مسجَّل في actions بدل ما
// يختفي (مثال حقيقي #50243: setMetafields نجحت وقطعة رجعت للمخزن، والمرتجع
// التاني فشل — قبل الإصلاح ده كان بيتسجل "actions: []" رغم كده).
async function applyDirect(env, token, order, specifier, courier, reason, actions, reasonChoices = null, showroomFlow = false) {
  const spec     = SPECIFIERS[specifier];
  const warnings = [];

  // ─── v4.3.0 — السبب الموجود أصلاً على الأوردر ───
  // خدمة العملاء بتسجّل سبب الإلغاء/الإرجاع على شوبيفاي قبل ما الأوردر يوصل
  // لموظف العمليات. القاعدة:
  //   • `reason` (اللي جاي من الواجهة) = اختيار موظف العمليات الصريح، مش أكتر.
  //   • لو الموظف ما اختارش حاجة والسبب موجود أصلاً → نستخدم الموجود ونسيبه
  //     على شوبيفاي **من غير ما نكتب فوقه** (مفيش بند ميتافيلد أصلاً).
  //   • لو الموظف اختار نفس القيمة الموجودة → برضه مفيش كتابة (نداء بلا فايدة،
  //     وكل بند زيادة في metafieldsSet = مساحة فشل زيادة تسقّط النداء كله).
  //   • لو اختار قيمة مختلفة → بتتكتب فوق القديمة، وده الـ override المقصود.
  // القيمة المستخدمة فعلياً (مهما كان مصدرها) بترجع في effectiveReason عشان
  // سجل D1 يعكس السبب الحقيقي للأوردر، مش بس اللي موظف العمليات لمسه.
  const existingReason =
    specifier === 'Cancelled' ? (order.cancelReason || null) :
    specifier === 'Returned'  ? (order.returnReason || null) : null;
  const pickedReason    = (reason || '').trim() || null;
  const effectiveReason = pickedReason || existingReason;
  const reasonIsNew     = !!pickedReason && pickedReason !== existingReason;
  const reasonSource    = !effectiveReason ? null : (reasonIsNew ? 'operator' : 'existing');

  // ─── v4.5.0 🔴 — التحقق من السبب **قبل** أي فعل لا رجعة فيه ───
  // #52732 (03-09-2026): orderCancel نجحت، وبعدها metafieldsSet اترفضت لأن
  // السبب المختار كان اتشال من تعريف الميتافيلد. النتيجة: أوردر ملغي على
  // شوبيفاي وحالته لسه "Ready"، اتصلّح باليد، والسبب الإلزامي ضاع نهائي.
  // الفحص هنا بيرمي **قبل** cancelOrder، فالأوردر مابيتلغيش أصلاً والموظف
  // بيقرا رسالة بتقول له يعمل إيه.
  // ⚠️ fail-open لو القايمة نفسها ما وصلتش (list فاضية): مانوقفش الشغل بسبب
  //    فشل في جلب قايمة — بنوقفه بس على قيمة **معروف** إنها مرفوضة.
  if (reasonIsNew && reasonChoices) {
    const list = (specifier === 'Cancelled' ? reasonChoices.cancel : reasonChoices.return) || [];
    if (list.length && !list.includes(pickedReason)) {
      throw new Error(
        `سبب غير معرّف في شوبيفاي: "${pickedReason}" — قايمة الأسباب اتغيّرت. ` +
        `حدّث الصفحة (F5) واختار سبب من القايمة الجديدة. (مفيش أي تغيير حصل على الأوردر)`
      );
    }
  }

  // ─── v4.9.0 🏬 مسار الشو روم: Fulfillment **قبل أي كتابة** (fail-closed) ───
  // فشله بيرمي → الأوردر بيفضل Ready بلا أي تغيير وإعادة المحاولة آمنة. وفي Returned
  // ده بيسبق orderCancel، فـ event الـ Fulfillment بيظهر على الأوردر قبل الإلغاء.
  if (showroomFlow) await fulfillBeforeWrite(env, token, order, actions);

  // ---- metafield writes (one batched mutation per order) ----
  const target = spec.field === 'S1' ? MF.S1 : MF.S2;
  const mfs = [{
    ownerId:   order.gid,
    namespace: target.namespace,
    key:       target.key,
    type:      target.type,
    value:     spec.label,
  }];

  if (specifier === 'Shipped' || specifier === 'Shipped_S2') {
    mfs.push({
      ownerId: order.gid, namespace: MF.PICKUP.namespace, key: MF.PICKUP.key,
      type: MF.PICKUP.type, value: cairoDate(),
    });
  }
  if (spec.needsCourier && courier && specifier !== 'Returned' && specifier !== 'Returned_S2') {
    mfs.push({
      ownerId: order.gid, namespace: MF.COURIER.namespace, key: MF.COURIER.key,
      type: MF.COURIER.type, value: courier,
    });
  }
  // ─── v4.1.0 — سبب الإلغاء/الإرجاع (بس لـ S1) ───
  // بيتكتب في نفس نداء metafieldsSet اللي بيكتب الحالة (نفس مصفوفة mfs) —
  // كتابة ذرية واحدة. بس لـ S1 (specifier === 'Cancelled' أو 'Returned') —
  // Returned_S2 ماعادش بيكتب سبب (v4.0.0 كانت بتكتبه في الحالتين S1/S2، اتغيّر
  // في v4.1.0: في S2 غالبًا فريق خدمة العملاء يكون سجّل السبب أصلاً وقت إنشاء
  // طلب الاسترجاع/الاستبدال، قبل ما نوصل هنا). الـ Worker مايتحققش من إن
  // القيمة من ضمن الـ choices المعرّفة — شوبيفاي نفسها بترفض القيمة الخارجة
  // عن القائمة على مستوى metafieldsSet (userErrors)، وده بيسقط setMetafields
  // لهذا الأوردر بس.
  //
  // ─── v4.3.0 — الكتابة بقت مشروطة بـ reasonIsNew ───
  // مش بمجرد وجود `reason`. لو السبب موجود أصلاً على الأوردر والموظف ما غيّرهوش،
  // البند ده مابيتضافش خالص — قيمة خدمة العملاء بتفضل زي ما هي حرفياً، والنداء
  // بيفضل أصغر. الكتابة بتحصل بس لما الموظف يختار قيمة **مختلفة** عن الموجودة.
  if (specifier === 'Cancelled' && reasonIsNew) {
    mfs.push({
      ownerId: order.gid, namespace: MF.CANCEL_REASON.namespace, key: MF.CANCEL_REASON.key,
      type: MF.CANCEL_REASON.type, value: pickedReason,
    });
  }
  if (specifier === 'Returned' && reasonIsNew) {
    mfs.push({
      ownerId: order.gid, namespace: MF.RETURN_REASON.namespace, key: MF.RETURN_REASON.key,
      type: MF.RETURN_REASON.type, value: pickedReason,
    });
  }
  // ⚠️ v3.6.0 — مسح المندوب في Ready/Ready_S2 **مش** بيتحط هنا. كان بيتضاف
  // كبند بقيمة `value: ''` جوه نفس النداء ده، وشوبيفاي بترفض القيمة الفاضية
  // فيسقط النداء كله (بما فيه كتابة الحالة). دلوقتي بيتنفّذ بعد setMetafields
  // عن طريق deleteMetafields — شوف الكتلة تحت.

  // ---- Shopify-side actions ----

  // Cancelled / Returned (S1): cancel the order BEFORE writing the metafield.
  // startedAt بيتسجّل عشان verifyCancels تستخدمه بعد كده (عطل C) — orderCancel
  // بترجّع job غير متزامن، فمفيش تأكيد فوري إن الإلغاء اتنفذ فعلاً.
  let cancelStartedAt = null, cancelJobId = null;
  if (specifier === 'Cancelled' || specifier === 'Returned') {
    // v4.5.0 — idempotent. الأوردر اللي اتلغى قبل كده (إمّا محاولة سابقة وقعت
    // بعد الإلغاء وقبل كتابة الحالة، أو حد لغاه من داشبورد شوبيفاي) كان
    // بيخلّي cancelOrder ترفض → "فشل" أبدي، والحالة عمرها ما تتكتب.
    // دلوقتي بنكتب الحالة عادي ونوسم الصف warning.
    if (order.isCancelled) {
      actions.push('orderCancel:skipped-already-cancelled');
      warnings.push('الأوردر كان ملغي على شوبيفاي قبل كده — اتكتبت الحالة بس من غير إلغاء جديد');
    } else {
      cancelStartedAt = new Date().toISOString();
      ({ jobId: cancelJobId } = await cancelOrder(env, token, order.gid));
      actions.push('orderCancel');
    }
  }

  await setMetafields(env, token, mfs);
  actions.push(`metafields:${mfs.map(m => m.key).join('+')}`);

  // ─── v4.6.0 🆕 — Package whereabouts (best-effort — §CONSTANTS::packageWhereabouts) ───
  // نداء منفصل **بعد** كتابة الحالة الأساسية، عمدًا: لو القيمة اترفضت لأي سبب
  // (تعريف الميتافيلد اتغيّر مثلاً) ميسقطش نداء الحالة معاها في نفس البادج.
  let tagSync = null, whereInfo = null;
  {
    const whereField = WHEREABOUTS_MF[spec.field];
    const whereValue = WHEREABOUTS_BY_LABEL[spec.label];
    let whereOk = false;
    try {
      if (whereValue === null) {
        const n = await deleteMetafields(env, token, [{
          ownerId: order.gid, namespace: whereField.namespace, key: whereField.key,
        }]);
        if (n > 0) actions.push(`metafieldsDelete:${whereField.key}`);
      } else {
        await setMetafields(env, token, [{
          ownerId: order.gid, namespace: whereField.namespace, key: whereField.key,
          type: whereField.type, value: whereValue,
        }]);
        actions.push(`metafields:${whereField.key}=${whereValue}`);
      }
      whereOk = true;
    } catch (e) {
      warnings.push(`الحالة اتكتبت، لكن تحديث موقع الطرد (${whereField.key}) فشل (${e.message}) — راجعه يدويًا`);
    }
    // v4.11.0 — التاج بعد محاولة whereabouts، **حتى لو فشلت** (طلب أحمد): Office ← تاج، غير كده ← شيل التاج
    // v4.12.0 — الشيل **مشروط بنجاح whereabouts** (§8.2): لو العهدة لسه Office والتاج اتشال الطرد بيختفي من الطابور في صمت.
    // الإضافة بتتحاول دايمًا (تاج زيادة = اتجاه آمن ومعلن).
    if (whereValue !== 'Office' && !whereOk) {
      tagSync = { tag: OFFICE_TAG[spec.field], op: 'remove', ok: false, skipped: true, attempts: 0, error: 'whereabouts failed' };
    } else {
      tagSync = await syncOfficeTag(env, token, order.gid, spec.field, whereValue);
    }
    recordTagResult(tagSync, actions, warnings, whereOk ? 'الحالة وموقع الطرد اتكتبوا' : 'الحالة اتكتبت');
    whereInfo = { key: whereField.key, value: whereValue, ok: whereOk };
  }

  // ⛔ v4.11.0 (طلب أحمد 03-12-2026): مسح `custom.courier` عند Ready/Ready_S2 **اتلغى** — المندوب
  // بيفضل على الأوردر. (كان metafieldsDelete منفصل بعد الحالة من v3.6.0.)

  // ═══ v4.5.0 🟠 — كل فعل **بعد** كتابة الحالة نتيجته warning مش error ═══
  // الحالة اتكتبت خلاص ومفيش رجوع فيها. الرمي هنا كان بيدّي "❌ فشل" على أوردر
  // **اتحدّث فعلاً**، والأوردر يفضل في القايمة، وإعادة المحاولة ترجّع "انتقال
  // غير مسموح" لأن S1/S2 اتحركوا — يعني حفرة مقفولة، إصلاحها يدوي بس.
  // حصلت مرتين على الأقل في السجل (reverseDispose 18-08 · fulfillmentCreate
  // 14-08). deleteMetafields فوق كانت الوحيدة المتعاملة صح — دلوقتي الأربعة
  // بنفس النمط: warning + رسالة بتقول **إيه** اللي محتاج مراجعة يدوية.
  // (worker-builder Step 5A ④ — «warning = الفعل الأساسي تم بس فيه حاجة ما اتأكدتش»)

  // Ready / Ready_S2: back to Unfulfilled (courier returned before delivery)
  if (specifier === 'Ready' || specifier === 'Ready_S2') {
    if (order.fulfillments.length) {
      try {
        const n = await cancelFulfillments(env, token, order.fulfillments);
        actions.push(`fulfillmentCancel×${n}`);
      } catch (e) {
        warnings.push(`الحالة اتكتبت، لكن إلغاء التنفيذ (fulfillment) فشل (${e.message}) — الأوردر لسه Fulfilled على شوبيفاي، ألغيه يدويًا`);
      }
    }
  }

  // Shipped / Shipped_S2: fulfill everything still open
  if (specifier === 'Shipped' || specifier === 'Shipped_S2') {
    const open = order.fulfillmentOrders.filter(fo => fo.status === 'OPEN');
    if (open.length) {
      try {
        const f = await createFulfillment(env, token, open);
        actions.push(`fulfillmentCreate:${f?.id || '—'}(${open.length} FO)`);
      } catch (e) {
        // ⚠️ ده أخطر واحد فيهم: الأوردر مكتوب عليه Shipped واتطبع في المانفيست
        // والمندوب مشي بيه، وشوبيفاي لسه شايفاه Unfulfilled.
        warnings.push(`الحالة اتكتبت، لكن التنفيذ (fulfillment) على شوبيفاي فشل (${e.message}) — الأوردر لسه Unfulfilled، نفّذه يدويًا`);
      }
    }
  }

  // Returned_S2: restock every returned piece
  if (specifier === 'Returned_S2') {
    try {
      const { stats, warnings: disposeWarnings } = await disposeReturns(env, token, env.LOCATION_ID, order.returns);
      if (stats.confirmed) actions.push(`reverseDispose×${stats.confirmed}`);
      warnings.push(...disposeWarnings);
    } catch (e) {
      warnings.push(`الحالة اتكتبت، لكن استرجاع المخزون فشل (${e.message}) — القطع **لسه ما رجعتش** للمخزن، راجعها يدويًا`);
    }
  }

  // v4.3.0 — effectiveReason/reasonSource بيرجعوا عشان صف D1 يسجّل السبب
  // الحقيقي للأوردر ومصدره، حتى لو موظف العمليات ما اختارش حاجة بنفسه.
  return { warnings, cancelStartedAt, cancelJobId, effectiveReason, reasonSource, tagSync, whereInfo };
}

// ─── §STATUS::assertIdCount — v4.5.0 ───
// نداء `nodes(ids:)` بعدد ضخم بيترفض من شوبيفاي، والنتيجة دفعة كاملة فاشلة
// برسالة GraphQL مبهمة. السيناريو الواقعي: "تحديد الكل" في بحث المندوب بيرجّع
// لحد ٢٠٠٠ أوردر. الواجهة بتقسّم كمان — ده الحارس التاني.
function tooManyIds(orderIds) {
  return orderIds.length > MAX_ORDER_IDS
    ? `عدد كبير: ${orderIds.length} أوردر في نداء واحد — الحد ${MAX_ORDER_IDS}. قسّمهم على دفعات.`
    : null;
}

// ─── §STATUS::fetchReasonChoices — v4.5.0 ───
// نفس مصدر `reason_values` بالظبط. بتتنادى في `update_status` كمان عشان
// التحقق من السبب يحصل **قبل** أي فعل لا رجعة فيه (شوف applyDirect).
async function fetchReasonChoices(env, token) {
  const data = await shopifyGQL(env, token, `
    { metafieldDefinitions(first: 50, ownerType: ORDER) {
        nodes { namespace key validations { name value } } } }
  `, {}, 'reasonChoices');
  const defs = data?.data?.metafieldDefinitions?.nodes || [];
  const pick = (key) => {
    const def = defs.find(d => d.namespace === 'custom' && d.key === key);
    const ch  = def?.validations?.find(v => v.name === 'choices');
    if (!ch?.value) return [];
    try { return JSON.parse(ch.value); } catch { return []; }
  };
  return { cancel: pick(MF.CANCEL_REASON.key), return: pick(MF.RETURN_REASON.key) };
}

// ─── §SHOWROOM — مسار الشو روم (v4.9.0) ───
// أوردر Ready بـ zone و courier شو روم → Delivered/Returned مباشرة بعد Fulfillment.
// التطبيع: حروف صغيرة وبلا `_`/`-`/مسافات — `Show_Room` و`Showroom` نفس القيمة
// (نفس تسامح Partial-Delivery). الحكم النهائي هنا مش في الواجهة.
const SHOWROOM_LABELS = ['Delivered', 'Returned'];

// ─── §SHARED::readCycleTypes (v4.12.0) — نسخة بالحرف من order-lifecycle v1.11.1 · classification-rules §2-D ───
// الفرق الوحيد: بترجّع علامة AGREEMENTS_TRUNCATED بدل ما ترمي (رمي واحد كان هيوقّع دفعة المانفيست كلها).
const gidNum = g => Number(String(g).split('/').pop());
const byTimeThenId = (ta, tb, a, b) => String(ta).localeCompare(String(tb)) || (gidNum(a.id) - gidNum(b.id));
function readCycleTypes(order) {
  const truncated = order.agreements?.pageInfo?.hasNextPage === true;
  const productSales = ag => (ag.sales?.nodes || []).filter(x => x.lineType === 'PRODUCT');
  const outgoingQty  = ag => productSales(ag)
    .filter(x => x.actionType === 'ORDER' && x.quantity > 0).reduce((n, x) => n + x.quantity, 0);
  const ags = [...(order.agreements?.nodes || [])].sort((a, b) => byTimeThenId(a.happenedAt, b.happenedAt, a, b));
  const cycles = (order.returns?.nodes || [])
    .filter(r => !['CANCELED', 'DECLINED'].includes(r.status))
    .sort((a, b) => byTimeThenId(a.createdAt, b.createdAt, a, b));
  return cycles.map(r => {
    if (truncated) return { returnId: r.id, createdType: null, finalType: null, flags: ['AGREEMENTS_TRUNCATED'] };
    const i = ags.findIndex(a => a.reason === 'RETURN' && a.return?.id === r.id);
    if (i === -1) return { returnId: r.id, createdType: null, finalType: null, flags: ['NO_AGREEMENT'] };
    const before = new Set(ags.slice(0, i).flatMap(a => productSales(a).map(x => x.lineItem?.id)).filter(Boolean));
    const editQty = ag => productSales(ag)
      .filter(x => x.actionType === 'ORDER' || x.actionType === 'RETURN')
      .filter(x => !(x.quantity < 0 && before.has(x.lineItem?.id)))
      .reduce((n, x) => n + (x.quantity || 0), 0);
    const nextRet = ags.findIndex((a, j) => j > i && a.reason === 'RETURN');
    const edits   = ags.slice(i + 1, nextRet === -1 ? ags.length : nextRet).filter(a => a.reason === 'ORDER_EDIT');
    const created = outgoingQty(ags[i]);
    const net     = created + edits.reduce((n, a) => n + editQty(a), 0);
    const createdType = created > 0 ? 'EXCHANGE' : 'RETURN';
    const finalType   = net     > 0 ? 'EXCHANGE' : 'RETURN';
    const flags = [];
    if (edits.length)              flags.push('EDITED_AFTER_RETURN');
    if (createdType !== finalType) flags.push('TYPE_CONFLICT');
    const afterClose = r.closedAt ? edits.filter(a => a.happenedAt > r.closedAt) : [];
    if (afterClose.length)                   flags.push('EDIT_AFTER_CLOSE');
    if (afterClose.length && nextRet !== -1) flags.push('EDIT_BETWEEN_CYCLES');
    return { returnId: r.id, createdType, finalType, outgoingQty: net, flags };
  });
}
// نوع الأوردر للمانفيست = نوع أحدث دورة غير ملغية. null ⇒ 'unknown' (متخمّنش — Rule 8).
function classifyOrderType(order) {
  const types = readCycleTypes(order);
  const cycleCount = types.length;
  if (!cycleCount) return { orderType: 'normal', flags: [], cycleCount: 0 };
  const cur = types[cycleCount - 1];
  const orderType = cur.finalType === 'EXCHANGE' ? 'exchange' : cur.finalType === 'RETURN' ? 'return' : 'unknown';
  return { orderType, flags: cur.flags, cycleCount };
}

// ─── §BOSTA-BLOCK (v4.12.0) — الأداة مابتلمسش أي أوردر بوسطة (قرار أحمد 03-12-2026) ───
// بوسطة بتتحدّث بالويبهوك/السكانرات مش بالأداة دي. بالمندوب بس: `custom.courier = Bosta` على الأوردر،
// أو الموظف اختار Bosta كمندوب في الطلب. ⛔ الـ zone مابتتفحصش (Cairo+Giza ممكن يتشحن بوسطة فعليًا — zone-routing §3.2).
const isBostaCourier = v => String(v || '').trim().toLowerCase() === 'bosta';
function bostaBlockReason(order, requestedCourier = null) {
  if (isBostaCourier(order?.courier))
    return 'أوردر بوسطة (المندوب Bosta) — الأداة دي مابتحدّثش أوردرات بوسطة، بتتحدّث بالويبهوك/السكانرات. مفيش أي تغيير حصل';
  if (isBostaCourier(requestedCourier))
    return 'المندوب المختار Bosta — الأداة دي مابتحدّثش أوردرات بوسطة. مفيش أي تغيير حصل';
  return null;
}
function isShowroomValue(v) {
  return String(v || '').toLowerCase().replace(/[\s_\-]+/g, '') === 'showroom';
}
// بيرجّع سبب الرفض (نص) أو null لو مؤهل. S1 فقط — أوردر S2 مفتوح مرفوض بسببه.
function showroomIneligibility(order) {
  if (!order) return 'الأوردر غير موجود على Shopify';
  if (order.isCancelled) return 'الأوردر ملغي على Shopify';
  if ((order.s1 || '').trim() !== S1_STATUS.READY)
    return `مسار الشو روم لأوردر S1="Ready" بس — الحالة الحالية "${order.s1 || 'فارغ'}"`;
  if ((order.s2 || '').trim() !== '')
    return `مسار الشو روم لـ S1 بس — الأوردر عليه S2="${order.s2}"`;
  if (!isShowroomValue(order.zone))
    return `المنطقة "${order.zone || 'فارغ'}" — مسار الشو روم لـ Show_Room بس`;
  if (!isShowroomValue(order.courier))
    return `المندوب "${order.courier || 'فارغ'}" — مسار الشو روم لمندوب Showroom بس`;
  return null;
}

// Fulfillment قبل أي كتابة — بيرمي لو الأوردر مش هيبقى Fulfilled (fail-closed).
// idempotent: لو مفيش FO مفتوح والأوردر FULFILLED بالفعل (محاولة سابقة وقعت بعد
// الـ fulfillment) بيتخطّى. غير كده (مثلاً FO على hold) بيرمي بدل ما يكتب حالة كدابة.
async function fulfillBeforeWrite(env, token, order, actions) {
  const open = (order.fulfillmentOrders || []).filter(fo => fo.status === 'OPEN');
  if (open.length) {
    const f = await createFulfillment(env, token, open);   // بيرمي لو شوبيفاي ما أكدتش
    actions.push(`fulfillmentCreate:${f?.id || '—'}(${open.length} FO)`);
    return;
  }
  if (order.fulfillmentStatus === 'FULFILLED') {
    actions.push('fulfillmentCreate:skipped-already-fulfilled');
    return;
  }
  throw new Error(`مفيش fulfillment order مفتوح والأوردر مش Fulfilled (حالة التنفيذ: ${order.fulfillmentStatus || 'غير معروفة'}) — راجعه على شوبيفاي`);
}

// ─── §CORRECTION — تصحيح استثنائي: Delivered → Shipped (v4.10.0) ───
// أوردر اتسجّل Delivered بالغلط. التصحيح **مش انتقال عادي** (مش في TRANSITION_RULES) — مسار
// مستقل بـ `flow:'correction'` والـ Worker هو اللي بيحكم على الأهلية من قراءة جديدة + D1.
// بيكتب: S1=Shipped + package_whereabouts_s1=Courier (+ المندوب لو الموظف اختار غيره).
// ⛔ مابيلمسش: الـ fulfillment (الأوردر لسه Fulfilled) · pickup_date (لسه من الشحن الأول).
const CORRECTION_LABELS = ['Shipped'];
const normName = v => String(v || '').trim().toLowerCase();

function safeJson(t) { try { return JSON.parse(t); } catch { return {}; } }

// أرجل D1 + شوبيفاي اللي الحكم محتاجها. بيرمي لو أي قراءة فشلت (fail-closed — مفيش تخمين).
async function loadCorrectionContext(env, token, orderIds) {
  const ids = orderIds.map(String);
  const ctx = {};
  for (const id of ids) ctx[id] = { lastDelivered: null, lastShipped: null, payBatch: null, openReturns: [], returnsTruncated: false };
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50), ph = chunk.map(() => '?').join(',');
    // ① آخر تسليم/شحن ناجح من الأداة دي (الأحدث الأول)
    const upd = (await env.DB.prepare(`
      SELECT order_id, timestamp, extra FROM logs
      WHERE tool = 'order_status' AND type = 'update' AND order_id IN (${ph})
        AND ${jx('result')} IN ('success','warning')
        AND ${jx('targetLabel')} IN ('Delivered','Shipped')
      ORDER BY timestamp DESC`).bind(...chunk).all()).results || [];
    for (const r of upd) {
      const c = ctx[String(r.order_id)]; if (!c) continue;
      const ex = safeJson(r.extra);
      const row = { timestamp: r.timestamp, courier: ex.courier || null, flow: ex.flow || null };
      if (ex.targetLabel === 'Delivered' && !c.lastDelivered) c.lastDelivered = row;
      else if (ex.targetLabel === 'Shipped' && c.lastDelivered && !c.lastShipped && r.timestamp < c.lastDelivered.timestamp) c.lastShipped = row;
    }
    // ② أي تحصيل/استرداد مسجّل على الأوردر = رفض تام (قرار أحمد 29-11-2026)
    const pay = (await env.DB.prepare(`
      SELECT order_id, ${jx('batchId')} AS batch FROM logs
      WHERE tool = 'cod_payment' AND type IN ('payment','refund') AND order_id IN (${ph})`).bind(...chunk).all()).results || [];
    for (const r of pay) { const c = ctx[String(r.order_id)]; if (c && !c.payBatch) c.payBatch = r.batch || 'بلا رقم جلسة'; }
    // ③ مرتجع مفتوح على شوبيفاي (بلوك خفيف — مش بلوك المرتجعات التقيل)
    const data = await shopifyGQL(env, token, `
      query OpenReturns($ids: [ID!]!) { nodes(ids: $ids) { ... on Order { id returns(first: 10) { pageInfo { hasNextPage } nodes { id status } } } } }
    `, { ids: chunk.map(gid) }, 'openReturns');
    for (const n of (data?.data?.nodes || [])) {
      if (!n?.id) continue;
      const c = ctx[numericId(n.id)];
      if (c) {
        c.openReturns = (n.returns?.nodes || []).filter(r => ['REQUESTED', 'OPEN'].includes(r.status));
        c.returnsTruncated = n.returns?.pageInfo?.hasNextPage === true;   // v4.12.0
      }
    }
  }
  return ctx;
}

// بيرجّع { why, finalCourier, courierAtShip, needsChoice, options, courierChanged }.
// `chosen` = المندوب اللي الموظف اختاره (لو فيه تعارض).
function evaluateCorrection(order, c, chosen) {
  const out = { why: null, choiceOnly: false, finalCourier: order?.courier || null, courierAtShip: null, needsChoice: false, options: [], courierChanged: false };
  const reject = why => { out.why = why; return out; };
  if (!order) return reject('الأوردر غير موجود على Shopify');
  if (order.isCancelled) return reject('الأوردر ملغي على Shopify');
  { const b = bostaBlockReason(order, chosen); if (b) return reject(b); }   // v4.12.0 — قفل بوسطة
  if ((order.s1 || '').trim() !== S1_STATUS.DELIVERED)
    return reject(`الحالة "${order.s1 || 'فارغ'}" — التصحيح لأوردر Delivered بس`);
  if ((order.s2 || '').trim() !== '')
    return reject(`عليه S2="${order.s2}" — فيه دورة استرجاع/استبدال شغّالة وعكس S1 هيكسرها`);
  if (c.returnsTruncated) return reject('عليه أكتر من 10 دورات إرجاع/استبدال — مش هنقدر نتأكد إن مفيش مرتجع مفتوح، راجعه يدويًا');   // v4.12.0 fail-closed
  if (c.openReturns.length) return reject('عليه مرتجع مفتوح على شوبيفاي — عكس S1 هيكسره');
  if (c.payBatch) return reject(`اتحصّل/اتسجّل عليه تحصيل في أداة التحصيل (جلسة ${c.payBatch}) — التصحيح مرفوض`);
  if (!c.lastDelivered) return reject('آخر تسليم مش مسجّل من الأداة دي (غالبًا بوسطة) — مش هينفع نصحّحه من هنا');
  if (c.lastDelivered.flow === 'showroom') return reject('أوردر شو روم (اتسلّم من Ready مباشرة) — تصحيحه لـ Ready مؤجّل لإصدار لاحق');

  const cur = order.courier || null, atShip = c.lastShipped?.courier || null;
  out.courierAtShip = atShip;
  if (cur && atShip && normName(cur) !== normName(atShip)) {
    out.needsChoice = true; out.options = [cur, atShip];
    if (chosen) {
      if (!out.options.includes(chosen)) return reject(`المندوب "${chosen}" مش من الاختيارين (${out.options.join(' / ')})`);
      out.finalCourier = chosen;
    } else { out.choiceOnly = true; return reject(`المندوب اتغيّر وقت التسليم (${atShip} ← ${cur}) — اختار المندوب`); }
  } else if (!cur && atShip) out.finalCourier = atShip;
  out.courierChanged = (out.finalCourier || null) !== cur;
  return out;
}

async function applyCorrection(env, token, order, finalCourier, actions) {
  const warnings = [];
  const mfs = [{ ownerId: order.gid, namespace: MF.S1.namespace, key: MF.S1.key, type: MF.S1.type, value: S1_STATUS.SHIPPED }];
  if (finalCourier && finalCourier !== order.courier)
    mfs.push({ ownerId: order.gid, namespace: MF.COURIER.namespace, key: MF.COURIER.key, type: MF.COURIER.type, value: finalCourier });
  await setMetafields(env, token, mfs);
  actions.push(`metafields:${mfs.map(m => m.key).join('+')}`);
  // best-effort بعد الحالة (Delivered كانت كاتبة Client — الشحنة رجعت مع المندوب)
  let whereOk = false;
  try {
    await setMetafields(env, token, [{ ownerId: order.gid, namespace: WHEREABOUTS_MF.S1.namespace, key: WHEREABOUTS_MF.S1.key,
      type: WHEREABOUTS_MF.S1.type, value: 'Courier' }]);
    actions.push(`metafields:${WHEREABOUTS_MF.S1.key}=Courier`);
    whereOk = true;
  } catch (e) {
    warnings.push(`الحالة اتصحّحت، لكن تحديث موقع الطرد (${WHEREABOUTS_MF.S1.key}) فشل (${e.message}) — راجعه يدويًا`);
  }
  // v4.11.0 — Courier ≠ Office ← شيل in_OFFICE_S1 (بعد نجاح whereabouts بس)
  const tagSync = whereOk
    ? await syncOfficeTag(env, token, order.gid, 'S1', 'Courier')
    : { tag: OFFICE_TAG.S1, op: 'remove', ok: false, skipped: true, attempts: 0, error: 'whereabouts failed' };   // v4.12.0 — الشيل مشروط بنجاح whereabouts
  recordTagResult(tagSync, actions, warnings, whereOk ? 'الحالة وموقع الطرد اتصحّحوا' : 'الحالة اتصحّحت');
  return { warnings, tagSync, whereInfo: { key: WHEREABOUTS_MF.S1.key, value: 'Courier', ok: whereOk } };
}

// بحث أوردرات الشو روم المؤهلة: S1=Ready + zone/courier (القيمتين الممكنتين) — S2 الفاضي
// بيتفلتر هنا (شوبيفاي مابتبحثش على ميتافيلد فاضي). التطبيع بيتعاد بعد الجلب.
async function runShowroomSearch(env, token, since) {
  const vals = ['Show_Room', 'Showroom'];
  const or = key => '(' + vals.map(v => `metafields.custom.${key}:${JSON.stringify(v)}`).join(' OR ') + ')';
  const q = [or('zone'), or('courier'), `metafields.custom.manual_status:"Ready"`, `created_at:>=${since}`].join(' AND ');
  const orders = [];
  let hasNextPage = true, endCursor = null, pageCount = 0;
  while (hasNextPage && pageCount < SEARCH_MAX_PAGES) {
    const data = await shopifyGQL(env, token, `
      query ShowroomOrders($q: String!, $after: String) {
        orders(first: 100, reverse: true, query: $q, after: $after) {
          pageInfo { hasNextPage endCursor }
          edges { node {
            id name cancelledAt
            s1:      metafield(namespace: "custom", key: "manual_status") { value }
            s2:      metafield(namespace: "custom", key: "status_2_r_e")  { value }
            courier: metafield(namespace: "custom", key: "courier")       { value }
            zone:    metafield(namespace: "custom", key: "zone")          { value }
          } }
        } }
    `, { q, after: endCursor }, 'showroomSearch');
    for (const { node } of (data?.data?.orders?.edges || [])) {
      if (!node?.id) continue;
      const o = {
        orderId: numericId(node.id), name: node.name,
        s1: node.s1?.value || null, s2: node.s2?.value || null,
        courier: node.courier?.value || null, zone: node.zone?.value || null,
        isCancelled: !!node.cancelledAt,
      };
      if (!showroomIneligibility(o)) orders.push(o);
    }
    hasNextPage = data?.data?.orders?.pageInfo?.hasNextPage || false;
    endCursor   = data?.data?.orders?.pageInfo?.endCursor   || null;
    pageCount++;
  }
  return { orders, truncated: hasNextPage, pageCount };
}

// ─── §STATUS::runCourierSearch ───
// One paginated search against a single TRANSITION_SOURCES rule.
// `noCourier` (بند 3، v3.2.0): يبحث عن الأوردرات اللي الميتافيلد custom.courier
// فاضي عندها خالص (مفيش أي مندوب مسجَّل) — بيستخدم صيغة النفي في بحث Shopify
// بدل شرط "= اسم مندوب" العادي.
async function runCourierSearch(env, token, courier, rule, since, noCourier = false) {
  const orClause = (key, values) =>
    values.map(v => `metafields.custom.${key}:${JSON.stringify(v)}`).join(' OR ');

  // JSON.stringify بيلفّ بعلامتي تنصيص **ويهرب** الـ `"` و`\` جوّه القيمة —
  // نفس اللي orClause بتعمله. الصياغة اليدوية القديمة كانت بتكسر صيغة بحث
  // شوبيفاي على أي اسم مندوب فيه علامة تنصيص.
  const parts = [noCourier ? `-metafields.custom.courier:*` : `metafields.custom.courier:${JSON.stringify(String(courier))}`];
  if (rule.s1Sources)    parts.push(`(${orClause('manual_status', rule.s1Sources)})`);
  if (rule.s2Sources)    parts.push(`(${orClause('status_2_r_e',  rule.s2Sources)})`);
  if (rule.s1Constraint) parts.push(`(${orClause('manual_status', rule.s1Constraint)})`);
  parts.push(`created_at:>=${since}`);

  // v4.5.0 — نص البحث بيتبعت كـ variable. قبل كده كان بيتضفّر في المستند نفسه
  // ومعاه `.replace(/"/g,'\\"')` اللي بيغطي علامة التنصيص بس — أي `\` في اسم
  // مندوب أو في createdAfter كان بيكسر المستند كله.
  const queryStr = parts.join(' AND ');

  const orders = [];
  let hasNextPage = true, endCursor = null, pageCount = 0;

  while (hasNextPage && pageCount < SEARCH_MAX_PAGES) {
    const data = await shopifyGQL(env, token, `
      query CourierOrders($q: String!, $after: String) {
        orders(first: 100, reverse: true, query: $q, after: $after) {
          pageInfo { hasNextPage endCursor }
          edges { node {
            id name cancelledAt
            s1: metafield(namespace: "custom", key: "manual_status") { value }
            s2: metafield(namespace: "custom", key: "status_2_r_e")  { value }
          } }
        } }
    `, { q: queryStr, after: endCursor }, 'courierSearch');

    for (const { node } of (data?.data?.orders?.edges || [])) {
      if (!node?.id) continue;
      orders.push({
        orderId: numericId(node.id),   // v3.7.0 — كانت id: (اسم غلط)؛ orderId هو المفتاح الموحّد
        name: node.name,
        s1:   node.s1?.value || null,
        s2:   node.s2?.value || null,
        isCancelled: !!node.cancelledAt,
      });
    }

    hasNextPage = data?.data?.orders?.pageInfo?.hasNextPage || false;
    endCursor   = data?.data?.orders?.pageInfo?.endCursor   || null;
    pageCount++;
  }

  return { orders, truncated: hasNextPage, pageCount };
}


// ══════════════════════════════════════════════════════════════════════════
// §HANDLER
// ══════════════════════════════════════════════════════════════════════════

export default {
  async fetch(request, env) {
    // 1. CORS preflight — always first
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: getCORS(request) });

    // 2. WORKER_SECRET — always second
    // 🔴 v4.5.0 — الحارس ده أول حاجة: لو `WORKER_SECRET` غايب (سر اتمسح · نسخة
    // اتعملها Promote من غير الأسرار · Worker شبح)، القالب كان بينتج السلسلة
    // الحرفية "Bearer undefined" — يعني أي طلب معاه الهيدر ده **بيعدّي**.
    // الحالة اللي المفروض تبقى "كل حاجة 401" كانت بتتحول لـ "الحماية اتشالت"،
    // على Worker بيلغي أوردرات ويحرّك مخزون. (ecommoda-constants §6)
    if (typeof env.WORKER_SECRET !== 'string' || !env.WORKER_SECRET.trim())
      return json({ ok: false, error: 'WORKER_SECRET غير مضبوط على الـ Worker — أضِفه من Dashboard → Variables ثم Promote النسخة.', step: 'env' }, 500, request);

    const auth = request.headers.get('Authorization');
    if (!auth || auth !== `Bearer ${env.WORKER_SECRET}`)
      return json({ error: 'Unauthorized' }, 401, request);

    const url    = new URL(request.url);
    const action = url.searchParams.get('action') || '';

    try {

      // ─── §AUTH ──────────────────────────────────────────────────────────

      if (action === 'check_employee') {
        assertEnv(env);   // v4.5.0 — بيتحقق من binding الـ DB (مسار D1 فقط)
        const username = url.searchParams.get('username');
        if (!username) return json({ ok: false, error: 'username مطلوب' }, 400, request);
        const result = await checkEmployee(env.DB, username);
        return json({ ok: true, ...result }, 200, request);
      }

      if (action === 'register_pin') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        const { username, pin } = await request.json().catch(() => ({}));
        if (!username || !pin) return json({ ok: false, error: 'username و pin مطلوبان' }, 400, request);
        await registerPin(env.DB, username, pin);
        return json({ ok: true }, 200, request);
      }

      if (action === 'verify_employee') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        const { username, pin } = await request.json().catch(() => ({}));
        if (!username || !pin) return json({ ok: false, error: 'username و pin مطلوبان' }, 400, request);

        const displayName = await verifyEmployee(env.DB, username, pin);
        if (!displayName) return json({ ok: false, error: 'PIN خطأ أو المستخدم غير موجود' }, 401, request);

        // v3.7.0 (Step 5A ⑦) — الـ PIN اتأكد صح خلاص؛ فشل كتابة سجل الدخول في D1
        // لازم ميحوّلش دخول ناجح فعليًا لخطأ 500 للموظف. logged:false بدل الصمت.
        let logged = true;
        try {
          await writeLog(env.DB, {
            tool: TOOL_NAME, type: 'login', employee: username,
            notes: `دخول: ${displayName}`,
          });
        } catch (e) { logged = false; }
        return json({ ok: true, displayName, logged }, 200, request);
      }

      if (action === 'log_logout') {
        const username = url.searchParams.get('username');
        let logged = true;
        if (username) {
          try {
            await writeLog(env.DB, {
              tool: TOOL_NAME, type: 'logout', employee: username,
              notes: `خروج: ${username.replace(/_/g, ' ')}`,
            });
          } catch (e) { logged = false; }
        }
        return json({ ok: true, logged }, 200, request);
      }

      if (action === 'get_employees') {
        assertEnv(env);   // v4.5.0
        const { results } = await env.DB.prepare(
          'SELECT username, display_name FROM employees WHERE is_active = 1 ORDER BY display_name'
        ).all();
        return json({ ok: true, employees: results }, 200, request);
      }

      // ─── §STATUS ────────────────────────────────────────────────────────

      // §STATUS::config — lets the HTML display version + server time
      if (action === 'get_config') {
        return json({
          ok: true,
          version:    VERSION,
          serverTime: toCairo(new Date().toISOString()),
        }, 200, request);
      }

      // §STATUS::courierValues — choice list from the courier metafield definition
      if (action === 'courier_values') {
        assertEnv(env, 'shopify');
        const token = await getAccessToken(env);

        const data = await shopifyGQL(env, token, `
          { metafieldDefinitions(first: 50, ownerType: ORDER) {
              nodes { namespace key validations { name value } } } }
        `, {}, 'courierValues');
        const defs = data?.data?.metafieldDefinitions?.nodes || [];
        const def  = defs.find(d => d.namespace === 'custom' && d.key === 'courier');
        let values = [];
        const choices = def?.validations?.find(v => v.name === 'choices');
        if (choices?.value) { try { values = JSON.parse(choices.value); } catch {} }
        return json({ ok: true, values }, 200, request);
      }

      // §STATUS::reasonValues — v4.0.0 — choice lists from the cancel/return
      // reason metafield definitions (سبب الإلغاء/الإرجاع، إلزامي في الواجهة).
      // نداء واحد لـ metafieldDefinitions بيرجّع الاتنين مع بعض (نفس شكل
      // courier_values فوق).
      if (action === 'reason_values') {
        assertEnv(env, 'shopify');
        const token   = await getAccessToken(env);
        // v4.5.0 — مصدر واحد مشترك مع التحقق في update_status. لو اتفرّقوا،
        // الواجهة بتعرض قايمة والـ Worker بيتحقق من قايمة تانية.
        const choices = await fetchReasonChoices(env, token);
        return json({
          ok: true,
          cancelReasons: choices.cancel,
          returnReasons: choices.return,
        }, 200, request);
      }

      // §STATUS::resolveOrders — numeric IDs → order names
      if (action === 'resolve_orders') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { orderIds = [] } = await request.json().catch(() => ({}));
        if (!orderIds.length) return json({ ok: false, error: 'orderIds مطلوب' }, 400, request);
        const tooMany = tooManyIds(orderIds);
        if (tooMany) return json({ ok: false, error: tooMany }, 400, request);
        const token = await getAccessToken(env);
        return json({ ok: true, names: await resolveOrderNames(env, token, orderIds) }, 200, request);
      }

      // §STATUS::resolveByName — #XXXXX → numeric ID
      if (action === 'resolve_by_name') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { orderName = '' } = await request.json().catch(() => ({}));
        if (!orderName) return json({ ok: false, error: 'orderName مطلوب' }, 400, request);
        const token  = await getAccessToken(env);
        const result = await resolveOrderByName(env, token, orderName);
        if (!result) return json({ ok: false, notFound: true }, 200, request);
        return json({ ok: true, ...result }, 200, request);
      }

      // §STATUS::orderStatuses — current S1/S2/courier + cancellation state for the table
      if (action === 'order_statuses') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { orderIds = [] } = await request.json().catch(() => ({}));
        if (!orderIds.length) return json({ ok: false, error: 'orderIds مطلوب' }, 400, request);
        const tooManyStates = tooManyIds(orderIds);
        if (tooManyStates) return json({ ok: false, error: tooManyStates }, 400, request);

        const token  = await getAccessToken(env);
        const states = await fetchOrderStates(env, token, orderIds, false);

        const statuses = {};
        for (const [id, o] of Object.entries(states)) {
          statuses[id] = {
            orderId: id,   // v3.7.0 (worker-builder Step 5) — numeric ID جنب البيانات، مش مفتاح الـ dict بس
            name: o.name, s1: o.s1, s2: o.s2, courier: o.courier,
            zone: o.zone,   // v4.9.0 — الواجهة بتحكم بيه على أهلية مسار الشو روم (للعرض بس)
            isCancelled: o.isCancelled,
            fulfillmentStatus: o.fulfillmentStatus,
            // v4.3.0 — الواجهة بتستخدمهم عشان تعرض السبب المسجّل مسبقًا وتشيل
            // الإلزام عن الصف. اسم الحقل هنا هو نفسه في fetchOrderStates —
            // orderInfo[id] في الواجهة spread مباشر من الرد ده.
            cancelReason: o.cancelReason,
            returnReason: o.returnReason,
            // v4.12.0 — قفل بوسطة: سبب الرفض (نص) أو null. الواجهة بتعلّم الصف محظور بيه.
            blocked: bostaBlockReason(o) ? 'bosta' : null,
            blockedWhy: bostaBlockReason(o),
          };
        }
        return json({ ok: true, statuses }, 200, request);
      }

      // §STATUS::orderDetails — customer + COD data for manifest printing
      //
      // 🔴 v4.7.0 — `cod` بقى **موقّع** ومن `totalOutstandingSet` لوحده.
      //    الصيغة القديمة كانت:
      //        Math.abs(outstanding > 0 ? outstanding : current)
      //    والفرع التاني (`current` = currentTotalPriceSet) كان بيشتغل **بس**
      //    لما يكون `outstanding <= 0` — يعني بالظبط الحالات اللي مفيش فيها
      //    تحصيل أصلاً (مدفوع بالكامل) أو اللي فيها **استرداد** للعميل. يعني
      //    الـ fallback ماكانش بيغطّي حالة ناقصة، كان **بيخترع رقم** في كل
      //    أوردر استبدال/استرجاع. مقيس حيًا 16-09-2026:
      //        #54869 عادي     outstanding  2675 · current 2675 → طبع 2675 ✅
      //        #53987 استبدال  outstanding     0 · current 2950 → طبع 2950 ❌ (الصح 0)
      //        #54173 استرجاع  outstanding -2125 · current  150 → طبع  150 ❌ (الصح -2125)
      //        #53648 استرجاع  outstanding -1750 · current   75 → طبع   75 ❌ (الصح -1750)
      //    و`Math.abs` كان بيشيل الإشارة كمان، فحتى لو الفرع الصح اتنفّذ كان
      //    «استرداد ٢١٢٥» هيتطبع «تحصيل ٢١٢٥» — أخطر من الرقم الغلط نفسه.
      //    `totalOutstandingSet` هو **نفس** المصدر اللي cod-payment-center-worker
      //    بيحصّل بيه (`getOrderOutstanding`)، وهو نفسه `totalDue` في فاتورة
      //    order-printer-worker — فالمانفيست بقى متسق مع الورقة والتحصيل.
      //
      // 🔴 و`null` معناها «شوبيفاي ما رجّعتش الرقم» مش «صفر». الصيغة القديمة
      //    (`|| 0`) كانت بتحوّل الغياب لصفر، والصفر في عمود COD بيتقري
      //    «مفيش تحصيل» — نفس عيلة getOrderOutstanding في أداة التحصيل.
      //
      // 🆕 `orderType` — عادي / استبدال / استرجاع (v4.7.0). المصدر: **أحدث
      //    دورة إرجاع غير ملغية** (نفس قاعدة R7 في order-printer-worker:
      //    فلترة CANCELED/DECLINED + ترتيب بـ createdAt مش بترتيب المصفوفة)،
      //    والفاصل بين استبدال واسترجاع هو `exchangeLineItems`.
      //    ⛔ ممنوع الاعتماد على `custom.status_2_r_e`: قيمته بتبقى `Ready`/
      //    `Shipped`/`Returned` وقت رحلة المندوب — يعني التفرقة بين RETURN و
      //    EXCHANGE **مش موجودة فيه أصلاً** في اللحظة اللي المانفيست بيتطبع فيها.
      //    ⛔ وممنوع الاعتماد على `currentSubtotalLineItemsQuantity > 0`:
      //    المرتجع الجزئي (بند راجع وبند متساب) بيدّي نفس الرقم زي الاستبدال.
      if (action === 'order_details') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { orderIds = [] } = await request.json().catch(() => ({}));
        if (!orderIds.length) return json({ ok: false, error: 'orderIds مطلوب' }, 400, request);
        const tooManyDetails = tooManyIds(orderIds);
        if (tooManyDetails) return json({ ok: false, error: tooManyDetails }, 400, request);

        const token   = await getAccessToken(env);
        const details = {};
        let   truncatedReturns = false;

        // §STATUS::orderDetails::chunking — v4.7.0
        // بلوك `returns` بيرفع تكلفة الاستعلام الواحد. ٥٠ أوردر في نداء واحد
        // (سقف MAX_ORDER_IDS) كان بيعدّي سقف تكلفة شوبيفاي فالدفعة كلها بترجع
        // فاشلة — نفس بالظبط اللي حصل مع STATES_CHUNK_RETURNS في v4.5.0.
        for (let i = 0; i < orderIds.length; i += DETAILS_CHUNK) {
          const slice = orderIds.slice(i, i + DETAILS_CHUNK);
          const data  = await shopifyGQL(env, token, `
            query OrderDetails($ids: [ID!]!) { nodes(ids: $ids) {
                ... on Order {
                  id name
                  totalOutstandingSet { shopMoney { amount } }
                  shippingAddress {
                    firstName lastName phone
                    address1 address2 city province
                  }
                  returns(first: 10) {
                    pageInfo { hasNextPage }
                    nodes { id status createdAt closedAt }
                  }
                  agreements(first: 50) {
                    pageInfo { hasNextPage }
                    nodes {
                      id reason happenedAt
                      ... on ReturnAgreement { return { id } }
                      sales(first: 50) { nodes { actionType lineType quantity ... on ProductSale { lineItem { id } } } }
                    }
                  }
                }
              } }
          `, { ids: slice.map(gid) }, 'orderDetails');

          for (const n of (data?.data?.nodes || [])) {
            if (!n?.id) continue;
            const a = n.shippingAddress;

            // v4.12.0 — النوع من دفتر المبيعات (Rule 8 · classification-rules §2-D) مش من exchangeLineItems.
            // أحدث دورة غير ملغية بترتيب (createdAt, id). 'unknown' لو الدورة مالهاش سجل في الدفتر أو الدفتر/الدورات مقصوصين.
            const ct = classifyOrderType(n);
            if (n.returns?.pageInfo?.hasNextPage === true) truncatedReturns = true;

            const rawOutstanding = n.totalOutstandingSet?.shopMoney?.amount;

            details[numericId(n.id)] = {
              orderId:      numericId(n.id),   // v3.7.0 (worker-builder Step 5) — نفس القاعدة
              orderName:    n.name,
              customerName: a ? `${a.firstName || ''} ${a.lastName || ''}`.trim() || null : null,
              phone:        a?.phone || null,
              address:      a ? [a.address1, a.address2, a.city, a.province].filter(Boolean).join('، ') : null,
              // 🔴 موقّع: موجب = المندوب بيحصّل · سالب = المندوب بيدفع للعميل
              //    · صفر = مدفوع بالكامل، مفيش حركة فلوس عند الباب.
              //    · null = شوبيفاي ما رجّعتش الرقم (مش صفر).
              cod: rawOutstanding == null ? null : parseFloat(rawOutstanding).toFixed(2),
              orderType:      ct.orderType,       // 'normal' | 'exchange' | 'return' | 'unknown'
              orderTypeFlags: ct.flags,           // علامات للمراجعة — بتتعلّم، مابتتحرّكش (Rule 13)
              cycleCount:     ct.cycleCount,
            };
          }
        }

        // §STATUS::orderDetails::missing — الـ IDs اللي شوبيفاي ما رجّعتهاش.
        // من غير السطر ده الواجهة بترسم صف بـ«—» و COD صفر وبتضيفه للإجمالي
        // **في صمت** — أوردر بيختفي من المجموع بلا أي إشارة.
        const missing = orderIds.filter(id => !details[String(id)]);

        return json({ ok: true, details, missing, truncatedReturns }, 200, request);
      }

      // §STATUS::searchCourierOrders — orders of ONE courier eligible for a
      // targetLabel. Runs the S1 rule AND (when the label has an S2 sibling)
      // the S2 rule, then merges — so the picker shows both kinds together,
      // exactly like a scanned batch would.
      // noCourier (بند 3، v3.2.0): بدل "مندوب معيّن"، يدوّر على الأوردرات اللي
      // مفيش عليها أي مندوب مسجَّل خالص (custom.courier فاضي).
      if (action === 'search_courier_orders') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { courier = '', noCourier = false, targetLabel = '', createdAfter = '' } =
          await request.json().catch(() => ({}));

        if (!courier && !noCourier) return json({ ok: false, error: 'courier مطلوب' }, 400, request);
        if (isBostaCourier(courier)) return json({ ok: false, error: 'الأداة دي مابتحدّثش أوردرات بوسطة — بتتحدّث بالويبهوك/السكانرات' }, 400, request);   // v4.12.0
        const labelCfg = TARGET_LABELS[targetLabel];
        if (!labelCfg)    return json({ ok: false, error: `targetLabel غير معروف: ${targetLabel}` }, 400, request);

        const s1Rule = TRANSITION_SOURCES[`S1:${targetLabel}`];
        const s2Rule = labelCfg.hasS2 ? TRANSITION_SOURCES[`S2:${targetLabel}`] : null;
        if (!s1Rule && !s2Rule)
          return json({ ok: false, error: `لا توجد قاعدة انتقال لـ ${targetLabel}` }, 400, request);

        // Default window: last 180 days
        const since = createdAfter || (() => {
          const d = new Date(Date.now() - 180 * 86400000);
          return d.toISOString().slice(0, 10);
        })();

        const token = await getAccessToken(env);
        const seen  = new Map();
        let truncated = false, scannedPages = 0;

        if (s1Rule) {
          const r = await runCourierSearch(env, token, courier, s1Rule, since, noCourier);
          r.orders.forEach(o => seen.set(o.orderId, o));
          truncated = truncated || r.truncated;
          scannedPages += r.pageCount;
        }
        if (s2Rule) {
          const r = await runCourierSearch(env, token, courier, s2Rule, since, noCourier);
          r.orders.forEach(o => { if (!seen.has(o.orderId)) seen.set(o.orderId, o); });
          truncated = truncated || r.truncated;
          scannedPages += r.pageCount;
        }

        return json({
          // v4.5.0 — `cap` بترجع من هنا عشان الواجهة **ماتكتبش** الرقم عندها
          // ويتعتّق (نفس قاعدة LOG_EXPORT_MAX — html-builder Standards #30).
          ok: true, orders: [...seen.values()], truncated, scannedPages, since,
          cap: SEARCH_MAX_PAGES * 100,
        }, 200, request);
      }

      // §STATUS::correctionCheck (v4.10.0) — أهلية تصحيح Delivered → Shipped لكل أوردر (قراءة بحتة)
      if (action === 'correction_check') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { orderIds = [] } = await request.json().catch(() => ({}));
        if (!orderIds.length) return json({ ok: false, error: 'orderIds مطلوب' }, 400, request);
        const tooMany = tooManyIds(orderIds);
        if (tooMany) return json({ ok: false, error: tooMany }, 400, request);
        const token  = await getAccessToken(env);
        const states = await fetchOrderStates(env, token, orderIds, false);
        let ctx;
        try { ctx = await loadCorrectionContext(env, token, orderIds); }
        catch (e) { return json({ ok: false, error: `تعذّر فحص أهلية التصحيح: ${e.message}` }, 500, request); }
        const results = {};
        for (const id of orderIds) {
          const ev = evaluateCorrection(states[id], ctx[String(id)], null);
          // الأهلية الفعلية: مفيش سبب رفض غير «محتاج اختيار مندوب» (ده بيتحسم من الواجهة)
          results[id] = {
            eligible: !ev.why || ev.choiceOnly,
            why: ev.choiceOnly ? null : ev.why,
            courier: states[id]?.courier || null, courierAtShip: ev.courierAtShip,
            needsChoice: ev.needsChoice, options: ev.options,
          };
        }
        return json({ ok: true, results }, 200, request);
      }

      // §STATUS::searchShowroomOrders (v4.9.0) — أوردرات الشو روم المؤهلة لمسار
      // Delivered/Returned المباشر. قراءة بحتة.
      if (action === 'search_showroom_orders') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const { createdAfter = '' } = await request.json().catch(() => ({}));
        const since = createdAfter || new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
        const token = await getAccessToken(env);
        const r = await runShowroomSearch(env, token, since);
        return json({ ok: true, orders: r.orders, truncated: r.truncated, scannedPages: r.pageCount,
                      since, cap: SEARCH_MAX_PAGES * 100 }, 200, request);
      }

      // §STATUS::updateStatus — the main write endpoint — v3.3.0 (عطول B/C/٨/٩)
      // Body: { orderIds[], targetLabel, courier?, employee }
      // No specifier from the client anymore — resolveSpecifier() decides
      // S1 vs S2 per order from its own current state.
      //
      // بقت على مرحلتين إلزاميتين:
      //   ١) تنفيذ الأفعال على شوبيفاي لكل أوردر (actions تتملي أول بأول —
      //      عطل B) ثم تحقق مجمّع واحد بعد الدفعة لكل orderCancel (عطل C).
      //   ٢) كتابة D1 بعد ما النتيجة النهائية (success/warning/error) تتحسم —
      //      عشان صف السجل يعكس النتيجة الصح من أول مرة، مش يتكتب "success"
      //      قبل ما نعرف إن الإلغاء اتأكد ولا لأ.
      if (action === 'update_status') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        assertEnv(env, 'shopify');
        const body = await request.json().catch(() => ({}));
        const {
          orderIds = [], targetLabel = '', employee = '', reasons = {},
        } = body;
        const bodyCourier = body.courier || '';
        // v4.9.0 — مسار الشو روم: Delivered/Returned بس، والمندوب بيتاخد من الأوردر نفسه.
        const showroomFlow = body.flow === 'showroom';
        if (showroomFlow && !SHOWROOM_LABELS.includes(targetLabel))
          return json({ ok: false, error: `مسار الشو روم لـ Delivered/Returned بس — مش ${targetLabel}` }, 400, request);

        // v4.10.0 — تصحيح استثنائي Delivered → Shipped (الـ Worker بيحكم على الأهلية)
        const correctionFlow = body.flow === 'correction';
        if (correctionFlow && !CORRECTION_LABELS.includes(targetLabel))
          return json({ ok: false, error: `مسار التصحيح لـ Shipped بس — مش ${targetLabel}` }, 400, request);
        const corrCouriers = (body.couriers && typeof body.couriers === 'object') ? body.couriers : {};

        if (!orderIds.length)  return json({ ok: false, error: 'orderIds مطلوب' }, 400, request);
        const tooManyUpdate = tooManyIds(orderIds);
        if (tooManyUpdate)     return json({ ok: false, error: tooManyUpdate }, 400, request);
        const labelCfg = TARGET_LABELS[targetLabel];
        if (!labelCfg)          return json({ ok: false, error: `targetLabel غير معروف: ${targetLabel}` }, 400, request);
        if (!employee)          return json({ ok: false, error: 'employee مطلوب' }, 400, request);
        if (labelCfg.needsCourier && !bodyCourier && !showroomFlow && !correctionFlow)
          return json({ ok: false, error: 'المندوب مطلوب لهذه الحالة' }, 400, request);

        // "Returned" can resolve to S1 or S2 per order — the S2 path (Returned_S2)
        // restocks via disposeReturns → LOCATION_ID لازم يكون موجود قبل ما نبدأ.
        if (targetLabel === 'Returned') requireLocationId(env);

        const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const token   = await getAccessToken(env);

        // "Returned" can resolve to S1 or S2 per order — fetch the (expensive)
        // returns block for the whole batch defensively; harmless when unused.
        const needsReturns = targetLabel === 'Returned';
        const states = await fetchOrderStates(env, token, orderIds, needsReturns);
        // v4.10.0 — سياق التصحيح (D1 + مرتجعات مفتوحة) **قبل أي كتابة**؛ فشله يوقف الدفعة كلها.
        let corrCtx = null;
        if (correctionFlow) {
          try { corrCtx = await loadCorrectionContext(env, token, orderIds); }
          catch (e) { return json({ ok: false, error: `تعذّر فحص أهلية التصحيح — مفيش أي تغيير حصل: ${e.message}` }, 500, request); }
        }

        // v4.1.0 — سبب الإلغاء/الإرجاع إلزامي بس للأوردرات اللي هتتحل فعليًا
        // لـ S1 (specifier === 'Cancelled' أو 'Returned'). لازم نجيب حالة كل
        // أوردر (فوق) ونحل specifier بتاعه الأول عشان نعرف ده S1 ولا S2
        // (Returned_S2 مش محتاج سبب). أوردر مش موجود على شوبيفاي (order
        // undefined) بيتسيب من غير فحص سبب — هيفشل في المرحلة ١ بسبب
        // "الأوردر غير موجود" مش بسبب السبب. لسه فحص دفعي (الدفعة كلها بترفض
        // 400 لو أي أوردر من اللي هيتحل لـ S1 جاله من غير سبب) — الواجهة
        // بتمنع الإرسال أصلاً لو فيه أوردر ناقصه سبب، الفحص هنا خط دفاع تاني.
        if (targetLabel === 'Cancelled' || targetLabel === 'Returned') {
          // v4.3.0 — السبب المسجّل أصلاً على الأوردر بيعدّي الفحص ده.
          // خدمة العملاء بتكتب custom.cancel_manual_reason / return_manual_reason
          // وقت ما العميل يبلّغ، قبل ما الأوردر يوصل لموظف العمليات خالص. طلب
          // السبب تاني في الحالة دي = إجبار الموظف يخمّن سبب هو مش شايفه.
          // الأوردر بيترفض بس لو مفيش سبب من الواجهة **ولا** على شوبيفاي.
          const missingReason = orderIds.filter(id => {
            const order = states[id];
            if (!order) return false;
            const specifier = resolveSpecifier(targetLabel, order.s1, order.s2);
            const needsReason = specifier === 'Cancelled' || specifier === 'Returned';
            if (!needsReason) return false;
            const picked   = String(reasons?.[id] || '').trim();
            const existing = specifier === 'Cancelled' ? order.cancelReason : order.returnReason;
            return !picked && !existing;
          });
          if (missingReason.length) {
            return json({
              ok: false,
              error: `سبب الإلغاء/الإرجاع مطلوب لكل الأوردرات (S1) — ${missingReason.length} أوردر بدون سبب`,
            }, 400, request);
          }
        }

        // ─── v4.5.0 — قايمة الأسباب الحية، نداء واحد للدفعة كلها ───
        // بتتمرر لـ applyDirect عشان التحقق يحصل **قبل** cancelOrder.
        // فشل الجلب مابيوقفش الشغل (null = مفيش تحقق) — التحقق حماية إضافية
        // مش شرط تشغيل، والـ metafieldsSet لسه بترفض القيمة الغلط بره القايمة.
        let reasonChoices = null;
        if (targetLabel === 'Cancelled' || targetLabel === 'Returned') {
          try { reasonChoices = await fetchReasonChoices(env, token); }
          catch { reasonChoices = null; }
        }

        const results      = [];
        const cancelRecords = []; // §STATUS::verifyCancels — {orderId, gid, startedAt, row}

        // ── المرحلة ١: تنفيذ الأفعال على شوبيفاي ──
        for (const id of orderIds) {
          const order = states[id];
          const reasonForRow = String(reasons?.[id] || '').trim() || null;   // v4.0.0
          const row = {
            orderId: id, orderName: order?.name || null, status: 'error', error: null,
            actions: [], warnings: [], resolvedField: null, resolvedLabel: null,
            s1Before: order?.s1 || null, s2Before: order?.s2 || null,
            reason: reasonForRow,
            // v4.9.0 — مسار الشو روم: المندوب هو القيمة الفعلية على الأوردر (مش نص مكتوب)،
            // عشان extra.courier يطابق custom.courier ويظهر في تسليمات التحصيل.
            courier: (showroomFlow || correctionFlow) ? (order?.courier || null) : (bodyCourier || null),
            // v4.3.0 — 'operator' (الموظف اختار قيمة جديدة) | 'existing' (السبب
            // كان مسجّل على شوبيفاي وما اتغيّرش) | null. بيتحدّد جوه applyDirect
            // بعد ما نعرف الـ specifier المتحل، وبيتكتب في extra.reasonSource.
            reasonSource: null,
          };

          try {
            if (!order) throw new Error('الأوردر غير موجود على Shopify');

            // v4.12.0 — قفل بوسطة: قبل أي حاجة تانية، كل المسارات (عادي · شو روم · تصحيح)، بلا أي كتابة
            { const b = bostaBlockReason(order, (showroomFlow || correctionFlow) ? null : bodyCourier); if (b) throw new Error(b); }

            // Cancelled orders are never touched again
            if (order.isCancelled && targetLabel !== 'Cancelled' && targetLabel !== 'Returned')
              throw new Error('الأوردر ملغي على Shopify');

            // v4.10.0 — التصحيح: مسار مستقل بالكامل (مش في TRANSITION_RULES)
            if (correctionFlow) {
              const ev = evaluateCorrection(order, corrCtx[String(id)], corrCouriers[id] || corrCouriers[String(id)]);
              if (ev.why) throw new Error(ev.why);
              row.resolvedField = 'S1'; row.resolvedLabel = S1_STATUS.SHIPPED;
              row.courierBefore = order.courier || null;
              row.courier = ev.finalCourier; row.courierChanged = ev.courierChanged;
              const { warnings, tagSync, whereInfo } = await applyCorrection(env, token, order, ev.finalCourier, row.actions);
              row.warnings = warnings; row.tagSync = tagSync; row.whereInfo = whereInfo;
              row.mfKeys = ['manual_status', ...(row.courierChanged ? ['courier'] : [])];
              row.status = warnings.length ? 'warning' : 'success';
              results.push(row);
              continue;
            }

            // v4.9.0 — مسار الشو روم: أهلية مخصوصة (Ready → Delivered/Returned) بدل جدول
            // الانتقالات العادي. الأوردر المؤهل S2 عنده فاضي فالـ specifier = targetLabel (S1).
            if (showroomFlow) {
              const why = showroomIneligibility(order);
              if (why) throw new Error(why);
            }
            const specifier = resolveSpecifier(targetLabel, order.s1, order.s2);
            if (!specifier || (!showroomFlow && !isTransitionValid(specifier, order.s1, order.s2)))
              throw new Error(`انتقال غير مسموح: S1="${order.s1 || 'فارغ'}" / S2="${order.s2 || 'فارغ'}" → ${targetLabel}`);

            const spec = SPECIFIERS[specifier];
            row.resolvedField = spec.field;
            row.resolvedLabel = spec.label;
            // v4.12.0 — أكتر من 10 دورات: Returned_S2 بيعتمد على كل الدورات (disposeReturns) فالقايمة الناقصة = رفض fail-closed
            if (specifier === 'Returned_S2' && order.returnsTruncated)
              throw new Error('عليه أكتر من 10 دورات إرجاع/استبدال — الأداة مش هتقدر تسترجع كل القطع، راجعه يدويًا (مفيش أي تغيير حصل)');

            // v4.1.0 — السبب بيتكتب/بيتسجّل بس لو الأوردر ده فعليًا اتحل لـ S1
            // (Cancelled/Returned). Returned_S2 ماعادش بيكتب سبب — نصفّر
            // row.reason هنا عشان سجل D1 (notesParts + extra.reason تحت) يعكس
            // اللي اتكتب فعلاً على شوبيفاي، مش أي قيمة جت من الواجهة بالخطأ.
            if (specifier !== 'Cancelled' && specifier !== 'Returned') row.reason = null;

            const { warnings, cancelStartedAt, cancelJobId, effectiveReason, reasonSource, tagSync, whereInfo } =
              await applyDirect(env, token, order, specifier, row.courier, row.reason, row.actions, reasonChoices, showroomFlow);
            row.warnings = warnings; row.tagSync = tagSync; row.whereInfo = whereInfo;
            row.mfKeys = row.actions.filter(a => a.startsWith('metafields:') && !a.includes('package_whereabouts'))
              .flatMap(a => a.slice('metafields:'.length).split('+'));
            row.status   = warnings.length ? 'warning' : 'success';
            // v4.3.0 — السبب اللي بيتسجّل هو السبب **الفعلي** للأوردر: اللي
            // الموظف اختاره، أو اللي كان مسجّل من خدمة العملاء لو ما اختارش.
            row.reason       = effectiveReason;
            row.reasonSource = reasonSource;

            if (cancelStartedAt) {
              cancelRecords.push({ orderId: id, gid: order.gid, startedAt: cancelStartedAt, jobId: cancelJobId, specifier, row });
            }
          } catch (e) {
            row.status = 'error';
            row.error  = e.message;
          }

          results.push(row);
        }

        // ── المرحلة ١ب: تحقق مجمّع من كل عمليات الإلغاء دفعة واحدة (عطل C) ──
        if (cancelRecords.length) {
          try {
            await verifyCancels(env, token, cancelRecords);
          } catch { /* أفضل مجهود — لو فشل التحقق نفسه، السجلات تفضل verified:false تلقائيًا */ }

          for (const rec of cancelRecords) {
            if (rec.row.status !== 'success' && rec.row.status !== 'warning') continue; // صف فشل أصلاً — سيبه زي ما هو
            if (!rec.cancel?.verified) {
              rec.row.status = 'warning';
              // v4.4.0 — التحذير بيقول **إيه اللي حصل** مش بس "ما اتأكدش":
              // الـ Job خلص ولا لأ، وقعدنا مستنيين قد إيه، وفشل الاستعلام إن وُجد.
              const c = rec.cancel || {};
              const jobTxt = c.jobDone === true ? 'الـ Job خلص' :
                             c.jobDone === false ? 'الـ Job لسه شغال' : 'حالة الـ Job غير معروفة';
              rec.row.warnings.push(
                `لسه ما اتأكدش إن إلغاء الأوردر على شوبيفاي نجح فعلاً — راجعه يدويًا ` +
                `(${jobTxt} · استنينا ${((c.waitedMs || 0) / 1000).toFixed(1)}ث على ${c.attempts || 0} محاولات` +
                `${c.verifyError ? ` · فشل التحقق: ${c.verifyError}` : ''})`
              );
              rec.row.cancelVerify = { jobDone: c.jobDone ?? null, attempts: c.attempts || 0, waitedMs: c.waitedMs || 0 };
            } else if (rec.specifier === 'Returned' && !rec.cancel.restockedUnits) {
              rec.row.status = 'warning';
              rec.row.warnings.push('الإلغاء اتأكد لكن لسه مفيش دليل استرجاع مخزون — راجع الأوردر يدويًا');
            }
          }
        }

        // ── المرحلة ٢: كتابة D1 بعد ما النتيجة النهائية اتحسمت (عطل ٩) ──
        for (const row of results) {
          const spec = row.resolvedField ? { field: row.resolvedField, label: row.resolvedLabel } : null;
          const notesParts = [];
          // v4.3.0 — السبب اللي جه جاهز من خدمة العملاء بيتوسم في نص السجل نفسه،
          // عشان اللي بيقرأ تاب السجل يفرّق من غير ما يفتح extra.
          const reasonNote = row.reason
            ? ` · سبب: ${row.reason}${row.reasonSource === 'existing' ? ' (مسجّل مسبقًا)' : ''}`
            : '';
          if (row.status === 'success') {
            notesParts.push(`${showroomFlow ? '🏬 ' : ''}${correctionFlow ? '↩️ تصحيح Delivered ← ' : ''}${spec.field}=${spec.label}${row.courier ? ` · ${row.courier}` : ''}${reasonNote}`);
          } else if (row.status === 'warning') {
            notesParts.push(`⚠ تم جزئيًا: ${spec.field}=${spec.label}${row.courier ? ` · ${row.courier}` : ''}${reasonNote}`);
            notesParts.push(row.warnings.join(' | '));
          } else {
            notesParts.push(`فشل: ${row.error}`);
            if (row.actions.length) notesParts.push(`(تم فعليًا: ${row.actions.join(', ')})`);
          }

          let logged = true, logError = null;
          try {
            await writeLog(env.DB, {
              tool:       TOOL_NAME,
              type:       'update',
              employee,
              orderId:    row.orderId,
              orderName:  row.orderName,
              valueBefore: spec ? (spec.field === 'S1' ? row.s1Before : row.s2Before) : null,
              valueAfter:  row.status !== 'error' ? spec?.label ?? null : null,
              notes: notesParts.filter(Boolean).join(' — '),
              // ─── §CONTRACT::extra — ⚠️ عقد مقروء من أداة تانية ───
              // cod-payment-center-worker (أداة مالية) بيقرا الصفوف دي من D1
              // مباشرة ويعتمد حرفيًا على: result · courier · targetLabel
              // (مع fallback على specifier). تغيير اسم أي مفتاح من دول، أو
              // إيقاف كتابته، أو تغيير قيمه = **فشل صامت** في أداة التحصيل
              // (ليستة فاضية من غير خطأ، والموظف ما بيحصّلش). عدّل §TODAY-IMPORT
              // هناك في نفس التسليم. راجع بلوك الرأس أعلى الملف.
              extra: {
                batchId, targetLabel,
                field: spec?.field || null, statusLabel: spec?.label || null,
                courier: row.courier || null, writeMode: 'direct',
                // v4.9.0 — مفتاح **مضاف**: مسار الشو روم (بدون Shipped). مفيش مفتاح قديم اتغيّر.
                ...(showroomFlow ? { flow: 'showroom' } : {}),
                // v4.10.0 — مفتاح **مضاف**: تصحيح Delivered → Shipped. cod-payment-center بيقراه
                // (§TODAY-IMPORT · NOT EXISTS) عشان يشيل الأوردر من «تسليمات اليوم».
                ...(correctionFlow ? { flow: 'correction', correctionOf: 'Delivered',
                                       courierBefore: row.courierBefore ?? null, courierChanged: !!row.courierChanged } : {}),
                result: row.status, error: row.error, warnings: row.warnings,
                actions: row.actions,
                s1Before: row.s1Before, s2Before: row.s2Before,
                reason: row.reason || null,   // v4.0.0 — سبب الإلغاء/الإرجاع
                // v4.3.0 — مصدر السبب: 'operator' = موظف العمليات اختاره من
                // الأداة · 'existing' = كان مسجّل على شوبيفاي (خدمة العملاء)
                // والأداة ما كتبتش فوقه · null = مفيش سبب على الأوردر ده.
                reasonSource: row.reasonSource || null,
                // v4.4.0 — تشخيص انتظار الـ Job لما الإلغاء ما اتأكدش. بيتكتب
                // بس على الصفوف اللي فعلاً وقعت في الحالة دي (مفتاح جديد
                // **مضاف**، مفيش مفتاح قديم اتغيّر — العقد مع
                // cod-payment-center-worker سليم بالكامل).
                ...(row.cancelVerify ? { cancelVerify: row.cancelVerify } : {}),
                // v4.11.0 — مفاتيح **مضافة**: تاج «في المكتب». tagAdded (Office) أو tagRemoved (غير Office)
                // = true/false حسب نجاح الشوبيفاي بعد المحاولات. (v4.12.0: شيل التاج بيتخطّى لو whereabouts فشلت — tagSkipped:true)
                ...(row.tagSync ? { tag: row.tagSync.tag, [row.tagSync.op === 'add' ? 'tagAdded' : 'tagRemoved']: row.tagSync.ok,
                                    ...(row.tagSync.ok ? {} : { tagError: row.tagSync.error, tagAttempts: row.tagSync.attempts }),
                                    // v4.12.0 — الشيل اتخطّى لأن whereabouts فشلت (التاج فضل عشان العهدة لسه Office)
                                    ...(row.tagSync.skipped ? { tagSkipped: true } : {}) } : {}),
              },
            });
          } catch (e) {
            logged = false; logError = e.message;
          }
          row.logged = logged;
          if (!logged) row.logError = logError;

          // v4.12.0 — السجل المشترك tool='metafields_change' (خطوة تأمين إضافية بدل الاعتماد على Shopify Flow وحده).
          // best-effort: فشله مايغيّرش نتيجة الأوردر. صف لكل ميتافيلد اتكتب فعلاً. ⚠️ الـ Flow بيكتب صف تاني لنفس التغيير.
          if (row.status !== 'error' && spec) {
            try { row.sharedLogged = await writeSharedMetafieldLogs(env.DB, { row, spec, employee, batchId, flow: correctionFlow ? 'correction' : (showroomFlow ? 'showroom' : null) }); }
            catch (e) { row.sharedLogged = false; row.sharedLogError = e.message; }
          }
        }

        const success = results.filter(r => r.status === 'success').length;
        const warning = results.filter(r => r.status === 'warning').length;
        return json({
          ok: true, batchId,
          total: results.length, success, warning, errors: results.length - success - warning,
          results,
        }, 200, request);
      }

      // §STATUS::diag — فحص ذاتي بدون أي كتابة (عطل F) — ممنوع يرجّع قيمة أي سر
      if (action === 'diag') {
        const envKeys = Object.keys(env).sort().map(k => ({
          name:    JSON.stringify(k),   // الـ quotes بتكشف أي مسافة مخفية في الاسم
          nameLen: k.length,
          valLen:  typeof env[k] === 'string' ? env[k].length : null,
        }));

        let d1Ok = false, d1Error = null;
        try { await env.DB.prepare('SELECT 1').first(); d1Ok = true; }
        catch (e) { d1Error = e.message; }

        let shopifyAuth = { ok: false, error: null, scopes: [] };
        let token = null, throttle = null, appRows = null;
        try {
          token = await getAccessToken(env);
          const data = await shopifyGQL(env, token, `{ currentAppInstallation { accessScopes { handle } } }`, {}, 'diag:scopes');
          shopifyAuth.ok = true;
          shopifyAuth.scopes = (data?.data?.currentAppInstallation?.accessScopes || []).map(s => s.handle);
          // v4.5.0 — حالة سقف التكلفة. من غيرها الاقتراب من السقف مابيبانش غير
          // بانفجار دفعة كاملة (شوف STATES_CHUNK_RETURNS).
          throttle = data?.extensions?.cost?.throttleStatus || null;
          // v4.14.0 — سطرين إلزاميين (worker-builder v4.6.0 · Step 5A ⑨): اسم الـ Custom App، والإصدار
          // المطلوب ↔ الفعلي من هيدر X-Shopify-API-Version. نفس ثابت API_VERSION. الدالة مابترميش.
          appRows = await diagShopifyApp(env, token, API_VERSION);
        } catch (e) { shopifyAuth.error = e.message; }

        let locationCheck = { present: !!env.LOCATION_ID, resolvesOk: false, name: null, error: null };
        if (env.LOCATION_ID && token) {
          try {
            const data = await shopifyGQL(env, token, `{ location(id: "gid://shopify/Location/${env.LOCATION_ID}") { id name } }`, {}, 'diag:location');
            locationCheck.resolvesOk = !!data?.data?.location?.id;
            locationCheck.name = data?.data?.location?.name || null;
          } catch (e) { locationCheck.error = e.message; }
        }

        const allOk = d1Ok && shopifyAuth.ok && (!env.LOCATION_ID || locationCheck.resolvesOk);

        // ─── v4.5.0 — `checks` بالشكل الموحّد (worker-builder v2.1.0) ───
        // مصفوفة [{ ok, label, detail }] بـ `ok` **صريحة** — الشكل القديم
        // (مفاتيح top-level) كان بيخلّي أي مستهلك يخمّن. ده "أول تعديل مقصود"
        // اللي CLAUDE.md كان مستني عشان يوحّد الشكل.
        // ⚠️ المفاتيح القديمة (d1 · shopifyAuth · locationCheck) **باقية زي ما
        // هي** فترة انتقالية: أي واجهة متكاشة في متصفح موظف لسه بتقراها،
        // وشيلها دلوقتي = شاشة فحص فاضية من غير أي رسالة.
        const checks = [
          { ok: d1Ok, label: 'D1 (قاعدة السجلات)', detail: d1Error || 'متصلة' },
          { ok: shopifyAuth.ok, label: 'اتصال شوبيفاي + صلاحيات التطبيق',
            detail: shopifyAuth.ok ? (shopifyAuth.scopes || []).join(', ') : (shopifyAuth.error || '') },
          { ok: !!env.LOCATION_ID && locationCheck.resolvesOk, label: 'LOCATION_ID بيتحل لموقع حقيقي',
            detail: !env.LOCATION_ID ? 'غير معرَّف' : (locationCheck.resolvesOk ? locationCheck.name : (locationCheck.error || '')) },
          { ok: typeof env.WORKER_SECRET === 'string' && !!env.WORKER_SECRET.trim(),
            label: 'WORKER_SECRET مضبوط', detail: 'الطول فقط — القيمة عمرها ما بترجع' },
          { ok: true, label: 'توقيت القاهرة (محسوب)',
            detail: `${toCairo(new Date().toISOString())} · إزاحة ${cairoOffsetMinutes(new Date()) / 60}س` },
          // v4.14.0 — بتتضاف **في آخر المصفوفة** بس (الشكل ما اتغيّرش). من غير OAuth مفيش توكن فمفيش السطرين دول —
          // فشل OAuth ظاهر أصلاً في سطر «اتصال شوبيفاي» فوق.
          ...(appRows || []),
          // ⑮ معلومة مش فحص → من غير `ok` (ℹ️ في diagRows بتاعة الهب)
          { label: 'رصيد استعلامات شوبيفاي (throttleStatus)',
            detail: _lastThrottle
              ? `currentlyAvailable=${_lastThrottle.currentlyAvailable} / ${_lastThrottle.maximumAvailable} · restoreRate=${_lastThrottle.restoreRate}/s`
              : 'لسه مفيش استعلام في الاستدعاء ده' },
          { label: 'تكلفة آخر استعلام (actualQueryCost)',
            detail: _lastQueryCost
              ? `${_lastQueryCost.op}: requested=${_lastQueryCost.requested ?? '—'} · actual=${_lastQueryCost.actual ?? '—'}`
              : 'لسه مفيش استعلام في الاستدعاء ده' },
        ];

        return json({
          ok: true, allOk, version: VERSION,
          origin: request.headers.get('Origin') || null,
          allowedOrigins: ALLOWED_ORIGINS,
          envKeys,
          checks,                                    // v4.5.0 — الشكل الموحّد
          d1: { ok: d1Ok, error: d1Error },          // ⚠️ توافق خلفي — متشالش
          shopifyAuth, locationCheck,                // ⚠️ توافق خلفي — متشالش
          throttle,
        }, 200, request);
      }

      // ─── §LOG-ENDPOINTS ─────────────────────────────────────────────────
      // status/courier/dateFrom/dateTo added 16-08-2026 alongside employee
      // (now accepts a comma-separated list too — multi-select filters).

      if (action === 'get_logs') {
        assertEnv(env);   // v4.5.0
        const f      = { tool: TOOL_NAME, ...readLogFilters(url) };
        const sortKey = url.searchParams.get('sortKey') || null;   // v3.7.0 — data-table-standard § 8
        const sortDir = url.searchParams.get('sortDir') || null;
        // v4.5.0 — حارس NaN: `?offset=abc` كان بيمرّر NaN للـ SQL ويرجّع خطأ
        // D1 خام في وش الموظف بدل صفحة فاضية.
        const limit    = intParam(url.searchParams.get('limit'),  100, 1, 100);
        const offset   = intParam(url.searchParams.get('offset'), 0,   0, Number.MAX_SAFE_INTEGER);
        const entries  = await getLogs(env.DB, { ...f, sortKey, sortDir, limit, offset });
        // v4.5.0 — الحجم الكامل لكل دفعة ظاهرة في الصفحة، عشان الواجهة تكشف
        // الدفعة المقسومة على صفحتين بدل ما تعرضها كمجموعتين ناقصتين بصمت.
        // v4.8.0 — ومعاه عدّادات الدفعة الكاملة (batchStats).
        let batchStats = {}, batchSizes = {};
        try {
          batchStats = await getBatchStats(env.DB, TOOL_NAME, entries);
          for (const [k, v] of Object.entries(batchStats)) batchSizes[k] = v.n;   // توافق خلفي
        } catch { batchStats = {}; batchSizes = {}; }
        return json({ ok: true, entries, batchSizes, batchStats }, 200, request);
      }

      if (action === 'get_logs_count') {
        assertEnv(env);   // v4.5.0
        const total = await getLogsCount(env.DB, { tool: TOOL_NAME, ...readLogFilters(url) });
        return json({ ok: true, total }, 200, request);
      }

      if (action === 'get_logs_export') {
        assertEnv(env);   // v4.5.0
        // ⚠️ العدّ بيتنادى **بالتوازي وبنفس الفلاتر بالظبط** — من غيره الواجهة
        // مش هتعرف إن الملف اتقص وهتقول "تم التصدير ✓" على ملف ناقص.
        // (worker-builder v2.0.0 🔴 · html-builder Standards #30)
        const filters  = { tool: TOOL_NAME, ...readLogFilters(url) };
        const [entries, total] = await Promise.all([
          getLogsExport(env.DB, filters),
          getLogsCount(env.DB, filters),
        ]);
        return json({
          ok: true, entries,
          cap: LOG_EXPORT_MAX,
          total,
          truncated: total > LOG_EXPORT_MAX,
        }, 200, request);
      }

      // v4.8.0 — اقتراحات رقم الأوردر (آخر 10 + العدد الكلي) · قراءة بحتة
      if (action === 'get_log_suggest') {
        assertEnv(env);
        const r = await getLogSuggest(env.DB, TOOL_NAME, url.searchParams.get('q'), url.searchParams.get('exclude'));
        return json({ ok: true, ...r }, 200, request);
      }

      // v4.8.0 — قيم عدّاد ✓/⚠/✗ (field = ok | warn | err) · قراءة بحتة
      if (action === 'get_log_num_values') {
        assertEnv(env);
        const field = url.searchParams.get('field');
        if (!NUM_FIELDS.includes(field)) return json({ ok: false, error: 'field لازم يكون ok أو warn أو err' }, 400, request);
        return json({ ok: true, values: await getLogNumValues(env.DB, TOOL_NAME, field) }, 200, request);
      }

      return json({ ok: false, error: `action غير معروف: ${action}` }, 404, request);

    } catch (e) {
      return json({ ok: false, error: e.message }, 500, request);
    }
  },
};
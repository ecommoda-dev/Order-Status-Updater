# تحديثات مطلوبة على مهارة `ecommoda-order-lifecycle` (v1.14.0 ← v1.15.0 مقترح)

**المصدر:** مراجعة توافق `Order-Status-Updater` v4.11.0 مع المهارة v1.14.0 + تنفيذ v4.12.0 (جلسة 03-12-2026، أحمد).
**الحالة:** مقترحات للتنفيذ في جلسة المهارة — الأداة (الكود) اتعدّلت فعلاً، والمطلوب هنا تعديل المهارة عشان تطابق الواقع.
كل بند: **اللي لازم يتغيّر** · **المكان في المهارة** · **الدليل** · **تصنيف** (🔴 كاسر · 🟡 مُستحسن · ⚪ تحريري).

---

## 1) 🔴 Rule 4 + `state-machines.md` §1.4 + `known-gaps.md` — استثناء ثانٍ على `Delivered`: تصحيح Delivered ← Shipped من الأداة

**الوضع الحالي في المهارة:** استثناء واحد فقط — تراجع التسليم الوهمي من `Bosta-Webhook-Status-Receiver`، و«أي أداة تانية لازم تفضل رافضة `Delivered → Shipped`».

**الواقع:** `Order-Status-Updater` **v4.10.0** (طلب أحمد 29-11-2026) فيها مسار «⚠️ تصحيح» (`update_status` + `flow:'correction'`, لـ `Shipped` فقط) بيرجّع أوردر اتسجّل `Delivered` **بالغلط** إلى `Shipped`.

**المطلوب في المهارة:** تسجيل استثناء تاني معتمد (قرار أحمد 29-11-2026) بالشروط الحرفية (كلها بيحكم عليها الـ Worker، fail-closed):

| الشرط | القيمة |
|---|---|
| الأوردر | `S1 = Delivered` · `S2` فاضي · مش ملغي |
| مرتجع | مفيش مرتجع `REQUESTED`/`OPEN` على شوبيفاي (ولو الدورات > 10 = رفض) |
| تحصيل | **مفيش أي صف `cod_payment` (`payment`/`refund`) على الأوردر — رفض تام** (بلا نافذة زمنية) |
| مصدر Delivered | آخر `Delivered` ناجح من `order_status` نفسها (غير كده = بوسطة/ويبهوك → مرفوض) |
| شو روم | مرفوض (`flow='showroom'`؛ تصحيحه لـ Ready مؤجّل) |
| بوسطة | مرفوض (المندوب Bosta — v4.12.0) |
| الصلاحية | لكل الموظفين |

**اللي بيكتبه:** `manual_status = Shipped` + `package_whereabouts_s1 = Courier` (+ شيل `in_OFFICE_S1` بعد نجاح الموقع) + `custom.courier` لو الموظف اختار مندوب مختلف. **مابيلمسش** fulfillment ولا `pickup_date`.

**أثره على الـ KPI (لازم يتكتب):**
- أي KPI «اتسلّم» ياخد **آخر قيمة S1 للأوردر** مش أول صف `Delivered` (نفس قاعدة استثناء الويبهوك).
- صف D1 بتاع التصحيح: `tool='order_status'` · `targetLabel='Shipped'` · `extra.flow='correction'` · `correctionOf='Delivered'`. ⚠️ أي قارئ بيعدّ «شحنات» من `order_status` لازم يفرّق بـ `extra.flow`.
- `cod-payment-center` بيستبعد من «تسليمات اليوم» أي أوردر ليه صف `flow='correction'` أحدث من `Delivered` (`§TODAY-IMPORT`).
- يتحدّث وصف «الاستثناء الوحيد» في Rule 4 و§1.4 و`known-gaps` لـ «استثناءان معتمدان».

**دليل:** `Order-Status-Updater` CLAUDE.md (قسم v4.10.0) · `correction-check.mjs` (33 بند).

---

## 2) 🟡 `state-machines.md` §1.4 — انتقال الشو روم: `Ready → Delivered` و`Ready → Returned` مباشرة

**الوضع في المهارة:** جدول S1: `Ready → Shipped · Confirmed + Edit · Pending Edit · Cancelled` بس.

**الواقع:** `Order-Status-Updater` **v4.9.0** (طلب أحمد 25-11-2026) — أوردر `Ready` (S1 فقط) بـ `custom.zone = Show_Room` **و** `custom.courier = Showroom` (تطبيع بلا حروف كبيرة/`_`) بيروح مباشرة `Delivered` أو `Returned` من غير `Shipped` (العميل بيعاين في الشو روم وبعدين بيستلم أو بيرفض).

**المطلوب:** صف استثناء في §1.4 + ملاحظة في §1.2:
- الشروط: `S1 = Ready` · `S2` فاضي · zone **و** courier شو روم · مش ملغي.
- **الـ Fulfillment قبل أي كتابة وfail-closed** (على عكس `Shipped` العادي): FO مفتوح ← `fulfillmentCreate`؛ مفيش FO مفتوح والأوردر `FULFILLED` ← تخطّي (إعادة محاولة آمنة)؛ غير كده ← رفض بلا تغيير.
- `Returned`: fulfillment ← `orderCancel(restock)` ← الحالة (متوافق مع §1.2: بعد الـ Fulfilled الحالة النهائية `Returned` مش `Cancelled`).
- `pickup_date` **ماتكتبش**. `package_whereabouts`: `Delivered → Client` · `Returned → Office` (قناة الشو روم = مناديب/شو روم، فـ `Office` مسموح).
- D1: `extra.flow='showroom'`.

---

## 3) 🔴 Rule 17 + `package-whereabouts.md` §2 / §5 / §6 — أداة الحالة بقت متوافقة مع نطاق القنوات (قفل بوسطة)

**الوضع في المهارة:** §5 بيقول `Order-Status-Updater` بتكتب من الحالة «على كل قناة» (approximation) و§6.1 بتقول `Office` ممنوع على طرد بوسطة.

**الواقع (v4.12.0، قرار أحمد 03-12-2026):** الأداة **مابتلمسش أي أوردر بوسطة نهائيًا** — لا الحالة ولا العهدة ولا التاج ولا المندوب. المعيار **`custom.courier = Bosta`** (أو مندوب مختار Bosta في الطلب) — **بالمندوب فقط، والـ zone مابتتفحصش** (متوافق مع `zone-routing.md` §3.2: `Cairo+Giza` ممكن يتشحن بوسطة فعليًا). `order_statuses` بيرجّع `blocked:'bosta'`، و`search_courier_orders` بمندوب Bosta = 400.

**المطلوب:**
- §5 (جدول الكتّاب): صف `Order-Status-Updater` يتعدّل: «**أوردرات غير-بوسطة بس**؛ `Ready`/`Returned`/`Cancelled` → `Office` · `Shipped` → `Courier` · `Delivered` → `Client`» — وتتشال عبارة «على كل قناة / بغض النظر» والتحذير المصاحب. الفجوة (Office على طرد بوسطة) اتقفلت في الكود.
- `Delivered → Client` (v4.9.1، كان بيمسح الحقل 766 مرة): **اتصلّحت** → `known-gaps.md` G-17 بند «Order-Status-Updater بتمسح» يتقفل (باقي G-17 زي ما هو).
- ⚠️ لسه موجود: `Cancelled → Office` دايمًا حتى لو الأوردر اتلغى قبل التغليف (تبسيط متعمّد، قرار أحمد 15-09-2026) — يفضل مكتوب كتقريب.
- ⚪ `Ready`/`Ready_S2` **مابقاش بيمسح `custom.courier`** (v4.11.0) — لو أي مكان في المهارة بيفترض إن Ready بيفضّي المندوب.

---

## 4) 🔴 `package-whereabouts.md` §8 — تسجيل `Order-Status-Updater` كاتب تاج ثالث + تفصيلتين

**الوضع:** §8.1 بيذكر أداتين، وحاشية في §5 بتقول «not yet confirmed as a tag writer».

**الواقع:** `Order-Status-Updater` v4.11.0+ كاتب تاج مؤكَّد على كل مساراتها (عادي · شو روم · تصحيح):
`Office` → `tagsAdd` · أي قيمة تانية (`Courier`/`Client`) → `tagsRemove` — لتاج **ماكينة الأوردر بس** (`in_OFFICE_S1`/`_S2`)، محاولتين (`TAG_ATTEMPTS = 2`).

**المطلوب:**
1. إضافة الأداة لـ §8.1 وشيل الحاشية «غير مؤكد» من §5.
2. **توضيح ترتيب العملية (§8.2) باتجاهين** — الكود بيطبّقهم (v4.12.0):
   - **الشيل مشروط بنجاح كتابة الميتافيلد.** فشل `whereabouts` ⇒ التاج **يفضل** (العهدة لسه `Office`)، والصف بيتسجّل `tagRemoved:false` + `tagSkipped:true` + warning. (الاتجاه الخطر في §8.6.)
   - **الإضافة بتتحاول حتى لو كتابة الميتافيلد فشلت** (طلب أحمد): تاج زيادة = الاتجاه الآمن والمعلن (`mismatches`). ⚠️ ده **استثناء من نص §8.2** «التاج بعد نجاح الميتافيلد» — إما يتكتب كاستثناء مقصود للإضافة أو المهارة تقرر الصرامة.
3. **أسماء مفاتيح D1 الفعلية في الأداة** (مابتطابقش `extra.officeTag.*` اللي المهارة/constants §7 بتذكره — حاليًا مكتوب `officeTag: { tag, added, attempts }` عند `Package-Transfer-To-Office`):
   `extra.tag` · `extra.tagAdded` (add) أو `extra.tagRemoved` (remove) · `extra.tagError` · `extra.tagAttempts` · `extra.tagSkipped`.
   **المطلوب:** قرار — يتوحّد الشكل (الأداة تتحوّل لـ `officeTag:{…}` في إصدار قادم، أو constants §7 يسجّل الشكلين). ⚠️ مفاتيح الأداة الحالية مقروءة من `cod-payment-center`؟ لأ — العقد العابر بيقرا `result · courier · targetLabel · specifier` بس، فتغييرها آمن لو اتقرر.

---

## 5) 🟡 Rule 9 — السجل المشترك `metafields_change` بيكتبه Shopify Flow كمان، والأداة بقت بتكتب فيه

**قياس 03-12-2026 (قراءة D1):** من 01-11 لحد 03-12: `metafields_change/update` = 36,706 صف **بلا `sourceTool`** (كلها من Shopify Flow: `extra = {metafieldKey,newValue,flowTimestamp,workerTimestamp}` و`employee` فاضي) + صفوف الأدوات (`bosta_orders_shipped_scanner` 1,983 · `package_transfer_to_office` 1,966 · `package_transfer_to_warehouse` 955 · `bosta_orders_returned_scanner` 915 · `order_item_remover` 86 · `bosta_exchange_export` 42).
وكمان: **321 من 321** عملية `order_status/update` ناجحة (من 01-12) لها صف Flow مطابق في ±دقيقتين.

**يعني:** Rule 9 («`metafields_change` = شغل الكتّاب الستة») ناقصة — الـ Flow بيلتقط **أي** تغيير ميتافيلد، بما فيه تغييرات `Order-Status-Updater`.

**قرار أحمد (03-12-2026):** الأداة تكتب بنفسها في `metafields_change` (خطوة تأمين، مش اعتماد على الـ Flow وحده). v4.12.0: صف `type='update'` لكل ميتافيلد اتكتب فعلاً (`manual_status`/`status_2_r_e` · `courier` لو اتغيّر · `package_whereabouts_sN` لو نجحت) بـ `extra = { sourceTool:'order_status', metafieldKey, newValue, batchId, result, [flow], workerTimestamp }` و`employee` = الموظف.

**المطلوب في المهارة:**
- Rule 9 + `ecommoda-constants` §7: تسجيل `order_status` كمصدر (`sourceTool`) لـ `metafields_change`، وتوضيح إن الـ Flow بيكتب صف تاني لنفس التغيير.
- ⚠️ **قاعدة dedupe لأي استعلام مدد/عدّ انتقالات:** إما `WHERE json_extract(extra,'$.sourceTool') IS NULL` (الـ Flow بس — شامل بس بلا موظف) أو dedupe على `(order_id, metafieldKey, newValue, دقيقة)`. بدون كده الأوردرات اللي اتغيّرت من الأداة بتتعدّ مرتين.
- G-9 (مين كتب: Flow ولا موظف؟) يتحدّث: صفوف `sourceTool='order_status'` بتحدد الموظف فعلاً.

---

## 6) 🔴 Rule 8 + `classification-rules.md` §2-D — الأداة بقت مستهلك لـ `readCycleTypes()`

**الوضع:** كانت `orderType` في `order_details` (عمود «نوع الأوردر» في مانفيست المندوب) بتتحسب `exchangeLineItems` غير فاضية ⇒ استبدال وإلا استرجاع — وده بالظبط اللي Rule 8 ماتعتبرهوش مصدر.

**الواقع (v4.12.0):** نسخة بالحرف من `readCycleTypes()` v1.11.1 (`ProductSale { lineItem { id } }` · `agreements(first:50)` · الترتيب `(createdAt, id)` · فلترة `CANCELED/DECLINED`) — فرق وحيد: بدل ما **ترمي** على `hasNextPage` (كانت هتوقّع دفعة المانفيست كلها) بترجّع نوع `unknown` + علم `AGREEMENTS_TRUNCATED`. الناتج: `orderType ∈ normal · exchange · return · unknown` + `orderTypeFlags` (`TYPE_CONFLICT` · `EDITED_AFTER_RETURN` · `EDIT_AFTER_CLOSE` · `EDIT_BETWEEN_CYCLES` · `NO_AGREEMENT` · `AGREEMENTS_TRUNCATED`) + `cycleCount`. الأوردر بلا سجل في الدفتر (`REQUESTED`…) = `unknown` مش `return`.

**المطلوب في المهارة:**
- إضافة `Order-Status-Updater` لقائمة المستهلكين/النسخ في §2-D (نسخة مذكورة في `known-gaps.md` G-16/G-18 كـ «نسخ منشورة من `readCycleTypes`»).
- 🟡 **توصية للدالة الأصلية:** نسخة «non-throwing» (`truncated` ⇒ علم بدل رمي) للاستعمال داخل دفعات — الرمي بيوقّع الدفعة كلها وبيخبّي باقي الأوردرات.
- **حد التكلفة اتطبّق:** `DETAILS_CHUNK` نزل من 10 لـ **8** (10 أوردرات بـ returns + agreements = 1022 > سقف 1000 — نفس رقم الجدول في §2-D).
- ⚠️ `S2_STALE` مش بيتحسب في الأداة (المانفيست مالوش علاقة بـ S2) — مقصود.
- العمود في المانفيست بقى فيه «غير محدد» وتنبيه `TYPE_CONFLICT` فوق الورقة (واجهة المركز v2.25.0).

---

## 7) 🟡 Rule 7 / Rule 15 — نمط fail-closed على `returns(first: 10)` المقصوصة

**الوضع:** المهارة (Rule 18 · §2.4 · `readCycleTypes` query) بتستعمل `returns(first: 10)` بدون ما تقول إيه يحصل لو أوردر عنده أكتر من 10 دورات (الدورات بعد العاشرة بتتجاهلها شوبيفاي بصمت).

**الواقع (v4.12.0):** `pageInfo { hasNextPage }` على كل استعلام returns:
- `fetchOrderStates` → `returnsTruncated`: `Returned_S2` (بيستعمل **كل** الدورات في `disposeReturns`) = رفض بلا كتابة.
- `loadCorrectionContext` (فحص المرتجع المفتوح): مقصوص = رفض fail-closed (لأن «مفيش مرتجع مفتوح» ما ينفعش يتقرر على قايمة ناقصة).
- `order_details`: `truncatedReturns` (كان موجود) + `AGREEMENTS_TRUNCATED`.

**المطلوب:** سطر في Rule 7 أو `state-machines.md` §2.4: «أي قرار بيعتمد على غياب مرتجع مفتوح أو على كل الدورات لازم يفحص `hasNextPage` على `returns` ويرفض (fail-closed) لو `true`». (متقاس: ما فيش أوردر حقيقي حاليًا فوق 10 دورات — `#66880` وصل 5.)

---

## 8) ⚪ تحريريات / تنظيف

- `state-machines.md` §1.4: S1 **Cancelled** — الأداة بتسمح بـ `Ready → Cancelled` بس (نافذتين المهارة أوسع: `New Order`/`Confirmed`/…). مقصود (نطاق الأداة) — يكفي ملاحظة إن الأداة subset.
- `state-machines.md` §2.2: الأداة بتسمح `S2: Shipped → Ready` (إعادة محاولة) جنب `In-Return → Ready` — الرسم في المهارة بيلمّح له بس الجدول بيذكر `In-Return` بس؛ يتوضّح.
- ختم المطابقة في الأداة اتحدّث لـ **order-lifecycle v1.14.0** (03-12-2026). الملفات `skills-updates-2026-09-08.md` و`skills-updates-2026-09-15.md` (٤ بنود كانت «معلّقة») بقت منفّذة في المهارة v1.8.0+ — تتأرشف.

---

## ملخص للتنفيذ

| # | البند | تصنيف |
|---|---|---|
| 1 | استثناء تصحيح Delivered→Shipped (Rule 4 · §1.4 · known-gaps) | 🔴 |
| 2 | انتقال الشو روم المباشر (§1.4) | 🟡 |
| 3 | قفل بوسطة + تصحيح صف الأداة في §5 + قفل جزء G-17 | 🔴 |
| 4 | الأداة كاتب تاج ثالث + ترتيب الشيل/الإضافة + أسماء مفاتيح `extra` | 🔴 |
| 5 | `metafields_change` بيكتبه الـ Flow كمان + الأداة + قاعدة dedupe | 🟡 |
| 6 | الأداة مستهلك `readCycleTypes` (+ نسخة non-throwing + `DETAILS_CHUNK=8`) | 🔴 |
| 7 | fail-closed على `returns(first:10)` المقصوصة | 🟡 |
| 8 | تحريريات | ⚪ |

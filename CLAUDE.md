<div dir="rtl" style="text-align: right;">

# محدّث حالة الأوردر (`Order-Status-Updater`)

![version](https://img.shields.io/badge/version-v2.0.0-blue)

**بتعمل إيه:** موظف العمليات بيدوّر على أوردرات (رقم · مندوب · اسم) وبيحدّث
مرحلة الأوردر — دورة S1 (`custom.manual_status`) ودورة الإرجاع/الاستبدال S2
(`custom.status_2_r_e`) — مع المندوب وتاريخ الاستلام وسبب الإلغاء/الإرجاع.
**مين بيستخدمها:** مخزن · عمليات
**الإصدار:** Worker `v4.14.0`   ← 🔴 **ريبو Worker وبس** — الواجهة النسخة الوحيدة في `Delivery-COD-Operations-Center` (`Order-Status-Updater.html`، هب الشحن v2.6.0)

## 🔴 الريبو ده Worker وبس — الواجهة في مركز الشحن والتحصيل (18-11-2026)

**قرار أحمد 18-11-2026:** واجهة الأداة (`index.html`) **اتحذفت من الريبو ده**، وبقت صفحة
`Order-Status-Updater.html` جوّه `Delivery-COD-Operations-Center` هي **النسخة الوحيدة**
(نفس نمط `COD-Payment-Center` v1.89.0 · `Partial-Delivery` v1.10.0 · `Bosta-Orders-Upload` v1.18.0).

```
الواجهة (الوحيدة) : https://ecommoda-dev.github.io/Delivery-COD-Operations-Center/Order-Status-Updater.html
الـ Worker         : https://order-status-updater-worker.ecommoda-dev.workers.dev   ← ده اللي في الريبو ده
```

- ⛔ **الرابط القديم `https://ecommoda-dev.github.io/Order-Status-Updater/` بقى 404 بلا تحويل** (قرار أحمد، مُدرك عواقبه).
  والمفتاح القديم `order_status_worker_secret` في `localStorage` على الأجهزة بقى **مهجور** — مفيش واجهة تقراه.
  ⚠️ **لازم يتعمل يدويًا (خارج الكود):** تقفيل GitHub Pages لريبو `Order-Status-Updater` (أو سيبه 404) وإزالة أي بوكمارك قديم.
- ✅ **عقد الـ Worker ما اتغيّرش:** `update_status` · `order_details` · `get_logs*` بنفس الأسماء والشكل، وصفوف D1 `tool='order_status'`
  بنفس `§CONTRACT::extra` (و`cod-payment-center-worker` لسه بيقراها). اللي اتزاد في v4.8.0 إضافي بس (تحت).
- 🔴 **التعديل على منطق الأداة وواجهتها بيتعمل في مكانين مختلفين:** الواجهة في ريبو المركز مباشرة (مفيش مولّد ولا `port-standalone.py`)،
  والـ Worker هنا. و**`ECO_WORKERS.orderStatus.min` في `shared/hub-config.js` بالمركز لازم يتزامن** مع أي حقل/endpoint الواجهة بتعتمد عليه
  (دلوقتي `4.9.0`) — ⛔ وانشر الـ Worker (merge ← Deploy) **قبل** الصفحة.
- ⚠️ **الجداول المتكرّرة (`TRANSITION_RULES` · `TRANSITION_SOURCES` · `resolveSpecifier`) لسه في مكانين:** `index.js` هنا ونسخة في
  `Order-Status-Updater.html` بالمركز (الواجهة بتحسم S1/S2 قبل ما تبعت). أي تعديل في قاعدة انتقال لازم ينزل على الاتنين في نفس التسليم —
  دلوقتي **في ريبوين مختلفين**، فلا فحص آلي بيمسك الفرق بينهم.
- 🔴 **السر:** `WORKER_SECRET` على `order-status-updater-worker` = **قيمة مجموعة `delivery_cod_ops`** (عضو فيها من 16-09-2026 —
  لازم يكون مسجّل في `ecommoda-constants` → `references/secret-groups.md`: عضو غير مسجّل = التدوير بيتكسر بصمت).

## الروابط

```
الواجهة    : (في ريبو المركز — فوق)
الـ Worker : https://order-status-updater-worker.ecommoda-dev.workers.dev
اسم الـ Worker في الداشبورد: order-status-updater-worker   ← لازم يطابق name في wrangler.toml
```

## الـ Endpoints

| `?action=` | بيعمل إيه |
|---|---|
| `check_employee` · `register_pin` · `verify_employee` · `log_logout` | دورة دخول الموظف |
| `get_employees` · `get_config` | بيانات مساعدة للواجهة |
| `resolve_orders` · `resolve_by_name` · `search_courier_orders` | البحث عن أوردرات |
| `order_statuses` · `courier_values` · `reason_values` | قراءة حالة وقيم |
| `order_details` | بيانات المانفيست — عميل + **`cod` موقّع** + **`orderType`** + `missing[]` |
| `update_status` | **الكتابة** — تحديث S1/S2 + المندوب + التاريخ + السبب (+ `flow:'showroom'` · `flow:'correction'`) |
| `correction_check` | 🆕 v4.10.0 — أهلية تصحيح Delivered ← Shipped + خيارات المندوب (قراءة بحتة) |
| `diag` | فحص ذاتي بدون أي كتابة — ممنوع يرجّع قيمة أي سر. من v4.14.0 `checks[]` فيها كمان `تطبيق شوبيفاي (Custom App)` و`شوبيفاي API version` (المطلوب · الفعلي) + سطري معلومة للرصيد (`throttleStatus`) وتكلفة آخر نداء (`actualQueryCost`) — المفاتيح القديمة باقية |
| `get_logs` · `get_logs_count` · `get_logs_export` | سجل العمليات (بفلاتر — تفاصيلها في «v4.8.0» تحت) |
| `get_log_suggest` · `get_log_num_values` | 🆕 v4.8.0 — اقتراحات رقم الأوردر · قيم عدّاد ✓/⚠/✗ (قراءة بحتة) |

## D1

```
tool  : order_status
type  : update · login · logout
```

مسجّلة في `ecommoda-constants` §7 ✅ — مفيش قيمة جديدة اتضافت في النقل ده.
الأداة بتستخدم `logs` و`employees` المشتركين بس — مفيش جداول إضافية.

### 🔗 عقد عابر للأدوات — `extra` مقروء من أداة تانية

من 31-08-2026، **`cod-payment-center-worker`** بيقرا صفوف الأداة دي من D1
**مباشرة** (مش نداء Worker-to-Worker) وبيعتمد حرفيًا على:
`tool='order_status'` · `type ≠ login/logout` · `order_id` ·
`extra.result ∈ ('success','warning')` · `extra.courier` · `extra.targetLabel`
(مع fallback على `extra.specifier`) · `timestamp`.

🔴 تغيير اسم أو قيمة أي مفتاح من دول — أو قيمة `TOOL_NAME` — **بيكسر أداة
التحصيل في صمت تام** (ليستة فاضية بلا خطأ، والموظف بيقفل من غير ما يحصّل).
قبل أي تعديل في `§CONTRACT::extra` أو `TOOL_NAME`: افتح `§TODAY-IMPORT` في
`cod-payment-center-worker` وعدّله في **نفس التسليم**.

### حقول السبب (v4.3.0)

| الحقل | معناه |
|---|---|
| `reasonIsNew` (داخلي) | الموظف اختار سبب **جديد** مختلف عن المسجّل على الأوردر — الكتابة على الميتافيلد مشروطة بيه |
| `extra.reasonSource` | `'operator'` = الموظف اختاره من الأداة · `'existing'` = كان مسجّل على شوبيفاي (خدمة العملاء) والأداة ماكتبتش فوقه · `null` = مفيش سبب |

### `extra.cancelVerify` (v4.4.0)

مفتاح **مضاف** بيتكتب على الصفوف اللي الإلغاء فيها ما اتأكدش بس
(`{ jobDone, attempts, waitedMs }`) — تشخيص انتظار الـ `orderCancel` job.

✅ **مالوش أي أثر على العقد العابر للأدوات:** مفيش مفتاح قديم اتغيّر أو اتشال،
و`cod-payment-center-worker` بيقرا `result` · `courier` · `targetLabel` ·
`specifier` بس — كلهم زي ما هم بالحرف. `§TODAY-IMPORT` **ما اتلمسش** ومش
محتاج يتعدّل مع التسليم ده.

القواعد التجارية لسبب تغيير الحالة → `ecommoda-order-lifecycle` §1.5.
أسماء الحقول دي مكانها هنا (قرار 26-08-2026).

### `extra.cancelVerify` وقيم `actions` المضافة (v4.5.0)

`actions` ممكن تحتوي دلوقتي على `orderCancel:skipped-already-cancelled` —
معناها إن الأوردر كان **ملغي على شوبيفاي قبل النداء**، فالأداة كتبت الحالة بس.
✅ مالهاش أثر على العقد العابر للأدوات: `cod-payment-center-worker` بيقرا
`result` · `courier` · `targetLabel` · `specifier` بس.

## قواعد الانتقال — قرارات محلية

> الجدول المرجعي في `ecommoda-order-lifecycle` → `state-machines.md` §1.4/§2.2.
> اللي هنا **إضافات أو استثناءات** خاصة بالأداة دي، متسجّلة عشان ما تتفتحش تاني.

| القاعدة | القرار | المصدر |
|---|---|---|
| `S1: In-Return → Returned` | ✅ مسموح (v4.5.0) | جدول `state-machines` §1.4 |
| `S2: In-Return → Returned` | ✅ مسموح (v4.5.0) | جدول `state-machines` §2.2 |
| `S2: In-Return → Ready` | ✅ مسموح (v4.5.0) — **قرار أحمد 08-09-2026**: القطعة بترجع للمكتب وممكن تطلع في دورة تسليم جديدة، أو العميل يلغي أصلاً | 🔴 **مش في المهارة لسه** |
| `S1: In-Return → Ready` | ⛔ **مش مسموح** — مش في الجدول المعتمد ولا اتقرر. سؤال مفتوح | — |
| `S1: Shipped → Cancelled` | ⛔ ممنوع من v3.6.0 | §1.2 (نافذتا الإلغاء) |

🔒 **قفل بند مفتوح:** الشرط الملزم في `state-machines.md` §2.3 (رفض
`Confirmed + RETURN` / `Confirmed + EXCHANGE` طول ما فيه دورة R/E مفتوحة)
**لا ينطبق على الأداة دي** — هي بتكتب في S2 القيم `Ready` · `Shipped` ·
`Returned` بس، وعمرها ما كتبت القيمتين دول. المهارة بتقول عنه «binding
requirement for the next piece of work on that Worker» — البند اتفحص في
مراجعة 08-09-2026 وطلع **غير منطبق**. متفتحوش تاني.

## إلغاء الـ Fulfillment عند `Shipped → Ready` — سلوك مقصود

الأداة **بتلغي** الـ fulfillment على شوبيفاي لما الأوردر يرجع من `Shipped`
لـ `Ready`. **ده مقصود ومعتمد (أحمد، 08-09-2026):** الأوردر بيرجع للمكتب
لحد ما تتعمل دورة تسليم جديدة، وممكن العميل يلغيه أصلاً — فلازم يرجع
Unfulfilled عشان `Ready → Cancelled` تفضل صالحة (§1.2: الإلغاء لازم يحصل
قبل ما الأوردر يبقى Fulfilled).

🔴 **`ecommoda-order-lifecycle` Rule 5 و §1.3 و §4 بيقولوا العكس** («الـ
fulfillment مابيتلغيش أبدًا في لوب إعادة التسليم»، و`Ready` + `Fulfilled`
تركيبة صالحة ومتوقعة). القياس في 08-09-2026: **٦٩** انتقال `Shipped → Ready`
ناجح، و**صفر** أوردر عليه `Ready` + `FULFILLED` في المتجر — يعني الحالة اللي
المهارة بتوصفها مش موجودة في الداتا خالص.

**النتيجة العملية:** أي عدّاد بيفرّق بين «شحنة أولى» و«محاولة مكررة**
**مايقدرش** يستخدم حالة الـ fulfillment — المصدر الوحيد هو **سجل D1**:

```sql
SELECT date(timestamp) d, COUNT(*) n FROM logs
WHERE tool='order_status' AND type='update'
  AND json_extract(extra,'$.targetLabel')='Ready'
  AND json_extract(extra,'$.s1Before')='Shipped'
  AND json_extract(extra,'$.result')='success'
GROUP BY d ORDER BY d DESC;
```

المهارة محتاجة تعديل — مسجّل في `skills-updates-2026-09-08.md`.

## 🔴 المانفيست — عمود COD وعمود «نوع الأوردر» (v4.7.0 · 16-09-2026)

`?action=order_details` هو المصدر الوحيد لصفوف المانفيست، والعمود `cod` كان
**بيطبع رقم مخترع على كل أوردر استبدال/استرجاع**. الصيغة القديمة:

```js
cod: Math.abs(outstanding > 0 ? outstanding : current).toFixed(2)
//                              ↑ currentTotalPriceSet
```

الفرع التاني كان بيشتغل **بس** لما `outstanding <= 0` — وده بالظبط **تعريف**
أوردر الـ R/E (مدفوع بالكامل، أو عليه استرداد). يعني الـ `fallback` ماكانش
بيغطّي حالة ناقصة، كان **مضمون يشتغل غلط**. و`Math.abs` كان بيمسح إشارة
الاسترداد فوقها.

**القياس الحي (16-09-2026 — أربع أوردرات من مانفيست `Sobhy`):**

| الأوردر | النوع | `totalOutstandingSet` | `currentTotalPriceSet` | اللي اتطبع | الصح |
|---|---|---|---|---|---|
| `#54869` | عادي | `2675` | `2675` | **2,675** ✅ | 2,675 |
| `#53987` | استبدال | `0` | `2950` | **2,950** 🔴 | **0** |
| `#54173` | استرجاع | `-2125` | `150` | **150** 🔴 | **−2,125** |
| `#53648` | استرجاع | `-1750` | `75` | **75** 🔴 | **−1,750** |

على الأربعة دول لوحدهم: الورقة كانت بتقول «حصّل 5,850» والحقيقة «حصّل 2,675 ·
ادفع 3,875 · الصافي −1,200» — **فرق 7,050 ج على ورقة واحدة**، وهي الورقة اللي
المندوب بيسوّي عليها آخر اليوم.

🔴 **والـ `#53987` أخطر من الرقم الغلط:** المندوب بيروح لعميل **دافع بالكامل**
ومعاه ورقة بتقوله يحصّل 2,950.

### القرار — `cod` = `totalOutstandingSet` موقّع وبس

`currentTotalPriceSet` **اتشال من الاستعلام خالص** — مستهلكه الوحيد كان الـ
fallback الغلط. والقيمة بقت موقّعة:

```
موجب = المندوب بيحصّل  ·  سالب = المندوب بيدفع للعميل  ·  صفر = مفيش حركة فلوس
null  = شوبيفاي ما رجّعتش الرقم  ← مش صفر
```

🔗 **ودي نفس القيمة بالحرف في تلات أدوات دلوقتي** — الاتساق ده هو المكسب
الحقيقي مش مجرد إصلاح رقم:

| الأداة | الحقل | المصدر |
|---|---|---|
| `cod-payment-center-worker` | `amount` (اللي بيتحصّل فعلاً) | `getOrderOutstanding` → `totalOutstandingSet` |
| `order-printer-worker` | `invoice.totalDue` (سطر Total في الفاتورة) | `totalOutstandingSet` |
| **`order-status-updater-worker`** | `details[].cod` (عمود COD في المانفيست) | `totalOutstandingSet` |

⚠️ **قبل الإصلاح كانت الورقة بتناقض نفسها:** فاتورة الـ R/E المطبوعة من
أداة الطباعة كانت بتقول `Total = −2,125` والمانفيست جنبها بيقول `150` —
**نفس الأوردر، نفس الرحلة، نفس المخزن**.

⚠️ **والرقم شامل الشحن عن قصد** — `courierCollect` في أداة التحصيل
(`outstanding − returnShipping`) هو «تحصيل الأوردر **بدون** الشحن» وله عمود
شحن منفصل جنبه. المانفيست بيوصف **حركة الفلوس عند الباب**، وهي `outstanding`
بالحرف.

### `orderType` — عادي · استبدال · استرجاع

> 🔴 **اتغيّر في v4.12.0:** الصيغة تحت (`exchangeLineItems`) **اتلغت** — النوع بقى من دفتر `order.agreements` (Rule 8) وبقت فيه قيمة رابعة `unknown`. شوف قسم «v4.12.0» فوق. الباقي (ممنوعات `status_2_r_e` و`currentSubtotalLineItemsQuantity` و`fulfillableQuantity`) لسه سارية.

```js
cycles = returns.nodes.filter(status ∉ {CANCELED, DECLINED}).sort(createdAt)
cycle  = cycles.at(-1)
!cycle ? 'normal' : (cycle.exchangeLineItems.nodes.length ? 'exchange' : 'return')
```

- ⛔ **ممنوع من `custom.status_2_r_e`.** قيمته وقت رحلة المندوب بتبقى
  `Ready`/`Shipped`/`Returned` — التفرقة بين `RETURN` و`EXCHANGE` **مش موجودة
  فيه أصلاً** في اللحظة اللي المانفيست بيتطبع فيها. (متأكَّد حيًا: التلات
  أوردرات R/E فوق كلهم `s2 = "Shipped"`.)
- ⛔ **وممنوع من `currentSubtotalLineItemsQuantity > 0`.** المرتجع **الجزئي**
  (بند راجع وبند متساب) بيدّي نفس الرقم زي الاستبدال بالظبط.
- ⛔ **وممنوع من `fulfillableQuantity > 0`** (قاعدة `exchangeItems` في أداة
  الطباعة). قطعة الاستبدال بتبقى **متعمللها fulfillment خلاص** وقت المانفيست
  — `#53987` قطعة الاستبدال عليها `fulfillableQuantity = 0`، فالقاعدة دي كانت
  هتقول «استرجاع» على أوردر استبدال.
- 🔴 **R7 بالحرف** — فلترة `CANCELED`/`DECLINED` وترتيب بـ `createdAt` مش
  بترتيب المصفوفة. أوردر بدورة قديمة مقفولة + دورة جديدة كان هياخد نوع عشوائي.

### `DETAILS_CHUNK = 8` (كان 10 لحد v4.11.0)

بلوك `returns` بيرفع تكلفة النداء الواحد، و`MAX_ORDER_IDS = 50` في نداء واحد
ممكن يعدّي سقف تكلفة الاستعلام عند شوبيفاي — وساعتها **الدفعة كلها بترجع
فاشلة والمانفيست مايتطبعش خالص**. نفس درس `STATES_CHUNK_RETURNS` في v4.5.0.

### `missing[]` — الأوردر اللي شوبيفاي ما رجّعتوش

`nodes(ids:)` بترجّع `null` للـ ID اللي ما اتحلّش، والحلقة بتتخطّاه. الواجهة
كانت بترسم صف بـ`—` في كل خانة و**COD صفر**، والصفر ده كان **بيتحسب في
المجموع**. دلوقتي: `—` في خانة COD · **مش داخل في أي مجموع** · تحذير أحمر فوق
الجدول في الورقة نفسها · وتوست على الشاشة (الموظف ممكن يبعت الورقة للطابعة من
غير ما يقراها).

### المجموع بقى تلاتة مش واحد

«إجمالي التحصيل» · «إجمالي الاسترداد» · «الصافي المستحق» — فوق وتحت الجدول.
رقم صافي واحد على ورقة فيها الاتنين بيخفي حركة الفلوس الحقيقية.

🔴 **`MIN_WORKER_VERSION` اترفعت لـ `4.7.0` — والترفيع ده منع ضرر مش تحذير.**
Worker 4.6.0 بيرجّع **نفس اسم الحقل** (`cod`) بقيمة محسوبة بالصيغة القديمة،
يعني التدهور **مش آمن ولا معلن**: الورقة بتخرج من الطابعة بأرقام فلوس غلط
وصفر خطأ في الكونسول. ⛔ متنزّلوش.

✅ **صفر تغيير في `§CONTRACT::extra` أو `TOOL_NAME`** — `order_details` قراءة
بحتة ومابتكتبش أي صف D1، و`cod-payment-center-worker` مابيقراش المسار ده خالص.
`§TODAY-IMPORT` **ما اتلمسش** ومش محتاج يتعدّل مع التسليم ده.

## `package_whereabouts_s1`/`_s2` — كتابة إضافية best-effort (v4.6.0 · Delivered=Client من v4.9.1، طلب أحمد 29-11-2026)

مع كل `update_status` ناجح، الأداة بتكتب معاه (نداء `metafieldsSet`/
`metafieldsDelete` **منفصل** بعد كتابة S1/S2 — فشله `warning` مش `error`):

| الحالة المكتوبة | القيمة |
|---|---|
| `Ready` · `Returned` · `Cancelled` | `Office` |
| `Shipped` | `Courier` |
| `Delivered` | `Client` (v4.9.1 — كانت مسح القيمة) |

على `_s1` أو `_s2` حسب الـ `field` بتاع الـ specifier المتحلّل (نفس منطق
`resolveSpecifier`) — مش حسب حالة الأوردر الحالية.

🔴 **ده تعارض صريح ومقصود مع `ecommoda-order-lifecycle` Rule 17 +
`references/package-whereabouts.md`:**

1. **المصدر الرسمي في المهارة ٣ أدوات مخصّصة** (تغليف · شحن · نقل مخزن↔مكتب)
   بتكتب بناءً على **حركة فيزيائية فعلية** للطرد — مش استنتاج من S1/S2
   (Rule 3 في المهارة: "Never infer whereabouts from S1/S2"). الأداة دي
   بتعمل بالظبط اللي المهارة بتحذّر منه — استنتاج من الحالة.
2. **النطاق في المهارة محصور** على `zone ∈ {Cairo+Giza, Show_Room}` (مفيش
   مكتب في رحلة أوردرات `Other_Regions`/بوسطة). الأداة دي **بتكتب على كل
   الأوردرات بغض النظر عن `zone`** — قرار صريح من أحمد (15-09-2026)، مش سهو.
3. **`Cancelled` بتكتب `Office` دايمًا**، حتى لو الأوردر اتلغى من مرحلة
   مبكرة (`New Order → Cancelled`) قبل ما يتغلف أصلاً ولسه ما خرجش من
   المخزن — تبسيط متعمّد (قرار أحمد 15-09-2026)، مش قراءة دقيقة لموقع الطرد.

**القرار (أحمد، 15-09-2026):** الكتابة دي **إضافية** جنب الـ٣ أدوات، مش بديل
عنهم ومش مصدر حقيقة. اعتبر القيمة هنا **تقريب سريع** من حالة الأوردر، مش
دليل عهدة فعلي — نفس تحذير المهارة نفسها في §6 القاعدة ٥ ("A missing/blank
value... is a data gap, not evidence the package is safe") بينطبق بالعكس
كمان: قيمة موجودة هنا مش دليل كافي، خصوصًا على أوردرات ممكن تكون اتشحنت
ببوسطة فعليًا رغم `zone = Cairo+Giza` (استثناء §3.2 في المهارة، v1.8.0).

المهارة محتاجة تحديث يسجّل الأداة دي كـ **رابع مصدر (best-effort)** في جدول
"من بيكتب إيه" — مسجّل في `skills-updates-2026-09-15.md`.

## المضبوط فعليًا في الداشبورد

> اللي **متظبط بالفعل** — مش اللي المفروض يكون.

```
Bindings : DB → ecommoda-dev-logs
Secrets  : WORKER_SECRET · CLIENT_ID · CLIENT_SECRET
Vars     : SHOP_DOMAIN · LOCATION_ID        ← من [vars] في wrangler.toml
Build watch paths : index.js · wrangler.toml (مضيّق فعلاً — مش * الافتراضي)
```

**تصنيف الـ `env.*` (إجراء §4-أ-٢ في `ecommoda-tool-migration-playbook`):**

| النوع | المتغيرات | إزاي تتأكد |
|---|---|---|
| **Secret** | `WORKER_SECRET` · `CLIENT_ID` · `CLIENT_SECRET` | مستحيلة القراءة — من مصدر أحمد |
| **Var بيرمي لو غاب** | `SHOP_DOMAIN` · `LOCATION_ID` | محروسين بـ `assertEnv` / `requireLocationId` — بيرموا خطأ **باسم المتغير**، و`?action=diag` بيكشفهم |
| **Var ليه fallback** | **لا شيء** ✅ | مفيش أي `env.X \|\| default` في الكود — يعني الأداة دي **مالهاش** سيناريو "أرقام غلط بصمت" من متغير ضايع |

## CORS

`ALLOWED_ORIGINS` صارمة (`https://ecommoda-dev.github.io` بس) — لأن الأداة
**أداة كتابة** بتعدّل حالة أوردرات حقيقية. مفيش wildcard.
✅ الدومين المهجور `ecommoda24.github.io` **مش موجود** في الكود ده (اتنضّف في v3.3.0).

## خط الأساس بعد النقل

خط الأساس هنا **مشتق من D1** (الأداة مالهاش زرار "تحديث" بيرجّع عدّاد ثابت —
مخرجها عملية كتابة). الاستعلام ده هو المرجع، وبيتقارن قبل/بعد:

```sql
SELECT type, COUNT(*) AS n, MAX(timestamp) AS last_row FROM logs WHERE tool = 'order_status' GROUP BY type;
```

القراءة قبل النقل — **31-08-2026**:

```
update : 11,455 صف   (أول صف 15-03-2026 · آخر صف 31-08-2026 13:50Z)
login  :    124 صف   (آخر صف 31-08-2026 13:48Z)
logout :      2 صف
```

✅ **الإثبات بعد النقل = صف `update` جديد بتوقيت بعد الربط.** أي صف جديد معناه
إن الشوبيفاي والـ D1 والأسرار كلهم شغالين على النسخة المنشورة من git.

## 🔴 حارس `ExcelJS` في تصدير السجل (17-09-2026) — بقى في صفحة المركز

التصدير كله (`buildAndDownloadWorkbook` · `exportLogXLSX` · `exportSelectedLogXLSX`) **في واجهة المركز** من v2.0.0 (18-11-2026)،
والحارس (`typeof ExcelJS`) وقراءة الرجوع `false` هناك — وبنود `docs/tools-check.mjs` §⑦ هناك بتحجب الـ CDN فعلاً. الـ Worker هنا بيرجّع
`{ cap, total, truncated }` بس (Standards #30).

## فخاخ الأداة دي

- 🔴 **قايمة الأسباب بتتغيّر من داشبورد شوبيفاي، والأداة بتكاشها.** التعديل
  حصل مرتين في ٤ أيام (03→07-09-2026). من v4.5.0 فيه TTL ١٠ دقايق + تحديث
  إجباري مع كل اختيار حالة، **و** تحقق سيرفري قبل أي فعل لا رجعة فيه. قبل
  كده: `#52732` اتلغى على شوبيفاي وحالته ما اتكتبتش واتصلّح باليد.
  ⚠️ **٢٩ أوردر تاريخي شايلين `cancel_manual_reason = "لا يوجد سبب"`** —
  قيمة **خارج** قايمة الاختيارات الحالية. أي `metafieldsSet` مستقبلي بيلمس
  الحقل ده عليهم هيفشل. (أحمد بيصلّحهم بنفسه — 08-09-2026.)
- 🔴 **`In-Return` كانت ناقصة من جداول الانتقال بالكامل لحد v4.5.0** — والفخ
  إن العطل **مخفي بالتصميم**: `In-Return` بتتكتب من مزامنة بوسطة بس، يعني
  على أوردرات `Other_Regions` بس. اللي بيشتغل على القاهرة/الجيزة عمره ما
  هيشوفه. أي قاعدة انتقال جديدة تتفحص على **الزونين**.
- ⚠️ **الجداول متكرّرة في مكانين** (`TRANSITION_RULES` · `TRANSITION_SOURCES` في `index.js` هنا ونسخة في
  `Order-Status-Updater.html` بريبو المركز — من 18-11-2026، قبل كده كانت `index.html` في الريبو ده). فحص المطابقة
  **مش تلقائي ولا بيعدّي على ريبو واحد** — قارن الاتنين بعينك بعد أي تعديل (الطريقة في `order-status-updater-review.md`).
- ✅ **(اتقفل في v4.5.0)** الثابت `CAIRO_OFFSET_HOURS = 3` كان في الملفين
  وكان هيغلط بساعة من **29-10-2026** — في الوقت المعروض، وفي فلاتر التاريخ،
  و**في `custom.pickup_date` اللي بيتكتب على الأوردر**. بقى محسوب بـ
  `Intl` / `Africa/Cairo`. ⚠️ الفخ ده **موجود في أدوات تانية في الستاك**.
- ✅ **(اتقفل في v4.4.0)** بلوك الرأس في `index.js` كان مكتوب `v4.3.1` والثابت
  `VERSION` مكتوب `4.3.0`. الاتنين بقوا `4.4.0`.
- ✅ **(اتقفل في v4.4.0)** الواجهة كانت بتقرا رابط الـ Worker من `localStorage`،
  فالموظف اللي بيفتح الرابط أول مرة كان لازم يدخل الإعدادات. دلوقتي
  `WORKER_URL` و`ADMIN_WORKER_URL` **constants في `§CONFIG`** (Standards #28)،
  و`order_status_worker_secret` هو مفتاح الـ `localStorage` الوحيد الباقي.
  ⚠️ المفتاحين القدام (`order_status_worker_url` · `admin_worker_url`) **ما
  اتمسحوش** من متصفحات الموظفين — بقوا مهملين بس، والأداة مابتقراهمش.

## استرجاع النسخ القديمة

> ده بديل الـ tags — دفع الـ tags ممنوع من جلسات Claude Code السحابية.

```
النسخ المرقّمة القديمة (3.4.0 · 3.4.1 · 3.4.2 · 3.5.0) محفوظة في commit: b1e37b4
git show b1e37b4:3.5.0.html
```

`Index.html` القديم و`index.html` الجديد ليهم **نفس الـ blob SHA**
(`65e4b2a850a083ed94bd73a9c1d92518de496381`) — إثبات إن مفيش بايت اتغيّر في
الواجهة أثناء النقل.

## بصمة المهارات

| المهارة | الإصدار وقت آخر تعديل |
|---|---|
| ecommoda-worker-builder | v4.6.1 |
| ecommoda-html-builder | v10.7.0 — صفحة المركز `Order-Status-Updater.html` (الريبو ده Worker وبس، فمفيش HTML هنا) · مراجعة 28-12-2026 · ⏸️ **ماعدا محرّك الجدول (EcoTable) على تاب السجل** — مانع: وضع server في المحرّك مابيحفظش تحديد الدفعات عبر الصفحات (طباعة/تصدير المحدد) ولا فلتر القيم (`okIn`/`warnIn`/`errIn`) — النقل كان هيشيل ميزات شغّالة |
| ecommoda-constants | v6.5.0 (§1 API Version فقط — باقي البنود ماتراجعتش) |
| ecommoda-order-lifecycle | v1.14.0 — مطابقة 03-12-2026 (v4.12.0) |
| shopify-graphql-helper | v3.4.0 (§1B ترقية 2026-10 فقط — باقي البنود ماتراجعتش) |

آخر مطابقة: 28-12-2026 · `index.js` v4.14.0 (سطر worker-builder بس — v4.6.1) · order-lifecycle v1.14.0
🟡 `orderCancel(refund: $refund)` (`cancelOrder`) — الـ argument `refund` deprecated على 2026-10 (لسه مقبول؛ البديل `refundMethod`؛ أداة schema
بتاعة الـ Shopify MCP بتخفيه). متساب في ترقية الـ API — أي تغيير هنا بيلمس إلغاء لا رجعة فيه ومحتاج اختبار حي منفصل.

## v4.14.0 — مطابقة `ecommoda-worker-builder` v4.6.1 (28-12-2026)

صفر تغيير في منطق الحالات، **`§CONTRACT::extra` سليم**، `ECO_WORKERS.orderStatus.min` ما اتحرّكش (كله إضافي).
- `check-log-values.mjs` → **v3.2** (`CHECK_VERSION`) — exit 0. و`log-values.json`: `update` بقى معلَن تحت `order_status` **و**`metafields_change` (نفس `LOG_REGISTRY`).
- `getAccessToken` بإعادة محاولة **`OAUTH_MAX_ATTEMPTS = 3`** (backoff على 429/5xx/فشل شبكة — Step 5A ⑯ ②) — نفس التوقيع ونفس جسم الطلب ونفس رسايل الخطأ.
- `shopifyGQL` بتلتقط `extensions.cost` (`throttleStatus` + `actualQueryCost` — ⑮) · باراميتر `costLog` اختياري سادس.
- `diag`: سطرين في آخر `checks[]` — `تطبيق شوبيفاي (Custom App)` و`شوبيفاي API version` (المطلوب · الفعلي من هيدر `X-Shopify-API-Version`) من نفس ثابت `API_VERSION` — + سطري معلومة من غير `ok` (ℹ️ في `diagRows` بالمركز). `allOk` والمفاتيح القديمة ما اتغيّروش.
- موجود قبل كده ومتأكَّد: حارس `WORKER_SECRET` الغايب · `intParam` على `limit`/`offset` · `MAX_ORDER_IDS = 50` على كل endpoint بياخد `orderIds` · ترتيب السجل server-side (`sortKey`/`sortDir` بقايمة بيضاء + كاسر تعادل).
- الفحوص: v412 (38) · tags (24) · correction (34) · showroom (38) · log-filters (40) · check-log-values — كلها عدّت. ⚠️ ما اتجرّبش على شوبيفاي حقيقية.

## v4.13.0 — ترقية Shopify Admin API `2026-01` → `2026-10` (27-12-2026)

`API_VERSION = '2026-10'` بس — صفر تغيير منطق، **`§CONTRACT::extra` سليم**، `ECO_WORKERS.orderStatus.min` ما اتحرّكش.
- كل وثائق GraphQL (٢١) اتفحصت على 2026-10 بالـ probe — PASS (`orderCancel` اتراجع على الـ schema لأن الـ MCP بيمنع فحصه).
- **فلاتر الميتافيلد:** المفاتيح اللي بتوصل لـ `runCourierSearch`/`runShowroomSearch` ثابتة في الكود — `courier` ·
  `manual_status` · `status_2_r_e` · `zone` (الأربعة filterable على المتجر). كل شكل اتجرّب قراءة حية على 2026-10:
  مندوب بالاسم · `-metafields.custom.courier:*` · مجموعات OR لـ S1/S2 · الشو روم · `name:` — صفر خطأ، والنفي بالـ
  wildcard بيفلتر فعلًا (7609 + 18673 = 26282).
- مفيش ميوتيشن من الـ ١٥ اللي محتاجة `@idempotent` · مفيش `changeFromQuantity` · مفيش بوابة على `UNFULFILLED`.
  `fulfillBeforeWrite`: أوردر `FULFILLMENT_NOT_REQUIRED` من غير FO مفتوح بيترمي برسالة (fail-closed) — نفس سلوك أي حالة غير `FULFILLED`.
- الفحوص: v412 (38) · tags (24) · correction (34) · showroom (38) · log-filters (40) · check-log-values — كلها عدّت.

## 🔒 v4.12.0 — مطابقة order-lifecycle v1.14.0: قفل بوسطة · شيل التاج مشروط · السجل المشترك · نوع الأوردر من الدفتر (طلب أحمد 03-12-2026)

**`§CONTRACT::extra` سليم** — مفاتيح إضافية بس (`tagSkipped`). الواجهة (`Order-Status-Updater.html` v2.25.0 في المركز) — `ECO_WORKERS.orderStatus.min = 4.12.0` — **انشر الـ Worker قبل الصفحة.** الفحص: `node --no-warnings v412-check.mjs` (**38**) + tags 24 · correction 34 · showroom 38 · log-filters 40. ⚠️ ما اتجرّبش على شوبيفاي/D1 حقيقيين.

| البند | السلوك |
|---|---|
| 🔴 **قفل بوسطة** | أي أوردر `custom.courier = Bosta` (أو مندوب مختار Bosta في الطلب) = رفض بلا أي كتابة (حالة ولا whereabouts ولا تاج ولا مندوب) في **كل** المسارات (عادي · شو روم · تصحيح). **بالمندوب فقط — الـ zone مابتتفحصش** (قرار أحمد؛ `Cairo+Giza` ممكن يتشحن بوسطة — `zone-routing` §3.2). `order_statuses` بيرجّع `blocked:'bosta'` + `blockedWhy` · `search_courier_orders` بمندوب Bosta = 400 · `correction_check` مش مؤهل. الواجهة بتشيل Bosta من اختيارات المندوب وبتعلّم الصف محظور |
| 🔴 **شيل التاج مشروط** | `tagsRemove` بيتنفّذ **بس لو كتابة `package_whereabouts` نجحت** (§8.2 في المهارة) — فشلها = التاج يفضل (العهدة لسه Office) + warning + `extra.tagSkipped:true`. إضافة التاج لسه بتتحاول حتى لو whereabouts فشلت (اتجاه آمن — طلب أحمد). بيسري على التصحيح كمان |
| 🟡 **السجل المشترك** | بعد صف `order_status`، الأداة بتكتب صف `tool='metafields_change' type='update'` لكل ميتافيلد اتكتب فعلاً (الحالة · المندوب لو اتغيّر · whereabouts لو نجحت) بـ `extra={ sourceTool:'order_status', metafieldKey, newValue, batchId, result, [flow] }`. best-effort (فشله مايغيّرش نتيجة الأوردر). ⚠️ **الـ Shopify Flow بيكتب صف تاني لنفس التغيير** (قيس 03-12-2026: 321/321 عملية للأداة ليها صف Flow) — استعلامات المدد لازم تعمل dedupe (`sourceTool` أو `(order_id, metafieldKey, newValue, دقيقة)`). `LOG_REGISTRY` فيه `metafields_change/update` |
| 🔴 **`orderType` من الدفتر** | `readCycleTypes()` (نسخة v1.11.1 بالحرف) على `order.agreements(first:50)` + `ProductSale{lineItem{id}}` — النوع = `finalType` لأحدث دورة بترتيب `(createdAt, id)`. بلا سجل في الدفتر أو الدفتر مقصوص = `unknown` (مش `return`). `orderTypeFlags` + `cycleCount` في الرد. ⛔ مفيش اعتماد على `exchangeLineItems`. **`DETAILS_CHUNK = 8`** (10 = 1022 > سقف 1000) |
| 🟡 **`returns(first:10)` المقصوصة** | `hasNextPage` متفحص في `fetchOrderStates` (`returnsTruncated`) و`loadCorrectionContext`: `Returned_S2` والتصحيح = رفض fail-closed لو أكتر من 10 دورات |

- ✅ **اتقفل (بند المقارنة):** Rule 4/17 والجداول — تفاصيل ما لسه محتاج تعديل في **المهارة** (استثناء التصحيح · انتقال الشو روم · تسجيل الأداة كاتب تاج · `metafields_change` · …) في `skills-updates-2026-12-03.md`.
- ⚠️ **ما اتغيّرش:** `Cancelled → Office` دايمًا (تبسيط قرار أحمد 15-09) · `Ready` مابيمسحش المندوب (v4.11.0).

## 🏷️ v4.11.0 — تاج «في المكتب» + إلغاء مسح المندوب عند Ready (طلب أحمد 03-12-2026)

**كله إضافي — `§CONTRACT::extra` سليم.** الفحص: `node --no-warnings tags-check.mjs` (**24**) + correction 34 · showroom 38 · log-filters 40. ⚠️ ما اتجرّبش على شوبيفاي حقيقية.

- **التاج:** بعد كتابة `package_whereabouts_s1/_s2` (**حتى لو فشلت** — التاج ليه محاولته): `Office` ← `tagsAdd` لـ `in_OFFICE_S1` أو `in_OFFICE_S2` (ماكينة الأوردر بس)؛ أي قيمة تانية (`Courier`/`Client`) ← `tagsRemove` لتاج نفس الماكينة بس. فشل whereabouts = warning بتاعه والتاج بيتحاول برضه.
- **الشو روم:** نفس `applyDirect` (S1 بس) ← `Returned` = Office = إضافة `in_OFFICE_S1` · `Delivered` = Client = شيل. **التصحيح** (Delivered ← Shipped) = Courier = شيل `in_OFFICE_S1`.
- **الفشل:** محاولتين (`TAG_ATTEMPTS`) ← لو فشلت = **warning** للموظف + `extra.tagAdded:false` (أو `tagRemoved:false`) + `tag` · `tagError` · `tagAttempts`. بينجح = `tagAdded/tagRemoved:true`.
- ⛔ **`Ready`/`Ready_S2` مابقاش بيمسح `custom.courier`** (كان `metafieldsDelete` من v3.6.0).
- ⚠️ الأوردرات القديمة (قبل النشر) مالهاش تاج لحد أول تحديث ليها — مفيش backfill. و`ECO_WORKERS.orderStatus.min` في المركز مايتغيّرش إلا لو الواجهة اعتمدت على `tagAdded`.

## ⚠️ v4.10.0 — تاب «تصحيح»: Delivered ← Shipped (طلب أحمد 29-11-2026)

**كله إضافي.** الواجهة (تاب «⚠️ تصحيح») في `Delivery-COD-Operations-Center` v2.19.0 — **انشر `cod-payment-center-worker` v3.29.1 الأول، بعدها الـ Worker ده، بعدها الصفحة** (`orderStatus.min = 4.10.0`).

| | |
|---|---|
| `update_status` + `flow:'correction'` | `Shipped` بس (غير كده 400). **مش في `TRANSITION_RULES`** — مسار مستقل (`evaluateCorrection`). بيكتب `S1=Shipped` + `package_whereabouts_s1=Courier` (best-effort → warning). ⛔ مابيلمسش fulfillment ولا `pickup_date` |
| `couriers:{orderId:name}` | اختيار الموظف لو المندوب على الأوردر ≠ مندوب آخر صف `Shipped` ناجح في D1 (قبل آخر Delivered). بدون اختيار = رفض بلا كتابة. بيتكتب `custom.courier` لو اتغيّر |
| `correction_check` (POST) | `{results:{id:{eligible, why, courier, courierAtShip, needsChoice, options}}}` — قراءة بحتة |
| `extra` | `flow:'correction'` · `correctionOf:'Delivered'` · `courierBefore` · `courierChanged` — مفاتيح **مضافة** |

**الأهلية (الـ Worker يحكم، fail-closed — D1/مرتجعات فشلت = وقف الدفعة بلا أي كتابة):** `S1=Delivered` · `S2` فاضي · مفيش مرتجع `REQUESTED/OPEN` على شوبيفاي · **مفيش أي صف `cod_payment` (`payment`/`refund`) على الأوردر — رفض تام** · آخر Delivered ناجح من الأداة نفسها (غير كده = بوسطة/ويب هوك) · مش `flow='showroom'` (تصحيحه لـ Ready مؤجّل) · مش ملغي. **بدون نافذة زمنية، ولكل الموظفين.**

- 🔴 **عقد عابر للأدوات:** `cod-payment-center` v3.29.1 (`§TODAY-IMPORT`) بيستبعد من «تسليمات اليوم» أي أوردر ليه صف `flow='correction'` أحدث من صف Delivered. تغيير اسم المفتاح/قيمته بيرجّع الأوردر المتصحّح لقايمة التحصيل.
- ⚠️ صف التصحيح بيتسجّل `targetLabel='Shipped'` — أي قارئ تاني بيعدّ شحنات من `order_status` لازم يفرّق بـ `extra.flow`.
- ✅ الفحص: `node --no-warnings correction-check.mjs` (**33** — الأهلية · المندوب · ترتيب الأفعال · fail-closed · عقد D1) · showroom 38 · log-filters 40. ⚠️ ما اتجرّبش على شوبيفاي/D1 حقيقيين.

## 🏬 v4.9.0 — مسار الشو روم: Delivered/Returned مباشرة من Ready بعد Fulfillment (طلب أحمد 25-11-2026)

**كله إضافي — مفيش اسم قديم اتغيّر.** الواجهة (تاب «🏬 الشو روم») في `Delivery-COD-Operations-Center` v2.17.0 — **انشر الـ Worker قبل الصفحة** (`ECO_WORKERS.orderStatus.min = 4.9.0`).

| الجديد | بيعمل إيه |
|---|---|
| `update_status` + `flow:'showroom'` | `Delivered`/`Returned` بس (غير كده 400). الـ Worker بيعيد قراءة الأوردر ويحكم بـ `showroomIneligibility`: S1=`Ready` · S2 فاضي · `custom.zone` و`custom.courier` شو روم (تطبيع: بلا حروف كبيرة/`_`/مسافات) · مش ملغي. غير المؤهل = error بسببه بلا أي كتابة. **بيتخطّى `TRANSITION_RULES`** (Ready → Delivered مش فيها) — بدون `flow` الانتقال لسه ممنوع (بند في الفحص) |
| `search_showroom_orders` (POST) | الأوردرات المؤهلة (Ready + zone + courier، S2 الفاضي بيتفلتر في الـ Worker لأن شوبيفاي مابتبحثش على ميتافيلد فاضي) — قراءة بحتة |
| `order_statuses` → `zone` | حقل جديد مضاف (الواجهة بتحكم بيه للعرض) |
| `extra.flow='showroom'` | مفتاح **مضاف** على صفوف D1 + «🏬» في `notes` |

- 🔴 **الـ Fulfillment قبل أي كتابة وfail-closed** (`fulfillBeforeWrite`): FO مفتوح ← `fulfillmentCreate`؛ مفيش FO مفتوح والأوردر `FULFILLED` ← تخطّي (إعادة محاولة آمنة)؛ غير كده (FO على hold مثلاً) ← **error بلا أي تغيير**. **عكس `Shipped` العادي** (الحالة الأول وفشل الـ fulfillment warning) — هنا الأوردر لسه `Ready` فإعادة المحاولة آمنة. `Returned`: fulfillment ← `orderCancel(restock)` ← الحالة، عشان event الـ Fulfillment يظهر على الأوردر (طلب أحمد). `pickup_date` **ماتكتبش** (قرار أحمد). `package_whereabouts` زي المسار العادي.
- ✅ **عقد التحصيل ما اتغيّرش:** `targetLabel` · `courier` · `result` · `timestamp` بنفس القيم؛ `extra.courier` = قيمة `custom.courier` **الفعلية على الأوردر** (مش اللي الواجهة بعتته). متأكَّد من `§TODAY-IMPORT` في `cod-payment-center` (25-11-2026): مابيقراش `s1Before` ولا `field`، فصف Delivered/Showroom بيظهر في تسليمات اليوم.
- ⛔ **S1 فقط.** S2 مؤجّل (مفيش `Delivered` في S2 أصلاً).
- ✅ الفحص: `node --no-warnings showroom-check.mjs` (**37** — الـ Worker الفعلي على Shopify/D1 وهميين: الأهلية · ترتيب الأفعال · fail-closed · idempotency · عقد D1) · `log-filters-check.mjs` 40. ⚠️ **ما اتجرّبش على شوبيفاي حقيقية** — أول أوردر شو روم حقيقي بعد النشر هو الاختبار (اتأكد إن event الـ Fulfillment ظاهر).

## 🆕 v4.8.0 — فلاتر السجل على معيار الجداول v8.6.0 (طلب أحمد 18-11-2026)

الواجهة (صفحة المركز) حوّلت تاب «سجل العمليات» لفلاتر رأس العمود (`html-builder` v9.1.0)، فالـ Worker اتزوّد بالباقي. **كله إضافي — الأسماء القديمة
ما اتغيّرتش ولا الصفوف ولا `extra`.** الفحص: `node --no-warnings log-filters-check.mjs` (٣٩ بند على SQLite حقيقي — `node:sqlite`).

| الجديد | بيعمل إيه |
|---|---|
| `orders=a,b` | توكنز أرقام أوردرات — OR، تطابق جزئي على `order_name`، أرقام بس (عربي ← إنجليزي، أي حرف تاني بيتشال، حد ٥٠) |
| `timeFrom=HH:MM` · `timeTo=HH:MM` | وقت اليوم **بتوقيت القاهرة** (inclusive) — بيتحسب في SQL بإزاحة **كل صف** (صيفي/شتوي) من جدول تحوّلات بيتبني من `Intl` مرة لكل isolate (`cairoTransitions()`، ٢٠٢٠ ← +٣ سنين). «من» بعد «إلى» = صفر نتايج |
| `okIn/okFrom/okTo` · `warn…` · `err…` | عدّادات الدفعة (✓/⚠/✗) — القوايم بتغلب النطاق. **بتتجمّع على الدفعة كلها** (`batchId`، أو `single-<id>` للصف بلا دفعة) بغض النظر عن باقي الفلاتر، `err` = أي نتيجة مش success/warning (نفس عدّ الواجهة) |
| `sortKey` ∈ `time · n · ok · warn · err` | الوقت بدقيقة اليوم · `n` عدد أوردرات الدفعة · ✓/⚠/✗ بـ`JOIN` على `BATCH_AGG_SQL` وترتيب ثانوي بآخر طابع للدفعة عشان صفوفها تفضل متجاورة (الواجهة بتجمّع بالتجاور) |
| `get_logs` → `batchStats` | `{ batchId: { n, ok, warn, err } }` للدفعات الظاهرة — عدّادات الدفعة **الكاملة** حتى لو متقسّمة على صفحتين أو متفلترة (`batchSizes` فضلت توافقًا) |
| `get_log_suggest?q=&exclude=` | أحدث ١٠ أسماء أوردرات مطابقة لآخر جزء مكتوب + `count` عملياته + `total` — بيستثني `exclude` |
| `get_log_num_values?field=ok\|warn\|err` | القيم الموجودة + عدد الدفعات لكل قيمة (allow-list صريحة — `field` بره القايمة = 400) |

- 🔴 **`jx()` بدل `json_extract(extra, …)` الخام** في كل فلاتر السجل والترتيب (`json_valid` الأول): صف `extra` باظ كان بيرمي `malformed JSON` ويوقّع الاستعلام كله.
- ⚠️ **`result=` و`search=` لسه بيشتغلوا** لكن **مفيش لهم واجهة** — فلتر «النتيجة» اتشال من الصفحة (النتيجة بتختلف جوّه الدفعة الواحدة)، واتبدّل بعدّادات ✓/⚠/✗.
- ⚠️ **تكلفة:** فلاتر/ترتيب العدّادات بتعمل تجميع على `logs` للأداة كلها (`tool = 'order_status'`) في كل نداء — مقبول على حجمها الحالي (~١١–٢٠ ألف صف)، وبيتشاف في `observability` لو كبّر. مفيش فهرس جديد.
- ⚠️ **ما اتجرّبش على D1 حقيقي** — الفحص على SQLite محلي بنفس الـ SQL. أول نشر هو الاختبار الفعلي (والحارس `ECO_WORKERS.orderStatus.min = 4.8.0` في المركز بيسمّي الأداة لو الـ Worker أقدم).

## 🔴 الطبقة ٥ — الحارس الديناميكي لقيم اللوج (24-09-2026 · v4.7.1)

`check-log-values.mjs` اتستبدل بالنسخة المصلَّحة (`ecommoda-worker-builder`
Step 7): النسخة القديمة كانت بتدوّر على `type:` بنقطتين بس، فـ object
shorthand (`{ tool, type }`) كان بيعدّي في صمت وبيدّي `exit 0` وهو شايف جزء
من القيم بس. الأداة دي **مالهاش** الفخ ده أصلًا — التلات نداءات
(`login`/`logout`/`update`) كلهم `type:` نص ثابت صريح، ومفيش `writeLogsBatch`
ولا أنكور تاني في الملف.

**اتنفّذ:**
- `LOG_REGISTRY` (§LOG-REG فوق `writeLog` في `index.js`) — `order_status`:
  `login` · `logout` · `update`، مبني من `log-values.json`.
- `writeLog` بقى بيكتب الصف **دايمًا**، ويعلّم `extra._unregistered = true`
  + UPSERT صامت في `log_value_alerts` (جدول مشترك على مستوى الستاك، اتعمل
  قبل كده — ما اتعملش هنا `CREATE TABLE`) لو الزوج `(tool, type)` مش مسجّل.
  **مفيش رفض كتابة أبدًا.**
- `dynamicTypes` فضلت فاضية في `log-values.json` — مفيش قيمة `type` بتتحسب
  وقت التشغيل في الملف ده.
- `node check-log-values.mjs` بعد التحديث: **exit 0** (٣ قيمة مسجّلة · ٣
  مستخدمة · صفر تحذيرات).
🔴 **معلّق ومطلوب قبل أي طباعة مانفيست جديدة — Promote للـ Worker v4.7.0.**
من غيره الواجهة v4.6.0 هتولّع «الـ Worker نسخة قديمة» (`MIN_WORKER_VERSION = 4.7.0`)
و**الأخطر**: لو حد طبع من واجهة قديمة متكاشة في متصفح، الورقة هتخرج بأرقام
الفلوس الغلط تاني وصفر خطأ في الكونسول. ⚠️ والتحقق بعد الـ Promote **مش** إن
الورقة طلعت: افتح مانفيست فيه أوردر استرجاع واحد على الأقل وتأكد إن الرقم
**بالسالب** وإن عمود «نوع الأوردر» بيقول «استرجاع».

🔴 **ومعلّق كمان من 16-09-2026 — تدوير `WORKER_SECRET` لمجموعة
`delivery_cod_ops`** (قرار الدمج تحت مركز الشحن والتحصيل · القسم 🔗 فوق).
من غيره `order-status.html` في المركز بترجّع `401` على كل نداء. ⚠️ والرابط
القديم بتاع الأداة دي هيحتاج القيمة الجديدة كمان.

🔴 (قديم — اتنفّذ في المهارة v1.8.0+؛ التعديلات الجديدة المطلوبة في `skills-updates-2026-12-03.md`) **٤ تعديلات كانت مطلوبة في المهارات** — التفاصيل والصياغة الجاهزة في
`skills-updates-2026-09-08.md` و`skills-updates-2026-09-15.md` (تتنفّذ في
جلسة منفصلة):
1. `order-lifecycle` §2.2 — `S2: In-Return → Ready` (قرار جديد، مطبَّق هنا)
2. `order-lifecycle` Rule 5 · §1.3 · §4 — إلغاء الـ Fulfillment في لوب إعادة التسليم
3. `order-lifecycle` §1.5 — «لا يوجد سبب» اتشالت واتستبدلت بـ «العميل رفض ذكر السبب»
4. `order-lifecycle` `references/package-whereabouts.md` §5 — تسجيل الأداة دي
   كرابع مصدر (best-effort، كل الأوردرات بغض النظر عن `zone`) — قرار أحمد
   15-09-2026، مطبَّق هنا (v4.6.0)

> بصمة الـ Worker منقولة **زي ما هي** من بلوك الرأس في الكود المنشور — النقل
> ماغيّرش سطر واحد في `index.js`، فالبصمة تفضل على تاريخها الحقيقي.
> `index.html` اتختم في النقل نفسه (Step 6 بيعتبر «النقل لـ git» سبب حقيقي).
> و`v1.0.0` معناها **«ما قبل النظام»** (Step 5) — **مش** شهادة إن الواجهة
> اتراجعت على html-builder v1.0.0. الواجهة ما اتفتحتش للمراجعة في النقل ده.

## مسائل مفتوحة

- **`S1: In-Return → Ready` — سؤال مفتوح.** النظير في S2 اتفتح في v4.5.0
  بقرار صريح؛ نظيره في S1 (أوردر راجع من بوسطة يرجع لدورة تسليم جديدة بدل
  ما يتقفل Returned) **مش** في الجدول المعتمد ولا اتقرر. لو الرد أيوه،
  التعديل سطر واحد في `Ready.s1From` + `TRANSITION_SOURCES['S1:Ready']`
  في الملفين.
- **قايمة `custom.return_manual_reason` فيها ٣ قيم بس** والتوزيع الفعلي
  ٥٢/٥٠/٤٠ — بصمة قايمة أصغر من الواقع، ومفيهاش عيلة أسباب الـ RTO
  (لا يرد · العنوان غلط · تأجيل) اللي موجودة في قايمة الإلغاء. أحمد بيفكّر
  فيها (08-09-2026) — **ممنوع** بناء أي KPI على أسباب الإرجاع لحد ما تتحسم.
- **زرار الخروج هو اسم الموظف نفسه** (١٣٨ دخول مقابل ٢ خروج) ولسه بـ
  `confirm()` أصلي. أحمد هيعيد تصميم الجزء ده بالكامل في المهارة لاحقًا —
  متلمسوش قبل كده (قرار 08-09-2026).
- **صفر اختصارات كيبورد في مسار التشغيل الأساسي** — **مقصود** (قرار أحمد
  08-09-2026). الاستثناء الوحيد المضاف في v4.5.0: `Enter`/`Esc` على نافذة
  ملخص التحديث، عشان أول سكانة بعد الدفعة ماتضيعش.
- ✅ **(اتعمل في v4.5.0)** شكل `checks` في `?action=diag` بقى مصفوفة
  `[{ ok, label, detail }]` — **مع الإبقاء على المفاتيح القديمة** فترة
  انتقالية عشان أي واجهة متكاشة في متصفح موظف ما تكسرش.
- ✅ **(اتأكد 15-09-2026 من سكرين شوت داشبورد كلاودفلير، تاريخ التنفيذ الفعلي
  مش معروف)** `Build watch paths` **مضيّق فعلاً** لـ `index.js` +
  `wrangler.toml` — كان هنا موثّق غلط إنه لسه `*` الافتراضي. أي ملف جديد
  الـ Worker يعتمد عليه لازم **يتضاف للقايمة يدويًا** — التضييق مش بيتوسّع
  لوحده، وملف منسي هنا = تعديل عليه مايعملش build من غير أي تحذير.
- ✅ **(اتعمل في v4.4.0)** معيار #28 — `WORKER URL` و`ADMIN WORKER URL` بقوا
  constants في `§CONFIG`. قيمة `ADMIN_WORKER_URL` من `ecommoda-constants` §5b
  (`employees-admin-panel-worker`).
آخر تحديث: 28-12-2026 — v4.14.0 (مطابقة worker-builder v4.6.1: checker v3.2 · OAuth retry · `extensions.cost` في `shopifyGQL` · سطري Custom App/API version في `diag` — صفر تغيير منطق)

آخر تحديث: 16-09-2026 — v4.7.0/v4.6.0 (عمود COD في المانفيست بقى `totalOutstandingSet` موقّع · عمود «نوع الأوردر» · `missing[]` · مجموع تلاتي)

🔗 16-09-2026 — **الأداة اندمجت تحت `Delivery-COD-Operations-Center`**
(`order-status.html`): دخول واحد وسر واحد للمركز. **صفر تعديل في `index.js`
وصفر تعديل في `index.html` هنا** — نسخة المركز **كانت متولّدة** من الملف ده (⚠️ اتلغى 18-11-2026: الواجهة هنا اتحذفت). التفاصيل
والمطلوب في القسم 🔗 أول الملف.

🔴 18-11-2026 — 15:10 — **v4.8.0 + الريبو بقى Worker وبس**: `index.html` اتحذف (الواجهة النسخة الوحيدة في `Delivery-COD-Operations-Center`، هب الشحن v2.6.0 — تاب السجل على html-builder v9.1.0) · فلاتر سجل جديدة (`orders` · `timeFrom/To` · عدّادات ✓/⚠/✗ · `batchStats` · `get_log_suggest` · `get_log_num_values`) · `jx()` بدل `json_extract` الخام.

</div>

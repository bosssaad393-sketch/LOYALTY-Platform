// The till's switchable modules (Saad, 13 Dec 2026: "agile, easy to add and delete in the future").
// Each feature is one key here. A venue turns features off in venues.till_features (migration 0048): a JSON object
// such as {"discounts": false}. A key the venue never set is ON. To add a feature: add a key here, check it in its
// route and its button; to remove one: delete the key and its files. Nothing else needs to change.

export const TILL_FEATURES = {
  vat: { en: "VAT on bills and tax-invoice receipts", ar: "ضريبة القيمة المضافة والفواتير الضريبية" },
  receipts: { en: "Printed bills and receipts", ar: "طباعة الفواتير والإيصالات" },
  discounts: { en: "Discounts (manager PIN)", ar: "الخصومات (رمز المدير)" },
  voids: { en: "Void a dish (manager PIN)", ar: "إلغاء صنف (رمز المدير)" },
  split: { en: "Split and part payments, cash change", ar: "تقسيم الفاتورة والدفع الجزئي والباقي" },
  shifts: { en: "Shifts, cash in/out, X and Z reports", ar: "الورديات والنقد والتقارير" },
  floor: { en: "Floor plan with zones, named bills and guests", ar: "مخطط الصالة بالمناطق وأسماء الفواتير وعدد الضيوف" },
  stock: { en: "Stock and recipes: served dishes use stock, low-stock warning, auto sold out", ar: "المخزون والوصفات: خصم الأطباق المقدمة وتنبيه نقص المخزون ونفاد تلقائي" },
  reservations: { en: "Reservations: phone bookings, held tables, seat guests", ar: "الحجوزات: حجز بالهاتف وحجز الطاولات وإجلاس الضيوف" },
  upsell: { en: "Suggest dishes guests often order together, and show the kitchen wait", ar: "اقتراح الأطباق التي تُطلب معاً عادةً، وعرض وقت انتظار المطبخ" },
} as const;

export type TillFeature = keyof typeof TILL_FEATURES;
export const FEATURE_KEYS = Object.keys(TILL_FEATURES) as TillFeature[];
export type FeatureFlags = Record<TillFeature, boolean>;

/** The venue's switches, every unknown or missing key ON. Anything that is not a plain object means "all on". */
export function featureFlags(stored: unknown): FeatureFlags {
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURE_KEYS.map((k) => [k, raw[k] !== false])) as FeatureFlags;
}

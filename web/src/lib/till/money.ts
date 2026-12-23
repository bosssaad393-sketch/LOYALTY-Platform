// The till's money rules (migration 0048), with no database: the bill after voids and discounts, the VAT in it,
// the change for cash, and the cashier's end-of-shift (Z) report. Money is integer fils (BHD 1.500 = 1500).

export type Tax = { rateBp: number | null; inclusive: boolean };
export const NO_TAX: Tax = { rateBp: null, inclusive: true };

export type Adjustment = {
  id: string;
  kind: "discount" | "void";
  amountFils: number | null;
  percentBp: number | null;
  itemName: string | null;
  priceFils: number | null;
  qty: number | null;
  reason: string;
  removed: boolean;
};

export type Bill = {
  /** What the dishes on the bill come to, before anything is taken off. */
  subtotalFils: number;
  /** Dishes taken off the bill (voided). */
  voidFils: number;
  /** Discounts, never more than what is left after voids. */
  discountFils: number;
  /** VAT in (or added to) the bill. 0 when the venue has no VAT rate. */
  vatFils: number;
  /** What the guest pays. */
  totalFils: number;
  /** The total without VAT, for the tax invoice. */
  netFils: number;
  rateBp: number | null;
  inclusive: boolean;
};

/** VAT that sits inside an amount that already includes it (Bahrain: 10% of the price before VAT = 1/11 of the price). */
export const vatInside = (grossFils: number, rateBp: number) => Math.round((grossFils * rateBp) / (10000 + rateBp));
/** VAT added on top of an amount without it. */
export const vatOnTop = (netFils: number, rateBp: number) => Math.round((netFils * rateBp) / 10000);

/**
 * The bill. Voids come off first, then discounts: a fixed amount, or a percent of what is left after voids (several
 * percents each work on that same amount, so 10% + 10% is 20%, never compounding in a way staff cannot check).
 * Discounts never take the bill below zero. VAT is worked out on what is left.
 */
export function billFor(linesFils: number, adjustments: Adjustment[], tax: Tax = NO_TAX): Bill {
  const live = adjustments.filter((a) => !a.removed);
  const subtotalFils = Math.max(0, Math.round(linesFils));
  const voidFils = Math.min(subtotalFils, live.filter((a) => a.kind === "void").reduce((s, a) => s + (a.amountFils ?? 0), 0));
  const afterVoids = subtotalFils - voidFils;
  const wanted = live
    .filter((a) => a.kind === "discount")
    .reduce((s, a) => s + (a.percentBp != null ? Math.round((afterVoids * a.percentBp) / 10000) : a.amountFils ?? 0), 0);
  const discountFils = Math.min(afterVoids, wanted);
  const left = afterVoids - discountFils;
  const rate = tax.rateBp && tax.rateBp > 0 ? tax.rateBp : null;
  let vatFils = 0;
  let totalFils = left;
  if (rate) {
    if (tax.inclusive) vatFils = vatInside(left, rate);
    else {
      vatFils = vatOnTop(left, rate);
      totalFils = left + vatFils;
    }
  }
  return { subtotalFils, voidFils, discountFils, vatFils, totalFils, netFils: totalFils - vatFils, rateBp: rate, inclusive: tax.inclusive };
}

/** The change for a cash payment, or null when the guest handed over less than they are paying. */
export function changeFor(amountFils: number, tenderedFils: number | null | undefined): number | null {
  if (tenderedFils == null) return 0;
  return tenderedFils >= amountFils ? tenderedFils - amountFils : null;
}

/**
 * Splits a balance into `ways` equal parts, the odd fils going on the first parts, so the parts always add up to the
 * balance exactly (BHD 10.000 three ways = 3.334 + 3.333 + 3.333).
 */
export function splitEven(balanceFils: number, ways: number): number[] {
  const n = Math.max(1, Math.min(20, Math.floor(ways)));
  const base = Math.floor(balanceFils / n);
  const odd = balanceFils - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < odd ? 1 : 0));
}

/**
 * How a payment at the till was taken. Talabat and Keeta are paid through the delivery app. Voucher and gift card come
 * off a code's balance, debt goes on a named guest's account (paid back later), cheque and wallet are recorded as given
 * (migration 0064).
 */
export const PAY_METHODS = ["cash", "card", "benefit", "talabat", "keeta", "voucher", "gift", "debt", "cheque", "wallet"] as const;
export type PayMethodTill = (typeof PAY_METHODS)[number];

export type ShiftTotals = {
  floatFils: number;
  byMethod: Record<PayMethodTill | "online", number>;
  cashInFils: number;
  cashOutFils: number;
  /** Cash that should be in the drawer: float + cash taken + cash in - cash out. */
  expectedCashFils: number;
  countedCashFils: number | null;
  /** Tips taken with payments, by method. Not sales: they belong to the staff. Cash tips sit in the drawer. */
  tipsFils: number;
  tipsByMethod: Record<string, number>;
  /** Debts paid back in the shift, by method (0064). Not sales: the sale was counted when the bill went on the account. */
  debtPaidFils: number;
  debtPaidByMethod: Record<string, number>;
  /** Counted minus expected: negative = cash short, positive = cash over. Null until the cash is counted. */
  overShortFils: number | null;
  bills: number;
  salesFils: number;
  discountFils: number;
  voidFils: number;
  vatFils: number;
};

/**
 * The shift report: the X report while the shift is open, the Z report once it is closed with the counted cash.
 * `bills` are the tabs closed in the shift, with the bill as it was when closed.
 */
export function shiftTotals(input: {
  floatFils: number;
  payments: { method: string; amountFils: number; tipFils?: number }[];
  /** Debts paid back at the till in this shift (0064). */
  debtPaid?: { method: string; amountFils: number }[];
  onlineFils?: number;
  moves: { kind: "in" | "out"; amountFils: number }[];
  bills: { totalFils: number; discountFils: number; voidFils: number; vatFils: number }[];
  countedCashFils?: number | null;
}): ShiftTotals {
  const byMethod = { ...Object.fromEntries(PAY_METHODS.map((m) => [m, 0])), online: input.onlineFils ?? 0 } as ShiftTotals["byMethod"];
  const tipsByMethod: Record<string, number> = {};
  const debtPaidByMethod: Record<string, number> = {};
  for (const p of input.payments) {
    if (p.method in byMethod) byMethod[p.method as PayMethodTill] += p.amountFils;
    if (p.tipFils) tipsByMethod[p.method] = (tipsByMethod[p.method] ?? 0) + p.tipFils;
  }
  for (const d of input.debtPaid ?? []) debtPaidByMethod[d.method] = (debtPaidByMethod[d.method] ?? 0) + d.amountFils;
  const total = (r: Record<string, number>) => Object.values(r).reduce((s, v) => s + v, 0);
  const cashInFils = input.moves.filter((m) => m.kind === "in").reduce((s, m) => s + m.amountFils, 0);
  const cashOutFils = input.moves.filter((m) => m.kind === "out").reduce((s, m) => s + m.amountFils, 0);
  // Cash tips and debts paid back in cash are in the drawer too.
  const expectedCashFils = input.floatFils + byMethod.cash + (tipsByMethod.cash ?? 0) + (debtPaidByMethod.cash ?? 0) + cashInFils - cashOutFils;
  const counted = input.countedCashFils ?? null;
  const sum = (k: "totalFils" | "discountFils" | "voidFils" | "vatFils") => input.bills.reduce((s, b) => s + b[k], 0);
  return {
    floatFils: input.floatFils,
    byMethod,
    cashInFils,
    cashOutFils,
    expectedCashFils,
    countedCashFils: counted,
    tipsFils: total(tipsByMethod),
    tipsByMethod,
    debtPaidFils: total(debtPaidByMethod),
    debtPaidByMethod,
    overShortFils: counted == null ? null : counted - expectedCashFils,
    bills: input.bills.length,
    salesFils: sum("totalFils"),
    discountFils: sum("discountFils"),
    voidFils: sum("voidFils"),
    vatFils: sum("vatFils"),
  };
}

/**
 * One payment on the payment screen, before it is taken: what is left on the bill after it, and the change for cash.
 * Cash handed over must cover the amount and the tip; other methods have no change. `error` says why it cannot go yet.
 */
export function payPreview(p: { balanceFils: number; amountFils: number; tipFils?: number; tenderedFils?: number | null; cash: boolean }):
  { leftFils: number; changeFils: number; error: null | "amount" | "over" | "short" } {
  const tip = Math.max(0, p.tipFils ?? 0);
  const leftFils = p.balanceFils - p.amountFils;
  if (!(p.amountFils > 0)) return { leftFils: p.balanceFils, changeFils: 0, error: "amount" };
  if (leftFils < 0) return { leftFils, changeFils: 0, error: "over" };
  const change = p.cash ? changeFor(p.amountFils + tip, p.tenderedFils ?? null) : 0;
  return change == null ? { leftFils, changeFils: 0, error: "short" } : { leftFils, changeFils: change, error: null };
}

/** How much of the bill a voucher or gift card pays: all of it when the card has enough, else what is on the card. */
export const fromBalance = (cardFils: number, wantFils: number) => Math.max(0, Math.min(cardFils, wantFils));

/** "BHD 1.500" style, three decimals as Bahrain prints money. */
export const bhd = (fils: number) => `${fils < 0 ? "-" : ""}${(Math.abs(fils) / 1000).toFixed(3)}`;

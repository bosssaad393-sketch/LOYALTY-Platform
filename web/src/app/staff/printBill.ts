/**
 * Prints a tab's bill on the handheld's own 58 mm printer (Sunmi V2s) through the free RawBT print service; with no
 * RawBT, or on another phone, the browser's print page opens instead (the same bill, sized for the paper).
 * Used by waiter mode and the Staff Device app.
 */
export async function printBill(tabId: string): Promise<void> {
  const res = await fetch("/api/staff/board/bill-print", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tabId }) }).catch(() => null);
  const j = res && res.ok ? await res.json().catch(() => null) : null;
  if (j?.b64 && /Android/i.test(navigator.userAgent)) window.location.href = `rawbt:base64,${j.b64}`;
  else window.open(`/staff/receipt/${tabId}?print=1`, "_blank");
}

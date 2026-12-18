-- 0057: the venue's own BenefitPay QR on the till and the printed bill (Saad, 2026-12-18: "can we make a BenefitPay
-- button or do we need an API key from Benefit?"). No API and no key: the venue uploads the merchant QR it already has
-- (the sticker by the counter, or the image in its BenefitPay merchant app). The guest scans it with their bank app, the
-- cashier checks the money arrived in the merchant app and closes the bill as BenefitPay, which the shift's X and Z
-- reports count. An automatic BenefitPay or Tap link that confirms the payment by itself comes later (merchant terms).
-- Additive only. Safe to run twice. Run after 0056, on the client's OWN database, after a backup.

alter table venues add column if not exists benefit_qr_url text;
do $$
begin
  alter table venues add constraint venues_benefit_qr_check check (benefit_qr_url is null or length(benefit_qr_url) <= 900000);
exception when duplicate_object then null;
end $$;

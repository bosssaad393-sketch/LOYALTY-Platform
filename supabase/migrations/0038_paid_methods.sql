-- 0038: how a tab was paid at the till, chosen by staff when they close it.
--
-- * tabs.paid_method gains 'card' (the venue's own card machine) and 'benefit' (BenefitPay), next to 'cash',
--   'tap' (paid online through the guest's phone) and 'mixed' (part online, the rest at the till).
-- The amount is not checked against any machine: it records what the cashier says they took.
-- Safe to run twice. Run after 0037, on the client's OWN database, after a backup.

alter table tabs drop constraint if exists tabs_paid_method_check;
alter table tabs add constraint tabs_paid_method_check check (paid_method in ('cash', 'card', 'benefit', 'tap', 'mixed'));

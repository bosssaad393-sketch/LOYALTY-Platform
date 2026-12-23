-- 0067: an HR login (Al Roshinah, 22 Dec 2026). The HR department signs in with its own 6-digit PIN and sees the HR
-- dashboard only: no sales, no menu, no team, no till. The owner adds it under Team like any other login.
-- Additive only. Safe to run twice. Run after 0066.
alter type staff_role add value if not exists 'hr';

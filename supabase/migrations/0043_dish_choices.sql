-- A dish can ask the guest to choose one option when ordering ("Crispy" / "Not crispy") (Saad, 2026-12-08).
-- choices = [{"en": "Crispy", "ar": "..."}, ...]; null = the dish asks nothing. The choice travels in the line's note.
alter table menu_items add column if not exists choices jsonb;

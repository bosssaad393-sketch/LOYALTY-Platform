-- 0051: stock and recipes on the till (Al Roshinah replacing INVO, 2026-12-13).
--
-- * stock_items: what the venue keeps (eggs, milk, tea, coal...), its unit, how much is on hand, and the level at which
--   the till warns "low". auto_sold_out: when it runs out, the dishes that use it are marked sold out on every menu.
-- * recipe_lines: how much of each stock item one portion of a dish uses (Shakshooka = 3 eggs + 100 g tomato).
-- * stock_moves: every change, for the owner to check: a sale (a served round), a delivery received, waste, a count.
--   A served round is taken off stock once (the unique index), however many times serve is pressed.
-- Additive only. Safe to run twice. Run after 0050, on the client's OWN database, after a backup.

create table if not exists stock_items (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references venues(id) on delete cascade,
  name          text not null check (length(name) between 1 and 60),
  unit          text not null default 'pcs' check (unit in ('pcs', 'g', 'kg', 'ml', 'l', 'pack')),
  on_hand       numeric(12, 3) not null default 0,
  low_at        numeric(12, 3) check (low_at is null or low_at >= 0),
  auto_sold_out boolean not null default true,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (venue_id, name)
);

create table if not exists recipe_lines (
  id       uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  item_id  uuid not null references menu_items(id) on delete cascade,
  stock_id uuid not null references stock_items(id) on delete cascade,
  qty      numeric(12, 3) not null check (qty > 0 and qty <= 100000),
  unique (item_id, stock_id)
);
create index if not exists recipe_lines_venue_idx on recipe_lines (venue_id, item_id);

create table if not exists stock_moves (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references venues(id) on delete cascade,
  stock_id   uuid not null references stock_items(id) on delete cascade,
  kind       text not null check (kind in ('sale', 'receive', 'waste', 'count')),
  delta      numeric(12, 3) not null,
  order_id   uuid references orders(id) on delete set null,
  note       text check (note is null or length(note) <= 120),
  staff_id   uuid references staff_users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists stock_moves_sale_once on stock_moves (order_id, stock_id) where kind = 'sale';
create index if not exists stock_moves_venue_idx on stock_moves (venue_id, created_at);

alter table stock_items enable row level security;
alter table recipe_lines enable row level security;
alter table stock_moves enable row level security;

-- ============================================================================
-- Deck OnePiece — schéma Supabase
-- ============================================================================
-- À appliquer APRÈS supabase/schema-compte-central.sql (`user_id` référence
-- public.users). Même principe que les autres sites : chaque ligne appartient
-- à un compte, et la RLS ne laisse voir et modifier que la sienne.
--
-- Deux tables distinctes, volontairement :
--   onepiece_cartes : ce qu'on POSSÈDE (avec le nombre d'exemplaires)
--   onepiece_deck   : ce qu'on VEUT METTRE dans son deck. Une carte peut être
--                     dans le deck sans être encore possédée (on la cherche).
--
-- `code` est l'identifiant imprimé sur la carte (OP18-044) : c'est ce que
-- l'OCR sait lire. Le nom est indicatif, jamais utilisé comme clé.
-- ============================================================================

create table public.onepiece_cartes (
  user_id   uuid not null references public.users(id) on delete cascade,
  code      text not null check (code ~ '^[A-Z]{1,3}[0-9]{2}-[0-9]{3}$'),
  nom       text,
  quantite  integer not null default 1 check (quantite >= 1),
  cree_le   timestamptz not null default now(),
  maj_le    timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.onepiece_cartes enable row level security;
create policy "onepiece_cartes : soi-même" on public.onepiece_cartes
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table public.onepiece_deck (
  user_id   uuid not null references public.users(id) on delete cascade,
  code      text not null check (code ~ '^[A-Z]{1,3}[0-9]{2}-[0-9]{3}$'),
  nom       text,
  -- Règle du jeu : au plus 4 exemplaires d'une même carte dans un deck.
  quantite  integer not null default 1 check (quantite between 1 and 4),
  cree_le   timestamptz not null default now(),
  maj_le    timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.onepiece_deck enable row level security;
create policy "onepiece_deck : soi-même" on public.onepiece_deck
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

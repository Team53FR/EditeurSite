-- ============================================================================
-- Deck OnePiece — schéma Supabase
-- ============================================================================
-- À exécuter dans l'éditeur SQL de Supabase (projet SiteWeb), APRÈS
-- supabase/schema-compte-central.sql (`user_id` référence public.users).
--
-- Une seule table : « Mon deck », les cartes que l'on possède, avec leur
-- nombre d'exemplaires. Chaque ligne appartient à un compte, et la RLS ne
-- laisse voir et modifier que les siennes.
--
-- `code` est l'identifiant imprimé sur la carte (OP18-044). Le nom est
-- indicatif (celui du catalogue), jamais utilisé comme clé.
--
-- Rejouable sans risque : rien n'est recréé ni effacé si la table existe.
-- ============================================================================

create table if not exists public.onepiece_cartes (
  user_id   uuid not null references public.users(id) on delete cascade,
  code      text not null check (code ~ '^[A-Z]{1,3}[0-9]{2}-[0-9]{3}$'),
  nom       text,
  quantite  integer not null default 1 check (quantite >= 1),
  cree_le   timestamptz not null default now(),
  maj_le    timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.onepiece_cartes enable row level security;

drop policy if exists "onepiece_cartes : soi-même" on public.onepiece_cartes;
create policy "onepiece_cartes : soi-même" on public.onepiece_cartes
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- L'API voit la nouvelle table sans attendre (sinon : « Could not find the
-- table ... in the schema cache »).
notify pgrst, 'reload schema';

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
-- `code` identifie la VARIANTE : le numéro imprimé (OP18-044), suivi au
-- besoin de la variante (OP18-061_p1 : illustration alternative, ST34-004_p1 :
-- SP), ou DON-001 pour une carte DON!!. Chaque variante est une carte à part
-- entière, avec son propre nombre d'exemplaires. Le nom est indicatif.
--
-- Rejouable sans risque : rien n'est recréé ni effacé si la table existe.
-- ============================================================================

create table if not exists public.onepiece_cartes (
  user_id   uuid not null references public.users(id) on delete cascade,
  code      text not null,
  nom       text,
  quantite  integer not null default 1 check (quantite >= 1),
  cree_le   timestamptz not null default now(),
  maj_le    timestamptz not null default now(),
  primary key (user_id, code)
);

-- La forme d'un identifiant de carte. Posée à part pour pouvoir l'élargir sur
-- une table déjà créée (c'est ce qu'a demandé l'arrivée des variantes).
alter table public.onepiece_cartes drop constraint if exists onepiece_cartes_code_check;
alter table public.onepiece_cartes add constraint onepiece_cartes_code_check
  check (code ~ '^[A-Z]{1,3}[0-9]{0,2}-[0-9]{3}(_[a-z][0-9]+)?$');

alter table public.onepiece_cartes enable row level security;

drop policy if exists "onepiece_cartes : soi-même" on public.onepiece_cartes;
create policy "onepiece_cartes : soi-même" on public.onepiece_cartes
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- L'API voit la nouvelle table sans attendre (sinon : « Could not find the
-- table ... in the schema cache »).
notify pgrst, 'reload schema';

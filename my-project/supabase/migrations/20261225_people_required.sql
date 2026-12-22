-- Second half of accounts. Run after the new app is live and the owner has signed in once:
-- it stops with an error, changing nothing, if there is no owner yet.
-- Run it before inviting anyone else: until then two people can't have the same quiz card.

do $$
declare
  me uuid := (select id from public.people where is_owner);
  t text;
begin
  if me is null then
    raise exception 'The owner has to sign in once first';
  end if;
  -- Rows the old app wrote after the owner signed in
  perform private.claim_unowned(me);
  foreach t in array array[
    'session_log', 'practice_items', 'goals', 'pattern_progress', 'tune_progress', 'quiz_cards',
    'quiz_days', 'reading_runs', 'assignments', 'coach_decisions', 'weekly_reviews'
  ] loop
    execute format('alter table public.%I alter column owner set not null', t);
  end loop;
end $$;

alter table public.quiz_cards drop constraint quiz_cards_card_key_key;
alter table public.quiz_days drop constraint quiz_days_pkey;
alter table public.quiz_days add constraint quiz_days_pkey primary key using index quiz_days_owner_key;
alter table public.pattern_progress drop constraint pattern_progress_pkey;
alter table public.pattern_progress add constraint pattern_progress_pkey primary key using index pattern_progress_owner_key;
alter table public.tune_progress drop constraint tune_progress_pkey;
alter table public.tune_progress add constraint tune_progress_pkey primary key using index tune_progress_owner_key;

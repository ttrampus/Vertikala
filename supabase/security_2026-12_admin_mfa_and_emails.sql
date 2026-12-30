-- ============================================================================
-- Vertikala — skrbniška dejanja zahtevajo MFA tudi v bazi + e-naslovi iz objav
-- ============================================================================
-- Idempotentno. Uporabljeno kot migracija "security_admin_mfa_and_emails".
--
-- 1) Doslej je MFA zahteval samo vmesnik (/admin). Kdor bi imel ukradeno geslo
--    skrbnika, je lahko prek API-ja brisal objave, tabore in člane brez kode.
--    Zdaj urejanje in brisanje TUJE vsebine zahteva is_admin_mfa(). Lastna
--    vsebina članov, branje in prepustnica (mfa_exempt) ostanejo, kot so bili.
-- 2) "BlogPost".created_by je hranil e-naslov avtorja in je javno berljiv.
-- ============================================================================

-- ── BlogPost ───────────────────────────────────────────────────────────────
drop policy if exists "Admins can delete any post" on public."BlogPost";
create policy "Admins can delete any post" on public."BlogPost"
  for delete to authenticated using (public.is_admin_mfa());

drop policy if exists "admins can update any post" on public."BlogPost";
create policy "admins can update any post" on public."BlogPost"
  for update to authenticated
  using (public.is_admin_mfa()) with check (public.is_admin_mfa());

-- ── ascents ────────────────────────────────────────────────────────────────
drop policy if exists "members delete own ascents" on public.ascents;
create policy "members delete own ascents" on public.ascents
  for delete to authenticated
  using (created_by_id = auth.uid() or public.is_admin_mfa());

drop policy if exists "owners and admins can update ascents" on public.ascents;
create policy "owners and admins can update ascents" on public.ascents
  for update to authenticated
  using (auth.uid() = created_by_id or public.is_admin_mfa())
  with check (auth.uid() = created_by_id or public.is_admin_mfa());

-- ── camps ──────────────────────────────────────────────────────────────────
drop policy if exists "admins can insert camps" on public.camps;
create policy "admins can insert camps" on public.camps
  for insert to authenticated
  with check (auth.uid() = created_by_id and public.is_admin_mfa());

drop policy if exists "owners and admins can update camps" on public.camps;
create policy "owners and admins can update camps" on public.camps
  for update to authenticated
  using (auth.uid() = created_by_id or public.is_admin_mfa())
  with check (auth.uid() = created_by_id or public.is_admin_mfa());

drop policy if exists "owners and admins can delete camps" on public.camps;
create policy "owners and admins can delete camps" on public.camps
  for delete to authenticated
  using (auth.uid() = created_by_id or public.is_admin_mfa());

-- ── site_content ───────────────────────────────────────────────────────────
drop policy if exists "admins can insert site content" on public.site_content;
create policy "admins can insert site content" on public.site_content
  for insert to authenticated with check (public.is_admin_mfa());

drop policy if exists "admins can update site content" on public.site_content;
create policy "admins can update site content" on public.site_content
  for update to authenticated
  using (public.is_admin_mfa()) with check (public.is_admin_mfa());

-- ── profile ────────────────────────────────────────────────────────────────
drop policy if exists "Admins can update any profile" on public.profile;
create policy "Admins can update any profile" on public.profile
  for update to authenticated
  using (public.is_admin_mfa()) with check (public.is_admin_mfa());

-- ── storage ────────────────────────────────────────────────────────────────
drop policy if exists "delete blog images: owner or admin" on storage.objects;
create policy "delete blog images: owner or admin" on storage.objects
  for delete to authenticated
  using (bucket_id = 'blog-images' and (owner = auth.uid() or public.is_admin_mfa()));

-- ── delete_account: brisanje DRUGEGA računa zahteva MFA ────────────────────
do $patch$
declare d text; marker text := '  if not v_is_self then' || chr(10) || '    if public.is_owner() then';
begin
  d := pg_get_functiondef('public.delete_account(uuid)'::regprocedure);
  if position('is_admin_mfa' in d) = 0 then
    if position(marker in d) = 0 then raise exception 'delete_account: marker not found'; end if;
    d := replace(d, marker,
      '  if not v_is_self then' || chr(10) ||
      '    if public.is_admin() and not public.is_admin_mfa() then' || chr(10) ||
      '      raise exception ''Za brisanje računa člana je potrebna dvostopenjska prijava (MFA).'';' || chr(10) ||
      '    end if;' || chr(10) ||
      '    if public.is_owner() then');
    execute d;
  end if;
end $patch$;

-- ── E-naslovi v objavah ────────────────────────────────────────────────────
-- Varovalka: tudi stara, odprta različica strani ne more več zapisati e-naslova
-- v javno berljiva stolpca. (Zasebni author_email ostane.)
create or replace function public.blogpost_strip_emails()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.created_by like '%@%' then new.created_by := null; end if;
  if new.author_name like '%@%' then new.author_name := 'Član kluba'; end if;
  return new;
end $$;
revoke all on function public.blogpost_strip_emails() from public, anon, authenticated;

update public."BlogPost" b
   set author_name = coalesce(nullif(trim(p.display_name), ''), 'Član kluba')
  from public.profile p
 where p.id::text = b.created_by_id and b.author_name like '%@%' and p.display_name not like '%@%';

update public."BlogPost" set created_by = null where created_by like '%@%';

drop trigger if exists blogpost_strip_emails on public."BlogPost";
create trigger blogpost_strip_emails before insert or update of created_by, author_name
  on public."BlogPost" for each row execute function public.blogpost_strip_emails();

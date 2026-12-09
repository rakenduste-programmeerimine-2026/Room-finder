-- Curriculum institutes (#118): each ASIO programme's university and institute,
-- from tlu.ee/erialad, matched to ASIO's catalogue by programme name and level.
--
-- #118 Decisions: "add them to the database" (a one-off scrape, no sync).
-- The key is ASIO's programme code or its base before the first "-" or space
-- (KAALB-1sõ → KAALB), as instituteOf in src/lib/curricula/institutes.ts reads it.
-- Fourteen rows are inferred from sibling programmes (#118 Unconfirmed decisions).

create table public.curriculum_institutes (
  code       text primary key,
  university text not null,
  institute  text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint curriculum_institutes_code_format
    check (char_length(code) between 1 and 32 and code = btrim(code)),
  constraint curriculum_institutes_university_format
    check (char_length(university) between 1 and 200 and university = btrim(university)),
  constraint curriculum_institutes_institute_format
    check (char_length(institute) between 1 and 200 and institute = btrim(institute))
);

comment on table public.curriculum_institutes is
  'University and institute per ASIO programme code (#118), from tlu.ee. Admins edit them.';

create trigger curriculum_institutes_set_updated_at
  before update on public.curriculum_institutes
  for each row execute function public.set_updated_at();

-- Real data, not sample data, so it lives here; an existing row is kept.
insert into public.curriculum_institutes (code, university, institute) values
  ('AIAJB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('AIAJD', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('AIAJM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('AIAOM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('AKIDM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('AKLB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('AKOB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('AKOM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('AKVKM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('BFAM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFFKR', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFFMM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFKEM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFMAD', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFMB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFNMM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFRB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('BFSMM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('DIDD', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('DTIDM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('DTITM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('DTLGM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('DTOSM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('DTSSM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('EKEB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('EKEOM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('EKESM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('EKKTM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('EKLND', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('EKLNM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('GRENB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('GRTKM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('GRVOM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HFPMB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIANB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIANM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIFIB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIFVM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIKTB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIKUD', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HIKVM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HILAB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HILAM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HILNM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HINKM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('HKIFR', 'Tallinna Ülikooli kolledž', 'Haapsalu kolledž'),
  ('HKKDR', 'Tallinna Ülikooli kolledž', 'Haapsalu kolledž'),
  ('HKKVM', 'Tallinna Ülikooli kolledž', 'Haapsalu kolledž'),
  ('HKLOR', 'Tallinna Ülikooli kolledž', 'Haapsalu kolledž'),
  ('HKTJR', 'Tallinna Ülikooli kolledž', 'Haapsalu kolledž'),
  ('HROHM', 'TLÜ', 'Haridusteaduste instituut'),
  ('HTVOM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('IFHTM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('IFIFB', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('IFIMM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('IFIOM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('IFITD', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('IFITM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('INITB', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('KAALB', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAALM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAANB', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAANM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAEIM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAEPB', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAEPM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAHJM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKHM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKLI', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKPB', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKPM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKTD', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAKTM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAMOM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KAPB', 'TLÜ', 'Haridusteaduste instituut'),
  ('KASPB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('KATHM', 'TLÜ', 'Haridusteaduste instituut'),
  ('KKLHB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('KKLSB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('KOAB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KOKJM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KORSB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KUIKB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('KUIKM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('KUKAM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KUKOM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KUKRB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KUKTM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('KUMMB', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('KUMUM', 'TLÜ', 'Balti filmi, meedia ja kunstide instituut'),
  ('MLBB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLBKD', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLBKM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLECD', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLGLMb', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLGLMf', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLGLMg', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLGLMk', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLKBD', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLKSB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLKSM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLLBk', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('MLMB', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('MLMOM', 'TLÜ', 'Digitehnoloogiate instituut'),
  ('PSMSM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSOKM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSOKMmil', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSOKMterv', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSPSB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSPSD', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('PSPSM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('RASLB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RASLD', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RASLM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIHKB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIPGB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIPOM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIRAM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIRIB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIRIM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('RIRPD', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('SKSLM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('SKVB', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('SKVOM', 'TLÜ', 'Humanitaarteaduste instituut'),
  ('STLKM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSEM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSPB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSPM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSTB', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSTD', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('STSTM', 'TLÜ', 'Ühiskonnateaduste instituut'),
  ('TPNM', 'TLÜ', 'Haridusteaduste instituut'),
  ('TPNR', 'TLÜ', 'Haridusteaduste instituut'),
  ('TSKB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('TSKOM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('TSRKB', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('TSRKM', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('TSTD', 'TLÜ', 'Loodus- ja terviseteaduste instituut'),
  ('TSTM', 'TLÜ', 'Loodus- ja terviseteaduste instituut')
on conflict (code) do nothing;

alter table public.curriculum_institutes enable row level security;

revoke all on table public.curriculum_institutes from anon, authenticated;
grant select on table public.curriculum_institutes to authenticated;
grant insert, delete on table public.curriculum_institutes to authenticated;
grant update (university, institute) on table public.curriculum_institutes to authenticated;

create policy "curriculum_institutes: signed-in users can read"
  on public.curriculum_institutes for select to authenticated
  using (true);

create policy "curriculum_institutes: admins can insert"
  on public.curriculum_institutes for insert to authenticated
  with check ((select public.is_admin()));

create policy "curriculum_institutes: admins can update"
  on public.curriculum_institutes for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "curriculum_institutes: admins can delete"
  on public.curriculum_institutes for delete to authenticated
  using ((select public.is_admin()));

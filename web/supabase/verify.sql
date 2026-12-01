-- Paste into the Supabase SQL editor after running schema.sql. Every row should show rls_enabled = true.
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       has_table_privilege('anon', c.oid, 'SELECT') as anon_can_select,
       has_table_privilege('anon', c.oid, 'INSERT') as anon_can_insert,
       has_table_privilege('service_role', c.oid, 'INSERT') as service_role_can_insert
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
-- Expected: telemetry, events: rls true, 1 policy, anon select true, anon insert false.
--           push_tokens: rls true, 0 policies (only the server reaches it), anon insert false.

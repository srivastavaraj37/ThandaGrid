-- Home readings are private. Run once in the Supabase SQL editor, after the website version that no longer reads
-- these tables from the browser is live. Safe to run again.
drop policy if exists "public read telemetry" on telemetry;
drop policy if exists "public read events" on events;
revoke all on telemetry, events, push_tokens from anon, authenticated;
-- Only the website's server (service role) can read or write them now.

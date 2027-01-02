import { Pool, types } from 'pg';

// Dates (usage and delivery days) as 'YYYY-MM-DD' strings, never shifted by the server's time zone
types.setTypeParser(1082, (value: string) => value);
import { logger } from '../utils/logger';

/**
 * Hermes's own Postgres (DATABASE_URL, Supabase in production): rate history, alert subscriptions, alert log and
 * a few settings. Without DATABASE_URL everything that needs it stays off and the rest of Hermes works as before.
 */

// The connection string's own sslmode would override the options below, so it is dropped here
function connectionString(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('sslmode');
  return parsed.toString();
}

function createPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const local = ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  const pool = new Pool({
    connectionString: connectionString(url),
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    // Encrypted. Supabase's pooler signs with its own CA, so the chain is not checked against Node's list.
    ssl: local ? false : { rejectUnauthorized: false },
  });
  pool.on('error', (error) => logger.warn(`Database error: ${error.message}`));
  return pool;
}

export const pool = createPool();

const SCHEMA = `
  create table if not exists rate_snapshots (
    route_id text not null,
    taken_at timestamptz not null,
    apy double precision not null,
    tvl_usd double precision not null,
    deposits double precision,
    token_value double precision,
    withdrawable double precision,
    primary key (route_id, taken_at)
  );
  alter table rate_snapshots add column if not exists safety_score double precision;

  -- A token's supply at each UTC day's close, for routes whose deposits are a token's whole supply (services/supply-history.ts)
  create table if not exists supply_history (
    route_id text not null,
    day date not null,
    supply double precision not null,
    source text not null,
    primary key (route_id, day)
  );

  create table if not exists app_settings (
    key text primary key,
    value text not null
  );

  -- The private beta gate came off at launch (14 Dec 2026): its claimed codes and its signing key go with it.
  drop table if exists access_claims;
  delete from app_settings where key = 'access_signing';

  create table if not exists push_subscriptions (
    endpoint text primary key,
    p256dh text not null,
    auth text not null,
    routes text[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  -- The routes the device's wallet holds, sent by the browser from Portfolio. Never the wallet itself.
  alter table push_subscriptions add column if not exists held text[] not null default '{}';

  -- Alerts by email: the address, confirmed from the link Hermes emails it, the token the browser and the links
  -- use, and the same two lists
  create table if not exists email_alerts (
    token text primary key,
    email text not null,
    confirmed boolean not null default false,
    routes text[] not null default '{}',
    held text[] not null default '{}',
    confirm_sent_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create index if not exists email_alerts_email on email_alerts (email);

  -- Alerts on Telegram: a link token made in Hermes, the chat that opened it with Tala, and the same two lists
  create table if not exists telegram_alerts (
    token text primary key,
    chat_id bigint unique,
    routes text[] not null default '{}',
    held text[] not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table if not exists alert_log (
    endpoint text not null,
    route_id text not null,
    kind text not null,
    sent_at timestamptz not null default now()
  );
  create index if not exists alert_log_recent on alert_log (endpoint, route_id, kind, sent_at desc);

  -- The admin dashboard (admin.hermesagg.xyz). What it can change without a redeploy, as JSON: 'global' and
  -- 'route:<id>' (services/controls.ts)
  create table if not exists admin_controls (
    key text primary key,
    value text not null,
    updated_at timestamptz not null default now(),
    updated_by text
  );

  -- Every admin action and sign-in, append-only. Each row carries the hash of the one before, so a changed or
  -- removed row breaks the chain, and the trigger below refuses updates and deletes.
  create table if not exists admin_audit (
    id bigserial primary key,
    at timestamptz not null,
    actor text not null,
    role text,
    action text not null,
    target text,
    before_json text,
    after_json text,
    ip text,
    prev_hash text not null,
    hash text not null
  );
  create or replace function admin_audit_append_only() returns trigger language plpgsql as $fn$
  begin
    raise exception 'admin_audit is append-only';
  end
  $fn$;
  drop trigger if exists admin_audit_no_change on admin_audit;
  create trigger admin_audit_no_change before update or delete on admin_audit
    for each row execute function admin_audit_append_only();
  drop trigger if exists admin_audit_no_truncate on admin_audit;
  create trigger admin_audit_no_truncate before truncate on admin_audit
    for each statement execute function admin_audit_append_only();

  -- Admin sessions: only a hash of each token, so a database read can't sign anyone in
  create table if not exists admin_sessions (
    id text primary key,
    token_hash text not null unique,
    admin text not null,
    created_at timestamptz not null default now(),
    last_seen timestamptz not null default now(),
    expires_at timestamptz not null,
    ip text,
    user_agent text
  );

  -- Each admin's authenticator secret, encrypted with ADMIN_SECRET, and the last code step used
  create table if not exists admin_totp (
    admin text primary key,
    secret text not null,
    last_step bigint not null default 0,
    created_at timestamptz not null default now()
  );

  -- Admins signed in with a wallet until 6 Dec 2026, and with an email since. Tables made before name the column
  -- wallet: rename it, and drop rows keyed by a wallet, which no email can match.
  do $mig$
  begin
    if exists (select 1 from information_schema.columns where table_name = 'admin_sessions' and column_name = 'wallet') then
      alter table admin_sessions rename column wallet to admin;
    end if;
    if exists (select 1 from information_schema.columns where table_name = 'admin_totp' and column_name = 'wallet') then
      alter table admin_totp rename column wallet to admin;
    end if;
  end
  $mig$;
  delete from admin_sessions where admin not like '%@%';
  delete from admin_totp where admin not like '%@%';

  -- Deposits, withdrawals and Reroutes Hermes built, counted per day and route. Never the wallet. A build waits in
  -- usage_pending until its transaction is seen on chain (matched by its instructions) or two hours pass.
  create table if not exists usage_pending (
    id text primary key,
    kind text not null,
    route_id text not null,
    from_route_id text not null default '',
    token text not null,
    amount double precision not null,
    usd double precision,
    cap double precision,
    built_at timestamptz not null default now(),
    signed boolean not null default false,
    fingerprint text[] not null
  );
  create table if not exists usage_daily (
    day date not null,
    kind text not null,
    route_id text not null,
    from_route_id text not null default '',
    token text not null,
    built integer not null default 0,
    signed integer not null default 0,
    confirmed integer not null default 0,
    failed integer not null default 0,
    volume double precision not null default 0,
    volume_usd double precision not null default 0,
    priced integer not null default 0,
    near_cap integer not null default 0,
    largest double precision not null default 0,
    primary key (day, kind, route_id, from_route_id, token)
  );
  create table if not exists usage_failures (
    day date not null,
    kind text not null,
    route_id text not null,
    stage text not null,
    reason text not null,
    count integer not null default 0,
    primary key (day, kind, route_id, stage, reason)
  );
  -- The Android app or the website (services/request-source.ts), empty when neither or from before 27 Dec 2026
  alter table usage_failures add column if not exists source text not null default '';
  do $$ begin
    if not exists (
      select 1 from information_schema.key_column_usage
      where table_schema = current_schema() and table_name = 'usage_failures' and constraint_name = 'usage_failures_pkey' and column_name = 'source'
    ) then
      alter table usage_failures drop constraint usage_failures_pkey;
      alter table usage_failures add primary key (day, kind, route_id, stage, reason, source);
    end if;
  end $$;
  -- A hash of each counted signature, so one transaction counts once. Kept a week.
  create table if not exists usage_seen (
    sig_hash text primary key,
    seen_at timestamptz not null default now()
  );

  -- Alert sends per day and channel, for the admin
  create table if not exists alert_deliveries (
    day date not null,
    channel text not null,
    kind text not null,
    sent integer not null default 0,
    failed integer not null default 0,
    gone integer not null default 0,
    primary key (day, channel, kind)
  );

  -- Market risk (services/market.ts): each route's latest parameters, every change to them, and the highest value of
  -- its token or share Hermes has seen, which only rises unless a loss is spread over holders
  create table if not exists market_params (
    route_id text primary key,
    params jsonb not null,
    since timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create table if not exists market_changes (
    id bigserial primary key,
    route_id text not null,
    changed_at timestamptz not null default now(),
    key text not null,
    before text,
    after text
  );
  create index if not exists market_changes_route on market_changes (route_id, changed_at desc);
  create table if not exists market_marks (
    route_id text primary key,
    peak double precision not null,
    since timestamptz not null default now(),
    loss_at timestamptz,
    loss_share double precision
  );

  -- Perena's first marks came from Perena's API, which rounds the price a unit under the vault's at times and read
  -- as a fall on 30 Dec 2026; the vault's own price replaced it, so that mark starts again (only the old row matches)
  delete from market_marks where route_id = 'perena-usd-star' and since < timestamptz '2026-12-30 15:30+00';

  -- Swap depth (services/depth.ts): what a Jupiter swap of each size returns, for each staking token both ways
  create table if not exists swap_depth (
    route_id text not null,
    direction text not null,
    at timestamptz not null default now(),
    points jsonb not null,
    primary key (route_id, direction, at)
  );

  -- Engine IV (services/fills.ts): what each swap Hermes built was quoted at against what landed, per day, pair, size
  -- and path. Never the wallet or the signature. hist counts landed swaps by how far short they fell (fills.ts BIN_EDGES).
  create table if not exists swap_fills (
    day date not null,
    pair text not null,
    size text not null,
    path text not null,
    landed integer not null default 0,
    refused integer not null default 0,
    failed integer not null default 0,
    unmeasured integer not null default 0,
    sum_bps double precision not null default 0,
    sum_sq double precision not null default 0,
    min_bps double precision,
    max_bps double precision,
    sum_slippage double precision not null default 0,
    learned integer not null default 0,
    hist integer[] not null,
    via_jito integer not null default 0,
    via_jito_rpc integer not null default 0,
    via_rpc integer not null default 0,
    via_wallet integer not null default 0,
    primary key (day, pair, size, path)
  );
  -- Engine IV (services/fills.ts feeLevels): how each swap Hermes built went out and whether it landed, per day, send
  -- path (Jito, Jito then the RPC, the RPC, the wallet) and the fee levels it was built at. hist counts landings by the
  -- time from the send to the browser seeing them land (fills.ts LAND_EDGES). Never the wallet or the signature.
  create table if not exists swap_sends (
    day date not null,
    via text not null,
    cu text not null,
    tip text not null,
    landed integer not null default 0,
    dropped integer not null default 0,
    timed integer not null default 0,
    sum_ms double precision not null default 0,
    hist integer[] not null,
    primary key (day, via, cu, tip)
  );
  -- Which chains of legs fit one transaction (services/fuse.ts), kept a day, so a restart keeps what builds found
  create table if not exists engine_fits (
    key text primary key,
    fits boolean not null,
    at timestamptz not null default now()
  );
  alter table usage_pending add column if not exists expect jsonb;
  -- Which steps of a build the browser already reported (services/send-outcomes.ts), so one build feeds the send plan
  -- once per step
  alter table usage_pending add column if not exists reported text[];
  -- How each send went (services/send-outcomes.ts): per day, flow, route, step and result, the classified cause, the
  -- reason without addresses or amounts, the send path, the wallet app's name and the kind of screen. Never the wallet
  -- address or the signature. verified: tied to a build Hermes made, once per build and step; only those feed the plan.
  create table if not exists send_outcomes (
    day date not null,
    kind text not null,
    route_id text not null,
    step text not null,
    result text not null,
    cause text not null,
    reason text not null,
    via text not null,
    wallet text not null,
    device text not null,
    verified boolean not null,
    count integer not null default 0,
    primary key (day, kind, route_id, step, result, cause, reason, via, wallet, device, verified)
  );
  alter table send_outcomes add column if not exists source text not null default '';
  do $$ begin
    if not exists (
      select 1 from information_schema.key_column_usage
      where table_schema = current_schema() and table_name = 'send_outcomes' and constraint_name = 'send_outcomes_pkey' and column_name = 'source'
    ) then
      alter table send_outcomes drop constraint send_outcomes_pkey;
      alter table send_outcomes add primary key (day, kind, route_id, step, result, cause, reason, via, wallet, device, verified, source);
    end if;
  end $$;

  -- When each epoch began: its first block's time (services/epochs.ts). APYs are measured over each epoch's real length.
  create table if not exists epoch_starts (
    epoch integer primary key,
    started_at timestamptz not null
  );

  -- Each stake pool's SOL per token at the end of an epoch, as the pool kept it at its next update (services/rates.ts).
  -- Replaced stake_pool_epochs on 15 Dec 2026, which kept each pool's value after its update, not at the epoch's end.
  create table if not exists stake_pool_epoch_ends (
    pool text not null,
    epoch integer not null,
    token_value double precision not null,
    primary key (pool, epoch)
  );
  drop table if exists stake_pool_epochs;

  -- Public API keys made in the admin (services/api-keys.ts): only a hash of each key, never the key
  create table if not exists api_keys (
    id text primary key,
    name text not null,
    hash text not null unique,
    prefix text not null,
    per_minute integer not null,
    created_at timestamptz not null default now(),
    created_by text,
    revoked_at timestamptz,
    last_used_at timestamptz
  );
  -- A key a developer got on the Docs API page (services/key-requests.ts) carries the email it was made with and the
  -- app's website. Both go 90 days after the key is revoked.
  alter table api_keys add column if not exists email text;
  alter table api_keys add column if not exists website text;
  alter table api_keys add column if not exists source text not null default 'admin';
  -- A paid key (services/key-orders.ts) works until expires_at; paying again moves it on. Null for every other key.
  alter table api_keys add column if not exists expires_at timestamptz;

  -- Orders for paid keys (services/key-orders.ts): a Solana Pay reference the payment must carry, then the payment
  -- Hermes found on chain (its signature and the wallet that paid, both public on chain). Never the key itself: the
  -- key is made when the paid order is first read back, shown once, and only its hash kept in api_keys. Unpaid orders
  -- go after a day, paid ones after two years.
  create table if not exists api_key_orders (
    id text primary key,
    token_hash text not null,
    reference text not null unique,
    kind text not null,
    key_id text,
    app text not null,
    email text,
    amount_units bigint not null,
    created_at timestamptz not null default now(),
    paid_at timestamptz,
    signature text unique,
    payer text,
    delivered_at timestamptz
  );
  -- What the order is paid in (21 Dec 2026): USDC, or $HERMES at the same price in dollars; amount_units in its units
  alter table api_key_orders add column if not exists asset text not null default 'USDC';

  -- Where public API calls came from (services/api-callers.ts): per day, client, source and endpoint. A source is
  -- Hermes's own pages, a website's domain, an AI agent's name or a kind of client. No IP, no query, no answer.
  create table if not exists api_sources (
    day date not null,
    client text not null,
    source text not null,
    endpoint text not null,
    calls integer not null default 0,
    primary key (day, client, source, endpoint)
  );
  -- How many different callers per day, in all (source '*', outside Hermes) and per source: HyperLogLog sketches of a
  -- keyed hash of each caller's IP and client, which keep no IP or hash
  create table if not exists api_source_sketches (
    day date not null,
    source text not null,
    registers bytea not null,
    primary key (day, source)
  );
  create table if not exists api_source_seen (
    source text primary key,
    first_seen timestamptz not null,
    last_seen timestamptz not null
  );

  -- Public API calls per day, client (a key's id, or keyless for everyone without one) and endpoint. Counts only:
  -- no IP, no query, no answer. Kept 90 days.
  create table if not exists api_usage (
    day date not null,
    client text not null,
    endpoint text not null,
    calls integer not null default 0,
    primary key (day, client, endpoint)
  );

  -- Webhooks a key registered (services/webhooks.ts). The signing secret is kept encrypted.
  create table if not exists api_webhooks (
    id text primary key,
    client text not null,
    url text not null,
    events text[] not null,
    routes text[],
    secret text not null,
    created_at timestamptz not null default now(),
    disabled_at timestamptz,
    disabled_reason text,
    failures integer not null default 0,
    last_attempt_at timestamptz,
    last_status integer,
    last_error text
  );
  create index if not exists api_webhooks_client on api_webhooks (client);

  -- Which events each webhook was sent, so a route's signal goes once a day. Kept 30 days.
  create table if not exists api_webhook_log (
    webhook_id text not null,
    route_id text not null,
    kind text not null,
    sent_at timestamptz not null default now()
  );
  create index if not exists api_webhook_log_lookup on api_webhook_log (webhook_id, route_id, kind, sent_at);

  -- Deliveries per day and webhook, for the admin
  create table if not exists api_webhook_daily (
    day date not null,
    webhook_id text not null,
    sent integer not null default 0,
    failed integer not null default 0,
    primary key (day, webhook_id)
  );

  -- Distinct wallets per day and action (services/wallets.ts): a HyperLogLog sketch of keyed hashes, never a wallet or
  -- a hash, how many times the action happened, and how many wallets did it for the first time. Kept 400 days. The
  -- all-time sketch per action counts every wallet since counting began.
  create table if not exists wallet_sketches (
    day date not null,
    action text not null,
    registers bytea not null,
    events integer not null default 0,
    new_wallets double precision not null default 0,
    primary key (day, action)
  );
  create table if not exists wallet_sketch_total (
    action text primary key,
    registers bytea not null,
    since date not null
  );

  -- Phones that opened Hermes for Android, 1.0.3 and later (services/android-installs.ts): a keyed hash of the random id
  -- the app makes at its first open, never the id. Kept 400 days after the last open.
  create table if not exists android_installs (
    id text primary key,
    first_version text not null,
    version text not null,
    first_seen timestamptz not null default now(),
    last_seen timestamptz not null default now()
  );
  create index if not exists android_installs_first_seen on android_installs (first_seen);

  -- The weekly report's archive (services/weekly-reports.ts, 27 Dec 2026): each finished week, Monday to Sunday UTC,
  -- saved once from the rate history and kept for good, so a week stays on /reports after the history's 90 days.
  -- Rates, scores and deposits per route only: no wallet or request.
  create table if not exists weekly_reports (
    week_start date primary key,
    rows jsonb not null,
    saved_at timestamptz not null default now()
  );

  -- Hermes's own uptime record (services/uptime.ts): one mark per 5 minutes the API ran, 90 days
  create table if not exists uptime_slots (
    slot timestamptz primary key,
    routes_live integer not null,
    routes_listed integer not null,
    deposits_open boolean not null
  );

  -- The minute watch (services/watch.ts, 12 Dec 2026, after Hylo): each sign it saw on a route, or on a staking token
  -- anywhere on Solana ("sol:<mint>", services/solana-watch.ts), the reading against its normal, and whether it paused
  -- new deposits. Routes, tokens and numbers only, 90 days.
  create table if not exists watch_events (
    id bigserial primary key,
    route_id text not null,
    kind text not null,
    title text not null,
    detail text not null,
    reason text not null,
    measured double precision not null,
    normal double precision,
    threshold double precision not null,
    hold boolean not null default false,
    first_at timestamptz not null default now(),
    last_at timestamptz not null default now(),
    cleared_at timestamptz,
    cleared_by text,
    in_epoch boolean
  );
  alter table watch_events add column if not exists in_epoch boolean;
  create index if not exists watch_events_route on watch_events (route_id, last_at desc);
  -- Second voices (services/intel-model.ts, 2 Jan 2027): what other sources say beside Hermes's own reading, hourly
  create table if not exists source_readings (
    route_id text not null,
    taken_at timestamptz not null,
    metric text not null,
    source text not null,
    ours double precision not null,
    theirs double precision not null
  );
  create index if not exists source_readings_route on source_readings (route_id, taken_at desc);
  delete from source_readings where taken_at < now() - interval '180 days';
  -- The trouble model's daily fits (services/intel-model.ts): each one kept, so the admin shows it improving
  create table if not exists intel_models (
    trained_at timestamptz primary key,
    model jsonb not null
  );
  delete from intel_models where trained_at < now() - interval '365 days';
  delete from watch_events where first_at < now() - interval '90 days';

  -- Admin intelligence (14 Dec 2026, owner's call: keep addresses, with consent; services/events.ts and
  -- services/transactions.ts). A wallet is its public address on one network, never a person: no accounts, no names.
  -- class marks the owner's internal and test wallets so the admin's numbers can leave them out without deleting them.
  create table if not exists wallets (
    id bigserial primary key,
    address text not null,
    network text not null,
    first_seen_at timestamptz not null default now(),
    last_active_at timestamptz not null default now(),
    class text not null default 'user',
    class_note text,
    unique (address, network)
  );
  create index if not exists wallets_last_active on wallets (last_active_at desc);
  -- An admin's own labels on a wallet (29 Dec 2026): "tester", "partner", "asked for help in Telegram"
  alter table wallets add column if not exists tags text[] not null default '{}';
  alter table wallets add column if not exists tags_note text;

  -- What a wallet did in the app: events the browser sent after Accept All (source web or android), and each
  -- transaction's stages, which the API records itself (source api). Checked against services/events.ts. Kept 400 days.
  create table if not exists activity_events (
    id bigserial primary key,
    client_event_id text unique,
    event_name text not null,
    event_version smallint not null default 1,
    wallet_id bigint references wallets(id) on delete cascade,
    session_id text,
    client_occurred_at timestamptz,
    received_at timestamptz not null default now(),
    surface text,
    route_id text,
    protocol_id text,
    token text,
    amount numeric,
    transaction_id bigint,
    properties jsonb not null default '{}',
    source text not null,
    app_version text
  );
  create index if not exists activity_events_received on activity_events (received_at desc);
  create index if not exists activity_events_wallet on activity_events (wallet_id, received_at desc);
  create index if not exists activity_events_name on activity_events (event_name, received_at desc);
  create index if not exists activity_events_protocol on activity_events (protocol_id, received_at desc);
  create index if not exists activity_events_session on activity_events (session_id) where wallet_id is null;

  -- Every transaction Hermes built, from the build to what the chain says. The browser only reports a signature: the
  -- status, amounts and transfers come from the chain (services/transactions.ts). Kept two years.
  create table if not exists transactions (
    id bigserial primary key,
    build_id text unique,
    signature text unique,
    wallet_id bigint references wallets(id) on delete cascade,
    network text not null,
    kind text not null,
    route_id text not null,
    from_route_id text,
    protocol_id text,
    token text not null,
    asset_mint text,
    requested_amount numeric not null,
    usd_value numeric,
    price_source text,
    price_at timestamptz,
    fingerprint text[],
    status text not null,
    slot bigint,
    block_time timestamptz,
    fee_lamports bigint,
    verified_amount numeric,
    verified_usd numeric,
    amount_mismatch boolean,
    verification_provider text,
    verified_at timestamptz,
    verify_attempts integer not null default 0,
    failure_reason text,
    sent_via text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  -- Which of Hermes's on-chain marks the built transaction carries (services/hermes-mark.ts): swap, hermes or none
  alter table transactions add column if not exists onchain_mark text;
  -- The mark the landed transaction carries, read from the chain (2 Jan 2027): a wallet that rewrites a transaction
  -- could drop it, so what landed is checked, not only what Hermes built
  alter table transactions add column if not exists landed_mark text;
  -- What Hermes's route choice saved on this deposit, in its token and dollars when it was built: what the path it took
  -- was expected to land over the best other path it quoted (services/deposit.ts), never a guess about other apps
  alter table transactions add column if not exists saved_amount numeric;
  alter table transactions add column if not exists saved_usd numeric;
  -- android (Hermes for Android) or web (a browser), null when neither or from before 27 Dec 2026
  alter table transactions add column if not exists source text;
  -- Where a send stopped when it never landed (29 Dec 2026), from the browser's or the Android app's report: the step,
  -- the result (declined, sign-failed, wallet-failed, refused, ...), the cause, the reason cleaned of addresses and amounts,
  -- the wallet app's name and the kind of screen
  alter table transactions add column if not exists stop_step text;
  alter table transactions add column if not exists stop_result text;
  alter table transactions add column if not exists stop_cause text;
  alter table transactions add column if not exists stop_reason text;
  alter table transactions add column if not exists stop_wallet text;
  alter table transactions add column if not exists stop_device text;
  alter table transactions add column if not exists stopped_at timestamptz;
  create index if not exists transactions_created on transactions (created_at desc);
  create index if not exists transactions_wallet on transactions (wallet_id, created_at desc);
  create index if not exists transactions_status on transactions (status, updated_at);
  create index if not exists transactions_protocol on transactions (protocol_id, created_at desc);

  -- What moved in or out of the wallet in a verified transaction, net per token, in raw units and decimals. One row per
  -- token, so a route with several legs counts once.
  create table if not exists transaction_transfers (
    id bigserial primary key,
    transaction_id bigint not null references transactions(id) on delete cascade,
    token_mint text not null,
    amount_raw numeric not null,
    decimals smallint not null,
    amount_decimal numeric not null,
    direction text not null,
    unique (transaction_id, token_mint)
  );

  -- Partner reporting (15 Dec 2026, the private notes; services/legs.ts): each transaction as one leg per protocol it
  -- touches, in (a deposit, a Reroute's destination) or out (a withdrawal, a Reroute's source). method says how the leg
  -- reached the protocol, read from the chain: protocol_program (the protocol's own program ran with its pool, reserve,
  -- bank or token in the instruction), market_purchase or market_sale (its token reached or left the wallet through a
  -- swap). attribution: pending until the chain is read, verified, unresolved (it landed but neither shows), rejected
  -- (failed, expired, mismatched or never signed). Kept with its transaction.
  create table if not exists transaction_legs (
    id bigserial primary key,
    transaction_id bigint not null references transactions(id) on delete cascade,
    leg text not null,
    protocol_id text not null,
    route_id text not null,
    token text not null,
    asset_mint text,
    amount numeric,
    amount_source text not null default 'asked',
    receipt_mint text,
    receipt_amount numeric,
    usd_value numeric,
    price_source text,
    price_at timestamptz,
    method text,
    attribution_status text not null default 'pending',
    evidence jsonb not null default '{}',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (transaction_id, leg)
  );
  create index if not exists transaction_legs_protocol on transaction_legs (protocol_id, created_at desc);
  create index if not exists transaction_legs_attribution on transaction_legs (attribution_status, updated_at);

  -- Partners: a protocol Hermes routes to that reads the activity Hermes sends into it through the partner API
  -- (api/partner.ts). No sign-in: a Hermes admin issues the partner a key. wallet_level (decision D1, off by default)
  -- lets its answers carry wallet addresses and signatures. Changes go into the admin's audit log.
  create table if not exists partners (
    id text primary key,
    name text not null,
    status text not null default 'active',
    wallet_level boolean not null default false,
    created_by text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  -- The protocol ids a partner reads, from the registry, or one Hermes doesn't route to yet (shown as such)
  create table if not exists partner_protocols (
    partner_id text not null references partners(id) on delete cascade,
    protocol_id text not null,
    added_at timestamptz not null default now(),
    primary key (partner_id, protocol_id)
  );
  -- Only a hash of each key, never the key: shown once when made
  create table if not exists partner_api_keys (
    id text primary key,
    partner_id text not null references partners(id) on delete cascade,
    name text not null,
    hash text not null unique,
    prefix text not null,
    per_minute integer not null,
    created_by text,
    created_at timestamptz not null default now(),
    revoked_at timestamptz,
    last_used_at timestamptz
  );
  -- Partner API calls per day, key and endpoint. Counts only: no IP, no query. Kept 400 days.
  create table if not exists partner_api_usage (
    day date not null,
    key_id text not null,
    endpoint text not null,
    calls integer not null default 0,
    primary key (day, key_id, endpoint)
  );
  -- Every CSV the partner API served: who, what, which filters, how many rows. Kept 2 years.
  create table if not exists partner_exports (
    id bigserial primary key,
    partner_id text not null,
    key_id text not null,
    kind text not null,
    filters jsonb not null default '{}',
    rows integer not null,
    created_at timestamptz not null default now()
  );
  create index if not exists partner_exports_partner on partner_exports (partner_id, created_at desc);

  -- Solana activity (services/solana-activity.ts, 15 Dec 2026): the pools in Hermes's tracked dataset, by address, and
  -- when Hermes first and last saw each. Identifiers only: CoinGecko's numbers stay in memory, never here.
  create table if not exists activity_pools (
    network text not null default 'solana',
    address text not null,
    dex_id text not null,
    base_mint text not null,
    quote_mint text not null,
    sources text[] not null default '{}',
    tracked boolean not null default true,
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now(),
    primary key (network, address)
  );
  -- Every read behind the Solana activity page (services/ingestion.ts): job, timing, counts, outcome. 30 days.
  create table if not exists ingestion_runs (
    id bigserial primary key,
    job text not null,
    provider text not null,
    started_at timestamptz not null,
    finished_at timestamptz,
    status text not null,
    requested integer not null default 0,
    received integer not null default 0,
    inserted integer not null default 0,
    updated integer not null default 0,
    rejected integer not null default 0,
    calls integer not null default 0,
    error_category text,
    error text,
    detail jsonb not null default '{}'
  );
  create index if not exists ingestion_runs_job on ingestion_runs (job, started_at desc);

  -- How the intelligence pipeline itself is doing, per day: events received, refused and why, duplicates, write
  -- failures, transactions verified and verification errors. Counts only, 90 days.
  create table if not exists analytics_health (
    day date not null,
    metric text not null,
    detail text not null default '',
    count integer not null default 0,
    primary key (day, metric, detail)
  );
`;

let ready: Promise<boolean> | null = null;
let failedAt = 0;

/**
 * Create the tables once. False when the database is off or can't be reached; it retries after a minute.
 */
export function dbReady(): Promise<boolean> {
  if (!pool || Date.now() - failedAt < 60 * 1000) return Promise.resolve(false);
  if (!ready) {
    ready = pool
      .query(SCHEMA)
      .then(() => {
        logger.info('Database ready');
        return true;
      })
      .catch((error) => {
        logger.warn(`Database unavailable: ${error.message}`);
        failedAt = Date.now();
        ready = null;
        return false;
      });
  }
  return ready;
}

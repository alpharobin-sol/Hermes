import { pool, dbReady } from '../services/db';
import { walletProfile, setWalletTags } from '../admin/insights';
(async () => {
  await dbReady();
  const q = (s: string, p: unknown[] = []) => pool!.query(s, p);
  await q(`delete from transactions where build_id like 'pf-%'`); await q(`delete from activity_events where client_event_id like 'pf-%'`);
  await q(`delete from wallets where address in ('PfEarly111','PfMain1AWN')`);
  await q(`insert into wallets (address, network, first_seen_at) values ('PfEarly111','mainnet-beta', now() - interval '9 days')`);
  const w = (await q(`insert into wallets (address, network, first_seen_at) values ('PfMain1AWN','mainnet-beta', now() - interval '3 days') returning id`)).rows[0].id;
  const ev = (id: string, name: string, at: string, extra: Record<string, unknown> = {}) =>
    q(`insert into activity_events (client_event_id, event_name, wallet_id, session_id, received_at, route_id, token, amount, properties, source) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'web')`,
      [id, name, w, 's1', at, extra.route ?? null, extra.token ?? null, extra.amount ?? null, JSON.stringify(extra.props ?? {})]);
  const base = Date.now() - 3 * 86400e3;
  const t = (m: number) => new Date(base + m * 60e3).toISOString();
  await ev('pf-1', 'wallet_connected', t(0), { props: { walletApp: 'Phantom' } });
  await ev('pf-2', 'opportunity_viewed', t(1), { route: 'jito' });
  await ev('pf-3', 'opportunity_viewed', t(1.5), { route: 'jito' });
  await ev('pf-4', 'amount_entered', t(2), { token: 'SOL', amount: 0.5 });
  await ev('pf-5', 'quote_requested', t(3), { route: 'jito', props: { kind: 'deposit' } });
  await q(`insert into transactions (build_id, wallet_id, network, kind, route_id, token, requested_amount, status, stop_step, stop_result, stop_wallet, stop_device, created_at, source) values ('pf-a',$1,'mainnet-beta','deposit','jito','SOL',0.5,'abandoned','end','declined','Phantom','phone',$2,'web')`, [w, t(3.2)]);
  await q(`insert into transactions (build_id, wallet_id, network, kind, route_id, token, requested_amount, status, created_at, source) values ('pf-b',$1,'mainnet-beta','deposit','jito','SOL',0.5,'confirmed',$2,'android')`, [w, t(60 * 48)]);
  await ev('pf-6', 'alerts_enabled', t(60 * 48 + 2), { props: { channel: 'push' } }).catch((e) => console.log(e.message));
  await setWalletTags('PfMain1AWN', { tags: ['tester', 'Tester', 'partner'], note: 'Asked in Telegram' });
  const p = await walletProfile('PfMain1AWN', null);
  console.log(JSON.stringify({ tags: p!.tags, note: p!.tagsNote, card: p!.card, story: p!.story }, null, 1));
  process.exit(0);
})();

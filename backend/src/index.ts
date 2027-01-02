import { runIntelModel } from './services/intel-model';
import { sendAdminAlert, sendOpenHolds } from './services/admin-alerts';
import { runAdminDigest } from './services/admin-digest';
import { saveWeeklyReports } from './services/weekly-reports';
import dotenv from 'dotenv';

// Load environment variables before anything reads them
dotenv.config();

import { createApp } from './api';
import { logger } from './utils/logger';
import { solanaNetwork } from './config/runtime';
import { startRateRefresh } from './services/yields';
import { checkAlerts, checkAlertsNow } from './services/alerts';
import { readExitLiquidity } from './services/market-check';
import { startTala } from './tala';
import { loadControls } from './services/controls';
import { sweepUsage } from './services/usage';
import { sweepSendOutcomes } from './services/send-outcomes';
import { flushWalletCounts } from './services/wallets';
import { flushInstalls } from './services/android-installs';
import { flushEvents, runEventsMaintenance } from './services/events';
import { runTransactionsMaintenance } from './services/transactions';
import { loadFits } from './services/fuse';
import { flushApiUsage, loadApiKeys } from './services/api-keys';
import { paymentsOn, paymentsWallet } from './services/api-pay';
import { pruneKeyOrders } from './services/key-orders';
import { warmX402 } from './api/x402';
import { flushApiCallers } from './services/api-callers';
import { flushPartnerUsage } from './services/partners';
import { checkWebhooks, checkWebhooksNow } from './services/webhooks';
import { isRouteSubject, onWatchEvent } from './services/watch';
import { startSolanaWatch } from './services/solana-watch';
import { startSolanaActivity } from './services/solana-activity';
import { warmStakeGeography } from './services/stake-geo';
import { markUptime } from './services/uptime';
import { adminEmails, adminSetupProblems } from './admin/auth';
import { COMMIT } from './config/runtime';
import { backfillSupply } from './services/supply-history';
import { PERENA_SUPPLY } from './services/perena';

const PORT = process.env.PORT || 3000;

function main() {
  logger.info('Starting HERMES backend...');

  const app = createApp();
  const server = app.listen(PORT, () => {
    logger.info(`Server running on port ${PORT} (deposits on ${solanaNetwork()})${COMMIT ? `, commit ${COMMIT}` : ''}`);
    // The admin dashboard: on, or what keeps it off (names only, never a value)
    const problems = adminSetupProblems();
    if (problems.length) logger.info(`Admin off: ${problems.join('; ')}`);
    else logger.info(`Admin on: ${adminEmails().size} admin${adminEmails().size === 1 ? '' : 's'}`);
    // Tala, the Telegram group's bot, when TELEGRAM_BOT_TOKEN is set
    void startTala();
  });

  // The admin's controls (pauses, caps, the banner) load before the first request needs them
  void loadControls();
  // What builds found about fitting chains in one transaction, kept through restarts (Engine III and IV)
  void loadFits().then((count) => count && logger.info(`Read ${count} learned transaction fits`));
  // Public API keys made in the admin (PUBLIC_API_KEYS on Render need no load)
  void loadApiKeys();
  // Paying for the API in USDC (services/api-pay.ts): the x402 facilitator's fee payer, read before the first 402
  if (paymentsOn()) {
    logger.info(`API payments on: paid keys and x402 into ${paymentsWallet()!.toBase58()}`);
    warmX402();
  } else logger.info('API payments off: API_PAYMENTS_WALLET is not set');
  // The minute watch (services/watch.ts, after Hylo): a new sign on a route goes to alerts and webhooks at once
  onWatchEvent((event) => {
    // Hermes's own team first (services/admin-alerts.ts): by email and Telegram, routes and programs alike
    void sendAdminAlert(event).catch(() => undefined);
    // A token Hermes doesn't route to reaches people through the routes exposed to it, which get their own event. A
    // program's change is for the admin only.
    if (!isRouteSubject(event.routeId)) return;
    void checkAlertsNow();
    void checkWebhooksNow();
  });
  // Holds already open when the API starts, sent once each (after the first watch pass has read them back)
  setTimeout(() => void sendOpenHolds().catch(() => undefined), 3 * 60_000);
  const refreshTimer = startRateRefresh();
  // The Solana-wide watch: every staking token's value every 15 seconds, and the routes exposed to one that moves
  const solanaWatchTimer = startSolanaWatch();
  // The Solana activity page: Hermes's tracked Solana pools from CoinGecko, on a schedule set by the plan, and where
  // Solana's stake runs by country (read once now, then on the first visit after each hour)
  const solanaActivityTimer = startSolanaActivity();
  warmStakeGeography();
  // Perena USD*: its supply over the last month, rebuilt once from the chain for the Safety Score's outflows
  const supplyBackfill = () => void backfillSupply(PERENA_SUPPLY).catch(() => undefined);
  setTimeout(supplyBackfill, 60_000);
  setInterval(supplyBackfill, 6 * 60 * 60_000);
  // The trouble model (services/intel-model.ts): second voices every hour, a fit once a day. Shadow mode.
  setTimeout(() => void runIntelModel(), 5 * 60_000);
  setInterval(() => void runIntelModel(), 60 * 60_000);
  // Phone alerts for watched routes and the public API's webhooks. Both checks run every 10 minutes and need
  // DATABASE_URL. Usage builds no one reported go after two hours, the public API's call counts are written, and the
  // uptime record is marked.
  const alertsTimer = setInterval(() => {
    void checkAlerts();
    void checkWebhooks();
    void sweepUsage();
    void sweepSendOutcomes();
    void flushApiUsage();
    // Unpaid key orders go after a day
    void pruneKeyOrders();
    // Where the public API's calls came from, and how many different callers (the admin's API page)
    void flushApiCallers();
    void flushPartnerUsage();
    // Distinct wallets per day, for the admin's Users page
    void flushWalletCounts();
    // Installs of Hermes for Android, for the admin's Android app page
    void flushInstalls();
    // The admin's intelligence: in-app events written, transactions finalized or read again (services/events.ts,
    // services/transactions.ts)
    void runEventsMaintenance();
    void runTransactionsMaintenance();
    // Hermes's own uptime record, a mark every 5 minutes (the status page)
    void markUptime();
    // The weekly report's archive: each finished week saved once (services/weekly-reports.ts, at most hourly)
    void saveWeeklyReports();
    // Each staking token's DEX liquidity in SOL, every 10 minutes in memory, for the liquidity drain alert
    void readExitLiquidity();
    // The admin's daily digest after 07:00 UTC and spike alerts every 10 minutes (services/admin-digest.ts)
    void runAdminDigest();
  }, 60 * 1000);

  const shutdown = (signal: string) => {
    logger.info(`${signal} received: closing HTTP server`);
    clearInterval(refreshTimer);
    clearInterval(alertsTimer);
    clearInterval(solanaWatchTimer);
    clearInterval(solanaActivityTimer);
    // Counts kept in memory are written before the process exits (at most 5 seconds), so a deploy loses none
    const flushed = Promise.allSettled([flushApiUsage(), flushApiCallers(), flushPartnerUsage(), flushWalletCounts(), flushInstalls(), flushEvents()]);
    server.close(() => {
      logger.info('HTTP server closed');
      void Promise.race([flushed, new Promise((resolve) => setTimeout(resolve, 5000))]).then(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();

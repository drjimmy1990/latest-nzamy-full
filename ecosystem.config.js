module.exports = {
  apps: [
    {
      // ─── App Identity ─────────────────────────────────
      name: 'nzamy',
      script: 'node_modules/.bin/next',
      args: 'start -p 3055',
      cwd: '/www/wwwroot/nzamy/latest-nzamy-full',

      // ─── Process Mode ─────────────────────────────────
      // 'fork' for single instance, 'cluster' for multi-core
      instances: 1,
      exec_mode: 'fork',

      // ─── Environment ─────────────────────────────────
      env: {
        NODE_ENV: 'production',
        PORT: 3055,
        // The local Supabase gateway (the supabase-envoy container on 127.0.0.1:8000)
        // that nginx serves auth.nezamy.sa from: the app's
        // own Supabase calls stay on this machine (about 4 ms) instead of going out to
        // Cloudflare and back (about 110–160 ms, and a dropped path fails the call).
        // The clients keep the public URL, so cookies and every link a browser
        // or n8n opens are unchanged; captcha-checked sign-ins keep the public route
        // (src/lib/supabase/serverRoute.ts).
        // pm2 reads this block only from the file: to apply it run
        //   pm2 reload ecosystem.config.js --only nzamy --update-env && pm2 save
        // A deploy (deploy.sh: `pm2 reload nzamy`) keeps whatever the process had.
        // To switch it off, set it to '' and run the same reload.
        SUPABASE_INTERNAL_URL: 'http://127.0.0.1:8000',
      },

      // ─── Restart Policy ───────────────────────────────
      // 512M was the size of one busy process: pm2 killed it hundreds of times, and each
      // kill dropped the requests in flight. The server has 12 GB, about 7 GB of it free.
      max_memory_restart: '1536M',
      exp_backoff_restart_delay: 100,
      max_restarts: 10,
      min_uptime: '10s',

      // ─── Logs ─────────────────────────────────────────
      error_file: '/www/wwwroot/nzamy/latest-nzamy-full/logs/error.log',
      out_file: '/www/wwwroot/nzamy/latest-nzamy-full/logs/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,

      // ─── Watch (disabled in production) ───────────────
      watch: false,
      ignore_watch: ['node_modules', '.next', 'logs', '.git'],

      // ─── Graceful Shutdown ────────────────────────────
      kill_timeout: 5000,
      listen_timeout: 10000,
      shutdown_with_message: true,
    },
    {
      // ─── Legal GraphRAG Auto-Sync Watchdog Daemon ─────
      name: 'nzamy-graph-watchdog',
      script: 'scripts/graph-watchdog.mjs',
      args: '--watch --interval-sec=30',
      node_args: '--import tsx',
      cwd: '/www/wwwroot/nzamy/latest-nzamy-full',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        // The local Supabase gateway (supabase-envoy): the daemon's calls stay on this machine instead of
        // going out to Cloudflare and back (a dropped path there killed whole passes
        // with "fetch failed"). Read by watchdogSupabaseUrl() in graphWatchdogCore.ts.
        // pm2 reads this block only from the file: `pm2 restart ecosystem.config.js
        // --only nzamy-graph-watchdog --update-env` (then `pm2 save`). Restarting by
        // name (deploy.sh) keeps the env the process already had.
        GRAPH_WATCHDOG_SUPABASE_URL: 'http://127.0.0.1:8000',
      },
      // Holds the law index + per-article reference records for one whole pass. The
      // production library (~99k articles, ~136k nodes) went past 400M mid-pass, so PM2
      // restarted the watchdog every ~15 min and no pass ever reached the edge stage.
      max_memory_restart: '1500M',
      exp_backoff_restart_delay: 500,
      max_restarts: 15,
      min_uptime: '10s',
      error_file: '/www/wwwroot/nzamy/latest-nzamy-full/logs/graph-watchdog-error.log',
      out_file: '/www/wwwroot/nzamy/latest-nzamy-full/logs/graph-watchdog-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      watch: false,
      kill_timeout: 10000,
    },
  ],
};

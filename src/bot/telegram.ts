import { Telegraf, Context } from "telegraf";
import { message } from "telegraf/filters";
import { logger } from "../utils/logger";
import { DatabaseService } from "../database/db";
import { AccountDiscoveryService } from "../services/accountDiscovery";
import { AccountMonitorService } from "../services/accountMonitor";
import { RentReclaimService } from "../services/rentReclaimer";
import { Config } from "../types";

export class KoraTelegramBot {
  private bot: Telegraf;
  private db: DatabaseService;
  private discovery: AccountDiscoveryService;
  private monitor: AccountMonitorService;
  private reclaimer: RentReclaimService;
  private config: Config;

  constructor(
    token: string,
    db: DatabaseService,
    discovery: AccountDiscoveryService,
    monitor: AccountMonitorService,
    reclaimer: RentReclaimService,
    config: Config,
  ) {
    this.bot = new Telegraf(token);
    this.db = db;
    this.discovery = discovery;
    this.monitor = monitor;
    this.reclaimer = reclaimer;
    this.config = config;

    // Debug log admin IDs
    logger.info(
      `Loaded admin IDs: ${JSON.stringify(config.telegram.adminIds)}`,
    );

    this.setupCommands();
    this.setupMiddleware();
  }

  /**
   * Check if user is authorized admin
   */
  private isAdmin(ctx: Context): boolean {
    const userId = ctx.from?.id;
    const isAdmin = userId
      ? this.config.telegram.adminIds.includes(userId)
      : false;
    logger.debug(`Auth check - User ID: ${userId}, Is Admin: ${isAdmin}`);
    return isAdmin;
  }

  /**
   * Setup middleware for authentication
   */
  private setupMiddleware() {
    this.bot.use(async (ctx, next) => {
      // Skip if no message or no from user
      if (!ctx.message || !ctx.from) {
        return next();
      }

      const userId = ctx.from.id;
      const isAdmin = this.isAdmin(ctx);

      logger.debug(`Message from user ID: ${userId}, isAdmin: ${isAdmin}`);

      if (!isAdmin) {
        try {
          await ctx.reply(
            "⛔ Unauthorized. This bot is only available to authorized operators.",
            {
              reply_parameters: {
                message_id: ctx.message.message_id,
              },
            },
          );
          // Delete the unauthorized message after a short delay
          setTimeout(async () => {
            try {
              await ctx.deleteMessage();
            } catch (err) {
              logger.warn(`Failed to delete message: ${err}`);
            }
          }, 2000);
        } catch (err) {
          logger.error(`Error handling unauthorized access: ${err}`);
        }
        return;
      }

      return next();
    });
  }

  private adminCommand(command: string, handler: (ctx: any) => Promise<void>) {
    return async (ctx: any) => {
      if (!this.isAdmin(ctx)) {
        try {
          await ctx.reply(
            "⛔ Unauthorized. This command is only available to authorized operators.",
            {
              reply_parameters: {
                message_id: ctx.message?.message_id,
              },
            },
          );
          // Delete the unauthorized command after a short delay
          setTimeout(async () => {
            try {
              await ctx.deleteMessage();
            } catch (err) {
              logger.warn(`Failed to delete message: ${err}`);
            }
          }, 2000);
        } catch (err) {
          logger.error(`Error handling unauthorized command: ${err}`);
        }
        return;
      }
      return handler(ctx);
    };
  }

  /**
   * Setup all bot commands
   */
  private setupCommands() {
    // Start command - public
    this.bot.command("start", async (ctx) => {
      await ctx.reply(
        "🤖 *Kora Rent Reclaim Bot*\n\n" +
          "I help you monitor and reclaim rent from sponsored Solana accounts.\n\n" +
          "Use /help to see available commands.",
        { parse_mode: "Markdown" },
      );
    });

    // Help command - public
    this.bot.command("help", async (ctx) => {
      const isAdmin = this.isAdmin(ctx);
      let message = "📖 *Command Guide*\n\n";

      if (isAdmin) {
        message +=
          "*Admin Commands:*\n" +
          "/scan - Scans recent transactions to find new sponsored accounts\n" +
          "/monitor - Checks all active accounts and updates their status\n" +
          "/eligible - Lists all accounts ready for rent reclaim\n" +
          "/estimate - Shows how much SOL can be reclaimed\n" +
          "/reclaim - Executes rent reclaim on eligible accounts\n" +
          "/config - Shows current bot configuration\n\n";
      }

      message +=
        "*General Commands:*\n" +
        "/status - Shows statistics and report\n" +
        "/account <address> - Detailed info about specific account\n" +
        "/help - Show this help message\n\n" +
        (isAdmin
          ? ""
          : "⚠️ *Note:* Some commands are restricted to admin users only.");

      await ctx.reply(message, { parse_mode: "Markdown" });
    });

    // Status command - public
    this.bot.command("status", async (ctx) => {
      await ctx.reply("📊 Generating report...");

      try {
        const report = this.db.getReport();

        const message =
          "📊 *Kora Rent Reclaim Report*\n\n" +
          `👁️ Monitored Accounts: ${report.totalAccountsMonitored}\n` +
          `✅ Active: ${report.activeAccounts}\n` +
          `⏳ Eligible: ${report.eligibleAccounts}\n` +
          `♻️ Reclaimed: ${report.reclaimedAccounts}\n\n` +
          `💰 *Rent Status:*\n` +
          `🔒 Total Locked: ${report.totalRentLocked.toFixed(4)} SOL\n` +
          `✨ Total Reclaimed: ${report.totalRentReclaimed.toFixed(4)} SOL\n` +
          `🎯 Potential Reclaim: ${report.potentialReclaim.toFixed(4)} SOL\n\n` +
          `📅 Generated: ${new Date().toLocaleString()}`;

        await ctx.reply(message, { parse_mode: "Markdown" });
      } catch (err) {
        logger.error("Error generating status:", err);
        await ctx.reply("❌ Error generating status report");
      }
    });

    // Account command - public (now with token account info)
    this.bot.command("account", async (ctx) => {
      const args = ctx.message.text.split(" ");

      if (args.length < 2) {
        await ctx.reply("Usage: /account <address>");
        return;
      }

      const address = args[1];
      await ctx.reply(`🔍 Fetching details for ${address}...`);

      try {
        const details = await this.monitor.getAccountDetails(address);

        let message = `📋 *Account Details*\n\n`;
        message += `Address: \`${address}\`\n\n`;
        message += `Exists: ${details.exists ? "✅" : "❌"}\n`;
        message += `Balance: ${(details.balance / 1e9).toFixed(6)} SOL\n`;
        message += `Owner: ${details.owner}\n`;
        message += `Data Length: ${details.dataLength} bytes\n`;
        message += `Recent Txs: ${details.recentTransactions}\n`;

        // Add token account info if it's a token account
        if (
          details.tokenBalance !== null &&
          details.tokenBalance !== undefined
        ) {
          message += `\n*Token Account Info:*\n`;
          message += `Type: SPL Token Account\n`;

          if (details.tokenBalance === "Error reading token data") {
            message += `Status: ⚠️ Malformed/Corrupted\n`;
          } else {
            const balance = Number(details.tokenBalance) / 1e6; // Assuming 6 decimals
            message += `Token Balance: ${balance.toFixed(6)}\n`;
            message += `Token Mint: \`${details.tokenMint}\`\n`;
            message += `Token Owner: \`${details.tokenOwner}\`\n`;
            message += `Status: ${balance > 0 ? "🟢 Active" : "⚪ Empty"}\n`;

            // Check if operator owns it
            if (details.tokenOwner === this.config.kora.operatorPubkey) {
              message += `\n✅ *Operator-owned account*\n`;
              message += `_Bot can close this account_\n`;
            } else {
              message += `\n👤 *User-owned account*\n`;
              message += `_Only user can close this_\n`;
            }
          }
        }

        message += `\n`;

        if (details.dbRecord) {
          const dbAddr =
            details.dbRecord.accountAddress ||
            (details.dbRecord as any).account_address;
          const dbStatus = details.dbRecord.status;
          const dbType =
            details.dbRecord.accountType ||
            (details.dbRecord as any).account_type;
          const dbRent =
            details.dbRecord.rentAmount ||
            (details.dbRecord as any).rent_amount;
          const dbCreated =
            details.dbRecord.createdAt || (details.dbRecord as any).created_at;

          message += `*Database Record:*\n`;
          message += `Status: ${dbStatus}\n`;
          message += `Type: ${dbType}\n`;
          message += `Created: ${new Date(dbCreated * 1000).toLocaleString()}\n`;
          message += `Rent: ${(dbRent / 1e9).toFixed(6)} SOL\n`;
        } else {
          message += `_Not found in database_\n`;
          message += `Run /scan to discover this account`;
        }

        await ctx.reply(message, { parse_mode: "Markdown" });
      } catch (err) {
        logger.error("Error fetching account details:", err);
        await ctx.reply("❌ Error fetching account details");
      }
    });

    // Admin-only commands
    // Scan command
    this.bot.command(
      "scan",
      this.adminCommand("scan", async (ctx) => {
        await ctx.reply("🔍 Scanning for new sponsored accounts...");

        try {
          const found = await this.discovery.discoverNewAccounts(100);

          await ctx.reply(
            `✅ Scan complete!\n\n` +
              `🆕 Found ${found} new sponsored accounts\n\n` +
              `Use /status to see updated statistics.`,
          );
        } catch (err) {
          logger.error("Error during scan:", err);
          await ctx.reply("❌ Scan failed. Check logs for details.");
        }
      }),
    );

    // Monitor command
    this.bot.command(
      "monitor",
      this.adminCommand("monitor", async (ctx) => {
        await ctx.reply("👁️ Monitoring all active accounts...");

        try {
          const results = await this.monitor.monitorAllAccounts();

          await ctx.reply(
            `✅ Monitoring complete!\n\n` +
              `✓ Checked: ${results.checked} accounts\n` +
              `🚫 Closed: ${results.closed} accounts\n` +
              `⏳ Eligible: ${results.eligible} accounts\n\n` +
              `Use /eligible to see accounts ready for reclaim.`,
          );
        } catch (err) {
          logger.error("Error during monitoring:", err);
          await ctx.reply("❌ Monitoring failed. Check logs for details.");
        }
      }),
    );

    // Eligible command
    this.bot.command(
      "eligible",
      this.adminCommand("eligible", async (ctx) => {
        try {
          const eligible = this.db.getEligibleAccounts();

          if (eligible.length === 0) {
            await ctx.reply("✨ No accounts currently eligible for reclaim.");
            return;
          }

          await ctx.reply(
            `🔄 Fetching live balances for ${eligible.length} accounts...`,
          );

          let message = `⏳ *${eligible.length} Eligible Accounts*\n\n`;

          // Show top 10 by rent amount
          const top10 = eligible.slice(0, 10);

          for (const acc of top10) {
            const address =
              acc.accountAddress || (acc as any).account_address || "UNKNOWN";
            const accountType =
              acc.accountType || (acc as any).account_type || "unknown";

            if (address === "UNKNOWN") {
              message += `• ERROR: Could not read address\n\n`;
              continue;
            }

            // Fetch LIVE balance from blockchain
            let currentBalance =
              acc.rentAmount || (acc as any).rent_amount || 0;
            try {
              const accountInfo =
                await this.monitor["solana"].getAccountInfo(address);
              if (accountInfo) {
                currentBalance = accountInfo.lamports;
              }
            } catch (err) {
              logger.warn(`Could not fetch live balance for ${address}`);
            }

            const rentSol = (currentBalance / 1e9).toFixed(6);
            const shortAddr = address.slice(0, 8) + "..." + address.slice(-8);
            message += `• ${shortAddr}\n  ${rentSol} SOL | ${accountType}\n\n`;
          }

          if (eligible.length > 10) {
            message += `\n_...and ${eligible.length - 10} more_\n\n`;
          }

          message += `_Showing live balances from blockchain_\n`;
          message += `Use /estimate to see total reclaimable amount.`;

          await ctx.reply(message, { parse_mode: "Markdown" });
        } catch (err) {
          logger.error("Error listing eligible accounts:", err);
          await ctx.reply(
            "❌ Error listing eligible accounts. Check logs for details.",
          );
        }
      }),
    );

    // Estimate command
    this.bot.command(
      "estimate",
      this.adminCommand("estimate", async (ctx) => {
        try {
          const estimate = this.reclaimer.estimateReclaimable();

          let message =
            `💰 *Reclaim Estimate*\n\n` +
            `📊 Total Eligible: ${estimate.accountCount} accounts\n` +
            `💎 Total Value: ${estimate.totalSol.toFixed(4)} SOL\n\n` +
            `📋 *By Account Type:*\n`;

          for (const [type, data] of Object.entries(estimate.byType)) {
            message += `• ${type}: ${data.count} accounts (${data.sol.toFixed(4)} SOL)\n`;
          }

          message += `\n⚠️ Dry run: ${this.config.safety.dryRun ? "ON" : "OFF"}\n`;
          message += `🔄 Auto-reclaim: ${this.config.safety.enableAutoReclaim ? "ON" : "OFF"}`;

          await ctx.reply(message, { parse_mode: "Markdown" });
        } catch (err) {
          logger.error("Error estimating reclaim:", err);
          await ctx.reply("❌ Error calculating estimate");
        }
      }),
    );

    // Reclaim command
    this.bot.command(
      "reclaim",
      this.adminCommand("reclaim", async (ctx) => {
        if (!this.config.safety.enableAutoReclaim) {
          await ctx.reply(
            "⚠️ *Auto-reclaim is disabled*\n\n" +
              "Enable it in your configuration to use this command.\n" +
              "Set ENABLE_AUTO_RECLAIM=true in .env",
            { parse_mode: "Markdown" },
          );
          return;
        }

        await ctx.reply("♻️ Starting rent reclaim process...");

        try {
          const results = await this.reclaimer.reclaimAllEligible();

          const status = this.config.safety.dryRun ? "🔍 DRY RUN" : "✅ LIVE";

          let message =
            `${status} *Reclaim Complete*\n\n` +
            `📤 Attempted: ${results.attempted}\n` +
            `✅ Succeeded: ${results.succeeded}\n` +
            `❌ Failed: ${results.failed}\n` +
            `💰 Reclaimed: ${results.totalReclaimed.toFixed(4)} SOL\n\n`;

          // Add details if there are any failures
          if (results.details && results.details.length > 0) {
            const failures = results.details.filter((d) => !d.success);
            const successes = results.details.filter((d) => d.success);

            if (successes.length > 0) {
              message += `*Successfully Reclaimed:*\n`;
              for (const detail of successes.slice(0, 3)) {
                const shortAddr =
                  detail.address.slice(0, 8) + "..." + detail.address.slice(-8);
                message += `✓ ${shortAddr}: ${detail.amount?.toFixed(6)} SOL\n`;
              }
              if (successes.length > 3) {
                message += `_...and ${successes.length - 3} more_\n`;
              }
              message += `\n`;
            }

            if (failures.length > 0) {
              message += `*Cannot Reclaim Yet:*\n`;
              for (const detail of failures.slice(0, 5)) {
                const shortAddr =
                  detail.address.slice(0, 8) + "..." + detail.address.slice(-8);
                // Shorten reason if too long
                let reason = detail.reason;
                if (reason.length > 60) {
                  reason = reason.substring(0, 57) + "...";
                }
                message += `• ${shortAddr}\n  _${reason}_\n`;
              }
              if (failures.length > 5) {
                message += `_...and ${failures.length - 5} more_\n`;
              }
              message += `\n`;
            }
          }

          message += `Use /status to see updated report.`;

          await ctx.reply(message, { parse_mode: "Markdown" });
        } catch (err) {
          logger.error("Error during reclaim:", err);
          await ctx.reply("❌ Reclaim process failed. Check logs for details.");
        }
      }),
    );

    // Config command
    this.bot.command(
      "config",
      this.adminCommand("config", async (ctx) => {
        const message =
          `⚙️ *Current Configuration*\n\n` +
          `*Network:* ${this.config.solana.network}\n` +
          `*Operator:* \`${this.config.kora.operatorPubkey}\`\n\n` +
          `*Monitoring:*\n` +
          `• Scan Interval: ${this.config.monitoring.scanIntervalMinutes} min\n` +
          `• Inactivity Days: ${this.config.monitoring.inactivityDays}\n` +
          `• Min Reclaim: ${this.config.monitoring.minRentToReclaim} SOL\n\n` +
          `*Safety:*\n` +
          `• Dry Run: ${this.config.safety.dryRun ? "✅" : "❌"}\n` +
          `• Auto-Reclaim: ${this.config.safety.enableAutoReclaim ? "✅" : "❌"}\n` +
          `• Whitelist: ${this.config.safety.whitelistAccounts.length} accounts\n\n` +
          `*Database:* ${this.config.database.path}`;

        await ctx.reply(message, { parse_mode: "Markdown" });
      }),
    );
  }

  /**
   * Start the bot
   */
  async start() {
    try {
      await this.bot.launch();
      logger.info("Telegram bot started successfully");
      logger.info(`Bot username: @${this.bot.botInfo?.username}`);
    } catch (err: any) {
      logger.error("Failed to start Telegram bot:", err);

      // Provide helpful error messages
      if (err.code === "ETIMEDOUT" || err.code === "ENOTFOUND") {
        logger.error("Network connectivity issue. Please check:");
        logger.error("1. Your internet connection");
        logger.error(
          "2. Firewall settings (allow outbound HTTPS to api.telegram.org)",
        );
        logger.error("3. VPN/proxy if in a restricted region");
        logger.error(
          "4. Try: curl https://api.telegram.org/bot<YOUR_TOKEN>/getMe",
        );
      } else if (err.response?.error_code === 401) {
        logger.error(
          "Invalid bot token. Please check TELEGRAM_BOT_TOKEN in .env",
        );
      }

      throw err;
    }
  }

  /**
   * Stop the bot gracefully
   */
  async stop() {
    this.bot.stop("SIGTERM");
    logger.info("Telegram bot stopped");
  }

  /**
   * Send notification to all admins
   */
  async notifyAdmins(message: string) {
    for (const adminId of this.config.telegram.adminIds) {
      try {
        await this.bot.telegram.sendMessage(adminId, message, {
          parse_mode: "Markdown",
        });
      } catch (err) {
        logger.error(`Failed to notify admin ${adminId}:`, err);
      }
    }
  }
}

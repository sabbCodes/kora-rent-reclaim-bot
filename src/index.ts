import dotenv from "dotenv";
import cron from "node-cron";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { logger } from "./utils/logger";
import { initializeDatabase } from "./database/schema";
import { DatabaseService } from "./database/db";
import { SolanaService } from "./utils/solana";
import { AccountDiscoveryService } from "./services/accountDiscovery";
import { AccountMonitorService } from "./services/accountMonitor";
import { RentReclaimService } from "./services/rentReclaimer";
import { KoraTelegramBot } from "./bot/telegram";
import { Config } from "./types";
// import path from "path";

// Load environment variables
dotenv.config();

/**
 * Parse private key from various formats
 */
function parsePrivateKey(privateKeyString: string): Keypair | undefined {
  try {
    // Try base58 format first (most common)
    const decoded = bs58.decode(privateKeyString);
    return Keypair.fromSecretKey(decoded);
  } catch (e1) {
    try {
      // Try base64 format
      const decoded = Buffer.from(privateKeyString, "base64");
      return Keypair.fromSecretKey(decoded);
    } catch (e2) {
      try {
        // Try JSON array format [1,2,3,...]
        const parsed = JSON.parse(privateKeyString);
        if (Array.isArray(parsed)) {
          return Keypair.fromSecretKey(Uint8Array.from(parsed));
        }
      } catch (e3) {
        logger.error(
          "Failed to parse private key. Supported formats: base58, base64, or JSON array",
        );
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * Load configuration from environment variables
 */
function loadConfig(): Config {
  const required = [
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_ADMIN_IDS",
    "SOLANA_RPC_URL",
    "KORA_OPERATOR_PUBKEY",
  ];

  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  // Parse operator keypair if provided
  let operatorKeypair: Keypair | undefined;
  if (process.env.KORA_OPERATOR_PRIVATE_KEY) {
    operatorKeypair = parsePrivateKey(process.env.KORA_OPERATOR_PRIVATE_KEY);
    if (!operatorKeypair) {
      logger.warn(
        "Private key provided but could not be parsed. Auto-reclaim will be disabled.",
      );
    }
  }

  return {
    telegram: {
      token: process.env.TELEGRAM_BOT_TOKEN!,
      adminIds: process.env
        .TELEGRAM_ADMIN_IDS!.split(",")
        .map((id) => parseInt(id.trim())),
    },
    solana: {
      rpcUrl: process.env.SOLANA_RPC_URL!,
      wsUrl:
        process.env.SOLANA_WS_URL ||
        process.env.SOLANA_RPC_URL!.replace("https", "wss"),
      network: (process.env.NETWORK || "devnet") as "devnet" | "mainnet-beta",
    },
    kora: {
      operatorPubkey: process.env.KORA_OPERATOR_PUBKEY!,
      operatorKeypair,
    },
    monitoring: {
      scanIntervalMinutes: parseInt(process.env.SCAN_INTERVAL_MINUTES || "10"),
      inactivityDays: parseInt(process.env.ACCOUNT_INACTIVITY_DAYS || "30"),
      minRentToReclaim: parseFloat(
        process.env.MIN_RENT_TO_RECLAIM_SOL || "0.0001",
      ),
    },
    safety: {
      dryRun: process.env.DRY_RUN === "true",
      enableAutoReclaim: process.env.ENABLE_AUTO_RECLAIM === "true",
      whitelistAccounts:
        process.env.WHITELIST_ACCOUNTS?.split(",").map((a) => a.trim()) || [],
    },
    database: {
      path: process.env.DATABASE_PATH || "./data/kora-rent.db",
    },
  };
}

/**
 * Main application class
 */
class KoraRentBotApp {
  private config: Config;
  private db!: DatabaseService;
  private solana!: SolanaService;
  private discovery!: AccountDiscoveryService;
  private monitor!: AccountMonitorService;
  private reclaimer!: RentReclaimService;
  private bot!: KoraTelegramBot;

  constructor(config: Config) {
    this.config = config;
  }

  /**
   * Initialize all services
   */
  async initialize() {
    logger.info("Initializing Kora Rent Reclaim Bot...");
    logger.info(`Network: ${this.config.solana.network}`);
    logger.info(`Operator: ${this.config.kora.operatorPubkey}`);

    // Initialize database
    const dbInstance = initializeDatabase(this.config.database.path);
    this.db = new DatabaseService(dbInstance);

    // Initialize Solana service
    this.solana = new SolanaService(this.config.solana.rpcUrl);

    // Initialize core services
    this.discovery = new AccountDiscoveryService(
      this.config.solana.rpcUrl,
      this.config.kora.operatorPubkey,
      this.db,
    );

    this.monitor = new AccountMonitorService(this.solana, this.db, this.config);

    this.reclaimer = new RentReclaimService(
      this.config.solana.rpcUrl,
      this.config.kora.operatorKeypair,
      this.db,
      this.config,
    );

    // Initialize Telegram bot
    this.bot = new KoraTelegramBot(
      this.config.telegram.token,
      this.db,
      this.discovery,
      this.monitor,
      this.reclaimer,
      this.config,
    );

    logger.info("All services initialized successfully");
  }

  /**
   * Setup automated tasks
   */
  setupAutomation() {
    const cronPattern = `*/${this.config.monitoring.scanIntervalMinutes} * * * *`;

    logger.info(
      `Setting up automated monitoring every ${this.config.monitoring.scanIntervalMinutes} minutes`,
    );

    // Scheduled account discovery
    cron.schedule(cronPattern, async () => {
      logger.info("Running scheduled account discovery...");
      try {
        const found = await this.discovery.discoverNewAccounts(100);
        if (found > 0) {
          await this.bot.notifyAdmins(
            `🔍 Discovered ${found} new sponsored accounts`,
          );
        }
      } catch (err) {
        logger.error("Scheduled discovery failed:", err);
      }
    });

    // Scheduled monitoring
    cron.schedule(cronPattern, async () => {
      logger.info("Running scheduled account monitoring...");
      try {
        const results = await this.monitor.monitorAllAccounts();
        if (results.eligible > 0) {
          await this.bot.notifyAdmins(
            `⏳ ${results.eligible} accounts are now eligible for rent reclaim`,
          );
        }
      } catch (err) {
        logger.error("Scheduled monitoring failed:", err);
      }
    });

    // Scheduled auto-reclaim (if enabled)
    if (this.config.safety.enableAutoReclaim) {
      cron.schedule("0 */6 * * *", async () => {
        // Every 6 hours
        logger.info("Running scheduled auto-reclaim...");
        try {
          const results = await this.reclaimer.reclaimAllEligible();
          if (results.succeeded > 0) {
            await this.bot.notifyAdmins(
              `♻️ Auto-reclaim complete: ${results.succeeded} accounts, ${results.totalReclaimed.toFixed(4)} SOL reclaimed`,
            );
          }
        } catch (err) {
          logger.error("Scheduled reclaim failed:", err);
        }
      });
    }
  }

  /**
   * Start the application
   */
  async start() {
    await this.initialize();
    this.setupAutomation();
    await this.bot.start();

    logger.info("🚀 Kora Rent Reclaim Bot is running!");

    // Graceful shutdown
    process.once("SIGINT", () => this.shutdown("SIGINT"));
    process.once("SIGTERM", () => this.shutdown("SIGTERM"));
  }

  /**
   * Shutdown gracefully
   */
  async shutdown(signal: string) {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    await this.bot.stop();
    process.exit(0);
  }
}

// ============================================================================
// Application Entry Point
// ============================================================================

async function main() {
  try {
    const config = loadConfig();
    const app = new KoraRentBotApp(config);
    await app.start();
  } catch (err) {
    logger.error("Fatal error:", err);
    process.exit(1);
  }
}

// Run the application
if (require.main === module) {
  main();
}

export { KoraRentBotApp, loadConfig };

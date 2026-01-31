// Monitors the status of sponsored accounts and identifies eligible ones

import { logger } from "../utils/logger";
import { DatabaseService } from "../database/db";
import { SolanaService } from "../utils/solana";
import { Config } from "../types";

export class AccountMonitorService {
  constructor(
    private solana: SolanaService,
    private db: DatabaseService,
    private config: Config,
  ) {}

  /**
   * Monitor all active accounts and update their status
   */
  async monitorAllAccounts(): Promise<{
    checked: number;
    closed: number;
    eligible: number;
  }> {
    logger.info("Starting account monitoring cycle...");

    const activeAccounts = this.db.getAccountsByStatus("active");
    logger.info(`Monitoring ${activeAccounts.length} active accounts`);

    let checked = 0;
    let closed = 0;
    let eligible = 0;

    for (const account of activeAccounts) {
      try {
        // Get address from either camelCase or snake_case (defensive)
        const address =
          account.accountAddress || (account as any).account_address;

        // Debug: log what we got
        logger.info(`Checking account: ${address || "UNDEFINED"}`);

        if (!address) {
          logger.error("Account has no address:", account);
          logger.error("Account keys:", Object.keys(account));
          continue;
        }

        const status = await this.checkAccountStatus(address);

        if (status === "closed") {
          this.db.updateAccountStatus(address, "eligible", 0);
          closed++;
          eligible++;
          logger.info(`Account ${address} is closed and eligible for reclaim`);
        } else if (status === "eligible") {
          this.db.updateAccountStatus(
            address,
            "eligible",
            account.currentBalance || (account as any).current_balance,
          );
          eligible++;
          logger.info(`Account ${address} is eligible for reclaim`);
        } else {
          // Still active, update balance
          const balance = await this.solana.getAccountBalance(address);
          this.db.updateAccountStatus(address, "active", balance);
        }

        checked++;

        // Rate limiting
        if (checked % 10 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      } catch (err) {
        const address =
          account.accountAddress ||
          (account as any).account_address ||
          "UNDEFINED";
        logger.error(`Error monitoring account ${address}:`, err);
      }
    }

    logger.info(
      `Monitoring complete: ${checked} checked, ${closed} closed, ${eligible} eligible`,
    );

    return { checked, closed, eligible };
  }

  /**
   * Check if a single account is eligible for rent reclaim
   */
  private async checkAccountStatus(
    address: string,
  ): Promise<"active" | "closed" | "eligible"> {
    // Check if account is closed
    const isClosed = await this.solana.isAccountClosed(address);
    if (isClosed) {
      return "closed";
    }

    // Check if whitelisted (never reclaim)
    if (this.config.safety.whitelistAccounts.includes(address)) {
      return "active";
    }

    // Check for inactivity
    const recentTxs = await this.solana.getRecentTransactions(address, 5);

    if (recentTxs.length === 0) {
      // No recent transactions - check account age
      const account = this.db
        .getAccountsByStatus("active")
        .find((a) => a.accountAddress === address);

      if (account) {
        // Fix: created_at is in seconds, convert to milliseconds
        const createdAtMs = account.createdAt * 1000;
        const ageMs = Date.now() - createdAtMs;
        const ageDays = ageMs / (1000 * 60 * 60 * 24);

        logger.info(
          `Account ${address} age: ${ageDays.toFixed(4)} days (threshold: ${this.config.monitoring.inactivityDays})`,
        );

        if (ageDays > this.config.monitoring.inactivityDays) {
          logger.info(
            `Account ${address} is older than threshold - marking eligible`,
          );
          return "eligible";
        }
      }
    } else {
      logger.info(
        `Account ${address} has ${recentTxs.length} recent transactions - still active`,
      );
    }

    // Check if it's a token account with zero balance
    const accountInfo = await this.solana.getAccountInfo(address);
    if (
      accountInfo &&
      accountInfo.owner.toString() ===
        "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
    ) {
      // This is a token account - check if balance is zero
      if (recentTxs.length === 0) {
        logger.info(
          `Token account ${address} with no recent activity - marking eligible`,
        );
        return "eligible";
      }
    }

    return "active";
  }

  /**
   * Get detailed status of a specific account
   */
  async getAccountDetails(address: string) {
    const accountInfo = await this.solana.getAccountInfo(address);
    const recentTxs = await this.solana.getRecentTransactions(address, 10);

    // Get from database
    const dbRecord =
      this.db.getAccountsByStatus("active").find((a) => {
        const addr = a.accountAddress || (a as any).account_address;
        return addr === address;
      }) ||
      this.db.getAccountsByStatus("eligible").find((a) => {
        const addr = a.accountAddress || (a as any).account_address;
        return addr === address;
      });

    // If it's a token account, try to get token balance
    let tokenBalance: string | null = null;
    let tokenMint: string | null = null;
    let tokenOwner: string | null = null;

    if (
      accountInfo &&
      accountInfo.owner.toString() ===
        "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
    ) {
      try {
        const { getAccount } = await import("@solana/spl-token");
        const { PublicKey } = await import("@solana/web3.js");

        const tokenAccount = await getAccount(
          this.solana["connection"],
          new PublicKey(address),
        );
        tokenBalance = tokenAccount.amount.toString();
        tokenMint = tokenAccount.mint.toString();
        tokenOwner = tokenAccount.owner.toString();
      } catch (err) {
        // Token account might be malformed
        tokenBalance = "Error reading token data";
      }
    }

    return {
      address,
      exists: accountInfo !== null,
      balance: accountInfo?.lamports || 0,
      owner: accountInfo?.owner.toString() || "N/A",
      dataLength: accountInfo?.data.length || 0,
      recentTransactions: recentTxs.length,
      lastActivity: recentTxs[0]?.blockTime || null,
      tokenBalance,
      tokenMint,
      tokenOwner,
      dbRecord,
    };
  }
}

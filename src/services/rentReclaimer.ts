// Handles the actual reclamation of rent from closed accounts

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  SystemProgram,
  sendAndConfirmTransaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  getAccount,
  closeAccount,
  createCloseAccountInstruction,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { logger } from "../utils/logger";
import { DatabaseService } from "../database/db";
import { Config } from "../types";

export class RentReclaimService {
  private connection: Connection;
  private operatorKeypair?: Keypair;
  private db: DatabaseService;
  private config: Config;

  constructor(
    rpcUrl: string,
    operatorKeypair: Keypair | undefined,
    db: DatabaseService,
    config: Config,
  ) {
    this.connection = new Connection(rpcUrl, "confirmed");
    this.operatorKeypair = operatorKeypair;
    this.db = db;
    this.config = config;
  }

  /**
   * Reclaim rent from all eligible accounts
   */
  async reclaimAllEligible(): Promise<{
    attempted: number;
    succeeded: number;
    failed: number;
    totalReclaimed: number;
    details: Array<{
      address: string;
      success: boolean;
      reason: string;
      amount?: number;
    }>;
  }> {
    if (this.config.safety.dryRun) {
      logger.warn("DRY RUN MODE - No actual transactions will be sent");
    }

    if (!this.config.safety.enableAutoReclaim) {
      logger.warn("Auto-reclaim is disabled. Enable it in config to proceed.");
      return {
        attempted: 0,
        succeeded: 0,
        failed: 0,
        totalReclaimed: 0,
        details: [],
      };
    }

    const eligibleAccounts = this.db.getEligibleAccounts();
    logger.info(
      `Found ${eligibleAccounts.length} eligible accounts for reclaim`,
    );

    let attempted = 0;
    let succeeded = 0;
    let failed = 0;
    let totalReclaimed = 0;
    const details: Array<{
      address: string;
      success: boolean;
      reason: string;
      amount?: number;
    }> = [];

    for (const account of eligibleAccounts) {
      // Handle both camelCase and snake_case
      const address =
        account.accountAddress || (account as any).account_address;
      const dbRentAmount = account.rentAmount || (account as any).rent_amount;
      const minRent = this.config.monitoring.minRentToReclaim * 1e9;

      if (!address) {
        logger.error("Account has no address, skipping");
        continue;
      }

      // Fetch CURRENT rent amount from blockchain (not database!)
      let actualRentAmount = dbRentAmount;
      try {
        const accountInfo = await this.connection.getAccountInfo(
          new PublicKey(address),
        );
        if (accountInfo) {
          actualRentAmount = accountInfo.lamports;
          logger.info(
            `Account ${address}: DB rent = ${dbRentAmount}, Actual balance = ${actualRentAmount}`,
          );
        } else {
          logger.info(`Account ${address} no longer exists - already closed`);
          actualRentAmount = 0;
        }
      } catch (err) {
        logger.warn(
          `Could not fetch current balance for ${address}, using DB value`,
        );
      }

      // Skip if rent is below minimum threshold
      if (actualRentAmount < minRent && actualRentAmount > 0) {
        const reason = `Rent below threshold (${(actualRentAmount / 1e9).toFixed(6)} < ${this.config.monitoring.minRentToReclaim} SOL)`;
        logger.info(`Skipping ${address} - ${reason}`);
        details.push({ address, success: false, reason });
        continue;
      }

      attempted++;

      try {
        const result = await this.reclaimSingleAccount(address);

        if (result.success) {
          succeeded++;
          totalReclaimed += actualRentAmount; // Use actual amount, not DB amount!
          const reason = result.signature || "Successfully reclaimed";
          logger.info(
            `✓ Reclaimed ${actualRentAmount / 1e9} SOL from ${address}`,
          );
          details.push({
            address,
            success: true,
            reason,
            amount: actualRentAmount / 1e9,
          });
        } else {
          failed++;
          const reason = result.error || "Unknown error";
          logger.error(`✗ Failed to reclaim from ${address}: ${reason}`);
          details.push({ address, success: false, reason });
        }

        // Rate limiting
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } catch (err: any) {
        failed++;
        const reason = err.message || "Unknown error";
        logger.error(`Error reclaiming from ${address}:`, err);
        details.push({ address, success: false, reason });
      }
    }

    const summary = {
      attempted,
      succeeded,
      failed,
      totalReclaimed: totalReclaimed / 1e9,
      details,
    };

    logger.info("Reclaim cycle complete:", {
      attempted,
      succeeded,
      failed,
      totalReclaimed: summary.totalReclaimed,
    });
    return summary;
  }

  /**
   * Reclaim rent from a single account
   *
   * IMPORTANT: This can only close accounts where:
   * 1. Token balance is zero, OR
   * 2. We have authority to transfer tokens (testing only)
   */
  async reclaimSingleAccount(address: string): Promise<{
    success: boolean;
    signature?: string;
    error?: string;
  }> {
    try {
      const pubkey = new PublicKey(address);
      const accountInfo = await this.connection.getAccountInfo(pubkey);

      // Account already closed - mark as reclaimed
      if (!accountInfo || accountInfo.lamports === 0) {
        logger.info(`Account ${address} is already closed`);
        this.db.markAsReclaimed(address, "account-already-closed");
        return { success: true, signature: "account-already-closed" };
      }

      // Account still has balance - check if we can close it
      logger.info(
        `Account ${address} still has ${accountInfo.lamports} lamports`,
      );

      // Check if it's a token account
      const isTokenAccount =
        accountInfo.owner.toString() === TOKEN_PROGRAM_ID.toString();

      if (!isTokenAccount) {
        return {
          success: false,
          error:
            "Only token accounts can be actively closed. System accounts must close naturally.",
        };
      }

      // It's a token account - check if we can close it
      logger.info(`Checking if token account ${address} can be closed...`);

      try {
        // Get token account data
        const tokenAccount = await getAccount(this.connection, pubkey);

        // CRITICAL: Check who owns this account
        const accountOwner = tokenAccount.owner.toString();
        const closeAuthority =
          tokenAccount.closeAuthority?.toString() || accountOwner;
        const operatorPubkey = this.operatorKeypair?.publicKey.toString();

        logger.info(`Token account details:`);
        logger.info(`  Address: ${address}`);
        logger.info(`  Owner: ${accountOwner}`);
        logger.info(`  Close authority: ${closeAuthority}`);
        logger.info(`  Operator: ${operatorPubkey}`);
        logger.info(`  Token balance: ${tokenAccount.amount.toString()}`);
        logger.info(`  Mint: ${tokenAccount.mint.toString()}`);

        // Need operator keypair to sign
        if (!this.operatorKeypair) {
          return {
            success: false,
            error: "Operator keypair required for closing accounts",
          };
        }

        // Check if operator owns this account
        const operatorOwnsAccount = accountOwner === operatorPubkey;
        const operatorCanClose = closeAuthority === operatorPubkey;

        if (!operatorOwnsAccount && !operatorCanClose) {
          // We don't have authority - can't close
          if (tokenAccount.amount > 0n) {
            return {
              success: false,
              error:
                `Cannot close: Account owned by ${accountOwner.slice(0, 8)}... (not operator). ` +
                `Has ${Number(tokenAccount.amount) / 1e6} tokens. Only owner can close it. ` +
                `Rent will be reclaimed when owner closes the account.`,
            };
          } else {
            return {
              success: false,
              error:
                `Cannot close: Account owned by ${accountOwner.slice(0, 8)}... (not operator). ` +
                `Only the account owner can close it.`,
            };
          }
        }

        // We have authority! Check if we need to transfer tokens first
        if (tokenAccount.amount > 0n) {
          const tokenBalance = Number(tokenAccount.amount) / 1e6; // Assuming 6 decimals
          logger.info(`⚠️ Token account has balance: ${tokenBalance} tokens`);
          logger.info(
            `✓ Operator owns this account - can transfer tokens and close`,
          );

          if (this.config.safety.dryRun) {
            logger.info(
              `[DRY RUN] Would transfer ${tokenBalance} tokens to operator`,
            );
            logger.info(
              `[DRY RUN] Would close account and reclaim ${accountInfo.lamports} lamports`,
            );
            return {
              success: true,
              signature: "dry-run-transfer-and-close",
            };
          }

          // LIVE MODE: Transfer tokens to operator's main token account first
          // TODO: Implement token transfer + close
          // For now, return instructive error
          return {
            success: false,
            error:
              `Operator owns this account with ${tokenBalance} tokens. ` +
              `Token transfer + close not yet implemented. ` +
              `Manual action needed: transfer tokens then close account.`,
          };
        }

        // Token balance is zero and we have authority - we can close it!
        logger.info(
          `✓ Token account has zero balance and operator has authority`,
        );
        logger.info(`✓ Can close account and reclaim rent`);

        // Dry run mode - simulate success
        if (this.config.safety.dryRun) {
          logger.info(`[DRY RUN] Would close token account ${address}`);
          logger.info(
            `[DRY RUN] Rent (${accountInfo.lamports} lamports) would return to ${this.operatorKeypair.publicKey.toString()}`,
          );
          return { success: true, signature: "dry-run-close-account" };
        }

        // LIVE MODE - Actually close the account
        logger.info(`Closing token account ${address}...`);
        logger.info(
          `Rent destination: ${this.operatorKeypair.publicKey.toString()}`,
        );

        // Create close account instruction
        const closeInstruction = createCloseAccountInstruction(
          pubkey, // Account to close
          this.operatorKeypair.publicKey, // Destination for rent
          this.operatorKeypair.publicKey, // Authority
          [], // No multisig
          TOKEN_PROGRAM_ID,
        );

        // Build transaction
        const transaction = new Transaction().add(closeInstruction);

        // Get recent blockhash
        const { blockhash } = await this.connection.getLatestBlockhash();
        transaction.recentBlockhash = blockhash;
        transaction.feePayer = this.operatorKeypair.publicKey;

        // Sign and send
        logger.info(`Sending close account transaction...`);
        const signature = await sendAndConfirmTransaction(
          this.connection,
          transaction,
          [this.operatorKeypair],
          {
            commitment: "confirmed",
            maxRetries: 3,
          },
        );

        logger.info(`✅ Account closed successfully! Signature: ${signature}`);
        logger.info(
          `Reclaimed ${accountInfo.lamports / 1e9} SOL to operator wallet`,
        );

        // Mark as reclaimed in database
        this.db.markAsReclaimed(address, signature);

        return {
          success: true,
          signature,
        };
      } catch (tokenErr: any) {
        logger.error(`Error processing token account ${address}:`, tokenErr);

        // More specific error messages
        if (tokenErr.name === "TokenInvalidAccountSizeError") {
          return {
            success: false,
            error:
              "Token account data is malformed or corrupted. Cannot read account information.",
          };
        }

        if (tokenErr.name === "TokenAccountNotFoundError") {
          return {
            success: false,
            error: "Token account not found or invalid",
          };
        }

        return {
          success: false,
          error: `Failed to close token account: ${tokenErr.message || tokenErr.name || "Unknown error"}`,
        };
      }
    } catch (err: any) {
      logger.error(`Error reclaiming from ${address}:`, err);
      return {
        success: false,
        error: err.message || "Unknown error",
      };
    }
  }

  /**
   * Estimate total reclaimable rent
   */
  estimateReclaimable(): {
    accountCount: number;
    totalSol: number;
    byType: Record<string, { count: number; sol: number }>;
  } {
    const eligible = this.db.getEligibleAccounts();

    const byType: Record<string, { count: number; sol: number }> = {};
    let totalLamports = 0;

    for (const account of eligible) {
      // Handle both camelCase and snake_case
      const accountType =
        account.accountType || (account as any).account_type || "unknown";
      const rentAmount =
        account.rentAmount || (account as any).rent_amount || 0;

      if (!byType[accountType]) {
        byType[accountType] = { count: 0, sol: 0 };
      }

      byType[accountType].count++;
      byType[accountType].sol += rentAmount / 1e9;
      totalLamports += rentAmount;
    }

    return {
      accountCount: eligible.length,
      totalSol: totalLamports / 1e9,
      byType,
    };
  }
}

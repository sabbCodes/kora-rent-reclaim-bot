// Discovers accounts sponsored by the Kora node operator

import {
  Connection,
  PublicKey,
  ParsedTransactionWithMeta,
} from "@solana/web3.js";
import { logger } from "../utils/logger";
import { DatabaseService } from "../database/db";
import { SponsoredAccount } from "../types";

export class AccountDiscoveryService {
  private connection: Connection;
  private operatorPubkey: PublicKey;
  private db: DatabaseService;

  // Standard rent amounts for different account types
  private readonly RENT_AMOUNTS = {
    TOKEN_ACCOUNT: 2039280, // ~0.00203928 SOL
    EMPTY_ACCOUNT: 890880, // ~0.00089088 SOL
  };

  constructor(rpcUrl: string, operatorPubkey: string, db: DatabaseService) {
    this.connection = new Connection(rpcUrl, "confirmed");
    this.operatorPubkey = new PublicKey(operatorPubkey);
    this.db = db;
  }

  /**
   * Discover new accounts sponsored by the Kora operator
   * Scans recent transactions where operator was the fee payer
   */
  async discoverNewAccounts(limit: number = 100): Promise<number> {
    try {
      logger.info("Starting account discovery...");

      // Get recent signatures where operator was fee payer
      const signatures = await this.connection.getSignaturesForAddress(
        this.operatorPubkey,
        { limit },
      );

      logger.info(`Found ${signatures.length} transactions to analyze`);

      let newAccountsFound = 0;

      for (const sigInfo of signatures) {
        try {
          const accounts = await this.analyzeTransaction(sigInfo.signature);
          newAccountsFound += accounts.length;
        } catch (err) {
          logger.error(`Error analyzing tx ${sigInfo.signature}:`, err);
        }
      }

      logger.info(
        `Discovery complete. Found ${newAccountsFound} new sponsored accounts`,
      );
      return newAccountsFound;
    } catch (err) {
      logger.error("Account discovery failed:", err);
      throw err;
    }
  }

  /**
   * Analyze a single transaction to find sponsored accounts
   */
  private async analyzeTransaction(
    signature: string,
  ): Promise<SponsoredAccount[]> {
    const tx = await this.connection.getParsedTransaction(signature, {
      maxSupportedTransactionVersion: 0,
    });

    if (!tx || !tx.meta) {
      return [];
    }

    const sponsoredAccounts: SponsoredAccount[] = [];

    // Check if operator was fee payer
    const feePayer = tx.transaction.message.accountKeys[0].pubkey.toString();
    if (feePayer !== this.operatorPubkey.toString()) {
      return [];
    }

    // Find accounts created in this transaction
    const preBalances = tx.meta.preBalances;
    const postBalances = tx.meta.postBalances;

    for (let i = 0; i < tx.transaction.message.accountKeys.length; i++) {
      const account = tx.transaction.message.accountKeys[i];
      const preBalance = preBalances[i];
      const postBalance = postBalances[i];

      // Account was created if it had 0 balance before and has balance after
      if (preBalance === 0 && postBalance > 0) {
        const accountInfo = await this.connection.getAccountInfo(
          account.pubkey,
        );

        if (accountInfo) {
          const sponsoredAccount = this.createSponsoredAccountRecord(
            account.pubkey.toString(),
            signature,
            accountInfo,
            postBalance,
            tx,
          );

          sponsoredAccounts.push(sponsoredAccount);
          this.db.insertAccount(sponsoredAccount);

          logger.info(
            `New sponsored account found: ${account.pubkey.toString()}`,
          );
        }
      }
    }

    return sponsoredAccounts;
  }

  /**
   * Create a SponsoredAccount record from transaction data
   */
  private createSponsoredAccountRecord(
    address: string,
    txSignature: string,
    accountInfo: any,
    balance: number,
    tx: ParsedTransactionWithMeta,
  ): SponsoredAccount {
    // Determine account type based on owner and data
    let accountType: "token" | "program" | "system" = "system";
    let tokenMint: string | undefined;

    const owner = accountInfo.owner.toString();

    // Token Program owns SPL token accounts
    if (owner === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") {
      accountType = "token";

      // Try to extract token mint from parsed data
      const parsedData = this.extractTokenMintFromTx(tx, address);
      tokenMint = parsedData;
    } else if (accountInfo.executable) {
      accountType = "program";
    }

    // Estimate rent amount based on account type
    const rentAmount =
      accountType === "token"
        ? this.RENT_AMOUNTS.TOKEN_ACCOUNT
        : this.RENT_AMOUNTS.EMPTY_ACCOUNT;

    return {
      accountAddress: address,
      createdAt: tx.blockTime || Date.now() / 1000,
      createdByTx: txSignature,
      accountType,
      rentAmount,
      currentBalance: balance,
      tokenMint,
      lastChecked: Date.now(),
      status: "active",
    };
  }

  /**
   * Extract token mint from transaction instructions
   */
  private extractTokenMintFromTx(
    tx: ParsedTransactionWithMeta,
    accountAddress: string,
  ): string | undefined {
    try {
      const instructions = tx.transaction.message.instructions;

      for (const ix of instructions) {
        if ("parsed" in ix && ix.parsed) {
          const parsed = ix.parsed;

          // Look for InitializeAccount or InitializeAccount2/3
          if (
            parsed.type === "initializeAccount" ||
            parsed.type === "initializeAccount2" ||
            parsed.type === "initializeAccount3"
          ) {
            if (parsed.info?.account === accountAddress) {
              return parsed.info?.mint;
            }
          }
        }
      }
    } catch (err) {
      logger.warn(`Could not extract token mint for ${accountAddress}:`, err);
    }

    return undefined;
  }

  /**
   * Backfill historical accounts from a specific date
   */
  async backfillAccounts(
    startDate: Date,
    batchSize: number = 100,
  ): Promise<number> {
    logger.info(`Starting backfill from ${startDate.toISOString()}`);

    let totalFound = 0;
    let beforeSignature: string | undefined;
    let shouldContinue = true;

    while (shouldContinue) {
      const signatures = await this.connection.getSignaturesForAddress(
        this.operatorPubkey,
        { limit: batchSize, before: beforeSignature },
      );

      if (signatures.length === 0) {
        break;
      }

      for (const sigInfo of signatures) {
        // Stop if we've reached the start date
        if (
          sigInfo.blockTime &&
          sigInfo.blockTime < startDate.getTime() / 1000
        ) {
          shouldContinue = false;
          break;
        }

        try {
          const accounts = await this.analyzeTransaction(sigInfo.signature);
          totalFound += accounts.length;
        } catch (err) {
          logger.error(`Error in backfill for tx ${sigInfo.signature}:`, err);
        }
      }

      beforeSignature = signatures[signatures.length - 1]?.signature;

      logger.info(`Backfill progress: ${totalFound} accounts found so far...`);

      // Rate limiting
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    logger.info(`Backfill complete. Total accounts found: ${totalFound}`);
    return totalFound;
  }
}

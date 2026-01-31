import { Connection, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { logger } from "../utils/logger";

export class SolanaService {
  private connection: Connection;

  constructor(rpcUrl: string) {
    this.connection = new Connection(rpcUrl, "confirmed");
  }

  async getAccountInfo(address: string) {
    try {
      const pubkey = new PublicKey(address);
      const info = await this.connection.getAccountInfo(pubkey);
      return info;
    } catch (err) {
      logger.error(`Error fetching account info for ${address}:`, err);
      return null;
    }
  }

  async isAccountClosed(address: string): Promise<boolean> {
    const info = await this.getAccountInfo(address);
    return info === null || info.lamports === 0;
  }

  async getAccountBalance(address: string): Promise<number> {
    const info = await this.getAccountInfo(address);
    return info?.lamports || 0;
  }

  async getRecentTransactions(address: string, limit: number = 10) {
    try {
      const pubkey = new PublicKey(address);
      const signatures = await this.connection.getSignaturesForAddress(pubkey, {
        limit,
      });
      return signatures;
    } catch (err) {
      logger.error(`Error fetching transactions for ${address}:`, err);
      return [];
    }
  }

  lamportsToSol(lamports: number): number {
    return lamports / LAMPORTS_PER_SOL;
  }

  solToLamports(sol: number): number {
    return Math.floor(sol * LAMPORTS_PER_SOL);
  }
}

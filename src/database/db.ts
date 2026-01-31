import Database from "better-sqlite3";
import { ReclaimReport, SponsoredAccount } from "../types";

export class DatabaseService {
  constructor(private db: Database.Database) {}

  insertAccount(account: SponsoredAccount): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO sponsored_accounts
      (account_address, created_at, created_by_tx, account_type, rent_amount,
      current_balance, token_mint, last_checked, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      account.accountAddress,
      account.createdAt,
      account.createdByTx,
      account.accountType,
      account.rentAmount,
      account.currentBalance,
      account.tokenMint || null,
      account.lastChecked,
      account.status,
    );
  }

  updateAccountStatus(address: string, status: string, balance: number): void {
    const stmt = this.db.prepare(`
      UPDATE sponsored_accounts
      SET status = ?, current_balance = ?, last_checked = ?
      WHERE account_address = ?
    `);

    stmt.run(status, balance, Date.now(), address);
  }

  markAsReclaimed(address: string, tx: string): void {
    const stmt = this.db.prepare(`
      UPDATE sponsored_accounts
      SET status = 'reclaimed', reclaimed_at = ?, reclaimed_tx = ?
      WHERE account_address = ?
    `);

    stmt.run(Date.now(), tx, address);
  }

  getEligibleAccounts(): SponsoredAccount[] {
    const stmt = this.db.prepare(`
      SELECT * FROM sponsored_accounts
      WHERE status = 'eligible'
      ORDER BY rent_amount DESC
    `);

    return stmt.all() as SponsoredAccount[];
  }

  getAccountsByStatus(status: string): SponsoredAccount[] {
    const stmt = this.db.prepare(`
      SELECT * FROM sponsored_accounts
      WHERE status = ?
    `);

    return stmt.all(status) as SponsoredAccount[];
  }

  getReport(): ReclaimReport {
    const stats = this.db
      .prepare(
        `
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN status = 'eligible' THEN 1 ELSE 0 END) as eligible,
        SUM(CASE WHEN status = 'reclaimed' THEN 1 ELSE 0 END) as reclaimed,
        SUM(CASE WHEN status != 'reclaimed' THEN rent_amount ELSE 0 END) as locked,
        SUM(CASE WHEN status = 'reclaimed' THEN rent_amount ELSE 0 END) as recovered,
        SUM(CASE WHEN status = 'eligible' THEN rent_amount ELSE 0 END) as potential
      FROM sponsored_accounts
    `,
      )
      .get() as any;

    return {
      totalAccountsMonitored: stats.total || 0,
      activeAccounts: stats.active || 0,
      eligibleAccounts: stats.eligible || 0,
      reclaimedAccounts: stats.reclaimed || 0,
      totalRentLocked: (stats.locked || 0) / 1e9,
      totalRentReclaimed: (stats.recovered || 0) / 1e9,
      potentialReclaim: (stats.potential || 0) / 1e9,
    };
  }
}

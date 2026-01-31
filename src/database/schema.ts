import Database from "better-sqlite3";
import { logger } from "../utils/logger";

export function initializeDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath);

  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS sponsored_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_address TEXT UNIQUE NOT NULL,
      created_at INTEGER NOT NULL,
      created_by_tx TEXT NOT NULL,
      account_type TEXT NOT NULL,
      rent_amount INTEGER NOT NULL,
      current_balance INTEGER NOT NULL,
      token_mint TEXT,
      last_checked INTEGER NOT NULL,
      status TEXT NOT NULL,
      reclaimed_at INTEGER,
      reclaimed_tx TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_status ON sponsored_accounts(status);
    CREATE INDEX IF NOT EXISTS idx_created_at ON sponsored_accounts(created_at);
    CREATE INDEX IF NOT EXISTS idx_account_address ON sponsored_accounts(account_address);

    CREATE TABLE IF NOT EXISTS reclaim_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_address TEXT NOT NULL,
      reclaimed_at INTEGER NOT NULL,
      reclaimed_tx TEXT NOT NULL,
      rent_amount INTEGER NOT NULL,
      success BOOLEAN NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scan_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scanned_at INTEGER NOT NULL,
      accounts_found INTEGER NOT NULL,
      accounts_eligible INTEGER NOT NULL,
      accounts_reclaimed INTEGER NOT NULL,
      errors INTEGER NOT NULL
    );
  `);

  logger.info("Database initialized successfully");
  return db;
}

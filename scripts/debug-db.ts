import Database from "better-sqlite3";
import path from "path";

const DB_PATH = process.env.DATABASE_PATH || "./data/kora-rent.db";

console.log("🔍 Debugging Kora Database");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
console.log(`Database: ${DB_PATH}\n`);

try {
  const db = new Database(DB_PATH, { readonly: true });

  // Check table structure
  console.log("📋 Table Structure:");
  const columns = db.prepare(`PRAGMA table_info(sponsored_accounts)`).all();
  console.log(columns);
  console.log("");

  // Get all accounts
  console.log("📊 All Accounts:");
  const accounts = db.prepare(`SELECT * FROM sponsored_accounts`).all();
  console.log(`Total: ${accounts.length} accounts\n`);

  accounts.forEach((acc: any, idx: number) => {
    console.log(`Account ${idx + 1}:`);
    console.log(JSON.stringify(acc, null, 2));
    console.log("");
  });

  // Count by status
  console.log("📈 Status Breakdown:");
  const statusCounts = db
    .prepare(
      `
    SELECT status, COUNT(*) as count
    FROM sponsored_accounts
    GROUP BY status
  `,
    )
    .all();
  console.log(statusCounts);
  console.log("");

  db.close();
} catch (err) {
  console.error("❌ Error:", err);
  process.exit(1);
}

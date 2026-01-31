# Kora Rent Reclaim Bot

**Automated rent reclamation system for Kora node operators on Solana**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue)](https://www.typescriptlang.org/)
[![Solana](https://img.shields.io/badge/Solana-Web3.js-purple)](https://solana.com)

---

## 📋 Table of Contents

1. [Understanding Kora & Rent Locking](#understanding-kora--rent-locking)
2. [The Problem](#the-problem)
3. [The Solution](#the-solution)
4. [Features](#features)
5. [Installation](#installation)
6. [Configuration](#configuration)
7. [Usage](#usage)
8. [Architecture](#architecture)
9. [Safety Features](#safety-features)
10. [Commands](#commands)
11. [Development](#development)
12. [Contributing](#contributing)

---

## 🎓 Understanding Kora & Rent Locking

### What is Kora?

Kora is a protocol that enables **gasless transactions** on Solana. Instead of requiring users to hold SOL to pay for transaction fees, Kora node operators sponsor these fees, and users pay the operator in SPL tokens.

### How Kora Works

When a user wants to perform a transaction:

1. **Transaction Creation**: User creates their desired instructions (transfers, swaps, etc.)
2. **Fee Estimation**: Kora calculates the network fee cost
3. **Payment Instruction**: Kora generates a payment instruction (user pays operator in tokens)
4. **Co-signing**: User signs the transaction, then Kora co-signs as the fee payer
5. **Execution**: Transaction executes atomically on Solana

### Where Rent Locking Happens

During this process, new accounts are often created:

- **Associated Token Accounts (ATAs)**: When transferring SPL tokens to a new recipient
- **Program Derived Addresses (PDAs)**: For protocol-specific accounts
- **Temporary Accounts**: For multi-step operations

Each new account requires a **rent-exempt deposit** of approximately:
- **Token Accounts**: ~0.00203928 SOL
- **Empty Accounts**: ~0.00089088 SOL

### The Rent Problem

When Kora sponsors account creation, **the operator's wallet pays this rent**. Over time:

- Hundreds or thousands of accounts get created
- Each locks 0.001-0.002 SOL as rent
- Many accounts become inactive, closed, or abandoned
- **Rent remains locked indefinitely unless actively reclaimed**

#### Example Scenario:

```
Operator sponsors 1,000 token account creations
= 1,000 × 0.00203928 SOL
= 2.03928 SOL locked as rent (~$300+ at typical SOL prices)

After 30 days:
- 400 accounts closed (users moved tokens elsewhere)
- 200 accounts have zero balance (inactive)
- 400 accounts still active

Reclaimable: ~1.22 SOL (~$180+)
```

---

## ❗ The Problem

### Operational Challenges for Kora Operators

1. **Silent Capital Loss**: Rent accumulates invisibly across thousands of accounts
2. **Manual Tracking**: No built-in system to track which accounts are eligible for reclaim
3. **Time-Consuming**: Manually checking account status is impractical at scale
4. **Opportunity Cost**: Locked SOL could be used for more sponsorships or other purposes

### Why This Matters

- **Small operators**: 2-3 SOL locked can significantly impact operations
- **Large operators**: 50-100+ SOL locked represents substantial capital inefficiency
- **ROI impact**: Reduces profitability of running a Kora node
- **Scalability**: Makes it harder to scale operations efficiently

---

## ✅ The Solution

This bot provides **automated rent reclamation** with:

- **Continuous Monitoring**: Tracks all Kora-sponsored accounts automatically
- **Intelligent Detection**: Identifies when accounts are closed or eligible for cleanup
- **Safe Reclamation**: Reclaims rent with comprehensive safety checks
- **Clear Reporting**: Shows exactly where rent went and what was reclaimed
- **Telegram Interface**: Easy-to-use commands for operators

---

## ✨ Features

### Core Functionality

- ✅ **Automatic Account Discovery**: Scans Kora node transactions to find sponsored accounts
- ✅ **Continuous Monitoring**: Tracks account status and detects closures
- ✅ **Smart Eligibility Detection**: Identifies accounts safe to reclaim from
- ✅ **Automated Reclamation**: Recovers rent SOL back to operator treasury
- ✅ **Telegram Bot Interface**: Control everything from your phone
- ✅ **Comprehensive Reporting**: Clear dashboards and statistics

### Safety Features

- 🛡️ **Dry Run Mode**: Test without executing real transactions
- 🛡️ **Whitelist Protection**: Never touch protected accounts
- 🛡️ **Inactivity Checks**: Only reclaim from truly abandoned accounts
- 🛡️ **Minimum Thresholds**: Avoid wasting fees on tiny reclaims
- 🛡️ **Transaction History**: Full audit trail of all operations

### Monitoring & Alerts

- 📊 **Real-time Statistics**: Total locked, reclaimed, and reclaimable rent
- 📊 **Account Breakdown**: By type (token, system, program)
- 📊 **Activity Tracking**: Recent transaction counts and timestamps
- 🔔 **Telegram Notifications**: Alerts when new accounts are eligible

---

## 🚀 Installation

### Prerequisites

- Node.js 18+ or 20+
- Solana CLI tools (optional, for testing)
- A Kora node operator wallet
- A Telegram Bot token

### Step 1: Clone Repository

```bash
git clone https://github.com/sabbCodes/kora-rent-reclaim-bot.git
cd kora-rent-reclaim-bot
```

### Step 2: Install Dependencies

```bash
npm install
```

### Step 3: Setup Telegram Bot

1. Open Telegram and message [@BotFather](https://t.me/BotFather)
2. Send `/newbot` command
3. Follow prompts to create your bot
4. Copy the bot token (looks like: `123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11`)
5. Get your Telegram user ID from [@userinfobot](https://t.me/userinfobot)

### Step 4: Configure Environment

```bash
cp .env.example .env
nano .env  # or use your preferred editor
```

Fill in your configuration:

```env
# Telegram Configuration
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_ADMIN_IDS=your_user_id_here

# Solana Configuration
SOLANA_RPC_URL=https://api.devnet.solana.com
NETWORK=devnet

# Kora Node Configuration
KORA_OPERATOR_PUBKEY=YourKoraOperatorPublicKey
KORA_OPERATOR_PRIVATE_KEY=base64_encoded_private_key  # Optional for auto-reclaim

# Monitoring Configuration
SCAN_INTERVAL_MINUTES=60
ACCOUNT_INACTIVITY_DAYS=30
MIN_RENT_TO_RECLAIM_SOL=0.001

# Safety Configuration
DRY_RUN=true
ENABLE_AUTO_RECLAIM=false
```

### Step 5: Build and Run

```bash
# Development mode (with auto-reload)
npm run dev

# Production build
npm run build
npm start
```

---

## ⚙️ Configuration

### Environment Variables

| Variable | Required | Description | Default |
|----------|----------|-------------|---------|
| `TELEGRAM_BOT_TOKEN` | ✅ | Your Telegram bot token | - |
| `TELEGRAM_ADMIN_IDS` | ✅ | Comma-separated user IDs allowed to use bot | - |
| `SOLANA_RPC_URL` | ✅ | Solana RPC endpoint | - |
| `SOLANA_WS_URL` | ❌ | WebSocket endpoint (auto-derived from RPC) | - |
| `NETWORK` | ❌ | Solana network (`devnet` or `mainnet-beta`) | `devnet` |
| `KORA_OPERATOR_PUBKEY` | ✅ | Your Kora node operator public key | - |
| `KORA_OPERATOR_PRIVATE_KEY` | ❌ | Base64 private key (needed for auto-reclaim) | - |
| `SCAN_INTERVAL_MINUTES` | ❌ | How often to scan for new accounts | `60` |
| `ACCOUNT_INACTIVITY_DAYS` | ❌ | Days before inactive account is eligible | `30` |
| `MIN_RENT_TO_RECLAIM_SOL` | ❌ | Minimum rent amount to bother reclaiming | `0.001` |
| `DRY_RUN` | ❌ | Test mode (no real transactions) | `true` |
| `ENABLE_AUTO_RECLAIM` | ❌ | Allow automatic rent reclamation | `false` |
| `WHITELIST_ACCOUNTS` | ❌ | Comma-separated accounts to never reclaim | - |
| `DATABASE_PATH` | ❌ | SQLite database file location | `./data/kora-rent.db` |

### Safety Recommendations

**For Testing (Devnet):**
```env
DRY_RUN=true
ENABLE_AUTO_RECLAIM=false
NETWORK=devnet
```

**For Production (Mainnet):**
```env
DRY_RUN=false  # Only after thorough testing!
ENABLE_AUTO_RECLAIM=true  # Enable automation
NETWORK=mainnet-beta
MIN_RENT_TO_RECLAIM_SOL=0.005  # Higher threshold for mainnet
ACCOUNT_INACTIVITY_DAYS=60  # More conservative on mainnet
```

---

## 📱 Usage

### Starting the Bot

Once running, open Telegram and search for your bot username. Send `/start` to begin.

### Basic Workflow

1. **Initial Discovery**: `/scan` - Find all existing sponsored accounts
2. **Monitor Status**: `/monitor` - Check which accounts are closed/eligible
3. **Review Eligible**: `/eligible` - See accounts ready for reclaim
4. **Estimate Value**: `/estimate` - Calculate total reclaimable rent
5. **Reclaim Rent**: `/reclaim` - Execute the reclamation (if enabled)
6. **Check Results**: `/status` - View updated statistics

### Example Session

```
You: /start
Bot: 🤖 Welcome! Use /scan to discover sponsored accounts.

You: /scan
Bot: 🔍 Scanning for new sponsored accounts...
     ✅ Scan complete! Found 45 new sponsored accounts

You: /status
Bot: 📊 Kora Rent Reclaim Report
     👁️ Monitored: 45 accounts
     ✅ Active: 45
     ⏳ Eligible: 0
     💰 Total Locked: 0.0917 SOL

[Wait 1 hour for accounts to close]

You: /monitor
Bot: 👁️ Monitoring all active accounts...
     ✅ Monitoring complete!
     ✓ Checked: 45 accounts
     🚫 Closed: 12 accounts
     ⏳ Eligible: 12 accounts

You: /estimate
Bot: 💰 Reclaim Estimate
     📊 Total Eligible: 12 accounts
     💎 Total Value: 0.0245 SOL

You: /reclaim
Bot: ♻️ Starting rent reclaim process...
     ✅ LIVE Reclaim Complete
     ✅ Succeeded: 12
     💰 Reclaimed: 0.0245 SOL
```

---

## 🏗️ Architecture

### System Components

```
┌─────────────────────────────────────────────────────────┐
│                   Telegram Bot Interface                │
│              (User Commands & Notifications)            │
└────────────────────────┬────────────────────────────────┘
                         │
         ┌───────────────┼───────────────┐
         │               │               │
         ▼               ▼               ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│  Account    │  │  Account    │  │    Rent     │
│  Discovery  │  │  Monitor    │  │  Reclaimer  │
│   Service   │  │   Service   │  │   Service   │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       └────────────────┼────────────────┘
                        │
                        ▼
              ┌──────────────────┐
              │  Database Layer  │
              │    (SQLite)      │
              └─────────┬────────┘
                        │
                        ▼
              ┌──────────────────┐
              │  Solana Network  │
              │  (via RPC/WS)    │
              └──────────────────┘
```

### Data Flow

1. **Discovery Phase**
   - Scans recent transactions from Kora operator
   - Identifies new account creations
   - Extracts account metadata (type, rent, mint)
   - Stores in database

2. **Monitoring Phase**
   - Periodically checks all active accounts
   - Queries Solana RPC for current status
   - Detects closures and inactivity
   - Updates database with new statuses

3. **Reclamation Phase**
   - Retrieves eligible accounts from database
   - Validates safety conditions
   - Constructs reclaim transactions
   - Submits to Solana network
   - Records results in database

### Database Schema

```sql
-- Tracks all discovered sponsored accounts
CREATE TABLE sponsored_accounts (
  id INTEGER PRIMARY KEY,
  account_address TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  created_by_tx TEXT NOT NULL,
  account_type TEXT NOT NULL,  -- 'token', 'system', 'program'
  rent_amount INTEGER NOT NULL,
  current_balance INTEGER NOT NULL,
  token_mint TEXT,
  last_checked INTEGER NOT NULL,
  status TEXT NOT NULL,  -- 'active', 'closed', 'eligible', 'reclaimed'
  reclaimed_at INTEGER,
  reclaimed_tx TEXT
);

-- Historical log of reclaim operations
CREATE TABLE reclaim_history (
  id INTEGER PRIMARY KEY,
  account_address TEXT NOT NULL,
  reclaimed_at INTEGER NOT NULL,
  reclaimed_tx TEXT NOT NULL,
  rent_amount INTEGER NOT NULL,
  success BOOLEAN NOT NULL
);

-- Monitoring cycle logs
CREATE TABLE scan_logs (
  id INTEGER PRIMARY KEY,
  scanned_at INTEGER NOT NULL,
  accounts_found INTEGER NOT NULL,
  accounts_eligible INTEGER NOT NULL,
  accounts_reclaimed INTEGER NOT NULL,
  errors INTEGER NOT NULL
);
```

---

## 🛡️ Safety Features

### 1. Dry Run Mode

**Purpose**: Test all logic without executing real transactions

**How it works**:
- All detection and monitoring runs normally
- Transaction construction happens as usual
- Signing and submission are skipped
- Results are logged as if executed

**Enable**: `DRY_RUN=true`

### 2. Whitelist Protection

**Purpose**: Protect critical accounts from accidental reclamation

**How it works**:
- Maintains list of accounts that should never be touched
- Checked before any reclaim operation
- Useful for treasury accounts, active ATAs, etc.

**Configure**: `WHITELIST_ACCOUNTS=addr1,addr2,addr3`

### 3. Inactivity Threshold

**Purpose**: Only reclaim from truly abandoned accounts

**How it works**:
- Checks account age since creation
- Verifies no recent transaction activity
- Only marks as eligible after threshold days

**Configure**: `ACCOUNT_INACTIVITY_DAYS=30`

### 4. Minimum Rent Threshold

**Purpose**: Avoid spending more on fees than recovered

**How it works**:
- Skips accounts with rent below threshold
- Prevents wasteful micro-reclaims
- Focuses on meaningful amounts

**Configure**: `MIN_RENT_TO_RECLAIM_SOL=0.001`

### 5. Multi-Check Validation

Before reclaiming, the bot verifies:
- ✅ Account is actually closed (zero balance)
- ✅ Account not on whitelist
- ✅ Sufficient inactivity period passed
- ✅ Rent amount exceeds minimum threshold
- ✅ No recent transaction activity

---

## 📟 Commands

### Information Commands

| Command | Description | Example |
|---------|-------------|---------|
| `/start` | Show welcome message and available commands | `/start` |
| `/help` | Display detailed command guide | `/help` |
| `/status` | View current statistics and report | `/status` |
| `/config` | Show current bot configuration | `/config` |

### Discovery & Monitoring

| Command | Description | Example |
|---------|-------------|---------|
| `/scan` | Discover new sponsored accounts (last 100 tx) | `/scan` |
| `/monitor` | Check status of all active accounts | `/monitor` |
| `/account <address>` | Get detailed info on specific account | `/account abc...xyz` |

### Reclamation

| Command | Description | Example |
|---------|-------------|---------|
| `/eligible` | List accounts eligible for reclaim | `/eligible` |
| `/estimate` | Calculate total reclaimable rent | `/estimate` |
| `/reclaim` | Execute rent reclamation | `/reclaim` |

### Command Output Examples

**`/status` output:**
```
📊 Kora Rent Reclaim Report

👁️ Monitored Accounts: 237
✅ Active: 189
⏳ Eligible: 34
♻️ Reclaimed: 14

💰 Rent Status:
🔒 Total Locked: 0.4523 SOL
✨ Total Reclaimed: 0.0286 SOL
🎯 Potential Reclaim: 0.0691 SOL

📅 Generated: 2025-01-22 14:30:00
```

**`/eligible` output:**
```
⏳ 34 Eligible Accounts

• CpTWo4u... | 0.002039 SOL | token
• 8xKFnR7... | 0.002039 SOL | token
• DkM9Vbx... | 0.000891 SOL | system
...and 31 more

Use /estimate to see total reclaimable amount.
```

---

## 🔧 Development

### Project Structure

```
kora-rent-reclaim-bot/
├── src/
│   ├── index.ts                  # Main entry point
│   ├── bot/
│   │   └── telegram.ts           # Telegram interface
│   ├── services/
│   │   ├── accountDiscovery.ts   # Account discovery
│   │   ├── accountMonitor.ts     # Status monitoring
│   │   └── rentReclaimer.ts      # Reclaim logic
│   ├── database/
│   │   ├── db.ts                 # Database operations
│   │   └── schema.ts             # Schema initialization
│   ├── utils/
│   │   ├── solana.ts             # Solana helpers
│   │   └── logger.ts             # Logging
│   └── types/
│       └── index.ts              # TypeScript types
├── logs/                         # Log files
├── data/                         # SQLite database
├── .env                          # Configuration
├── tsconfig.json                 # TypeScript config
└── package.json                  # Dependencies

### Running Tests

```bash
# Run in dry-run mode on devnet
DRY_RUN=true NETWORK=devnet npm run dev

# Test specific account
npm run dev
# Then in Telegram: /account <address>
```

### Adding New Features

1. **New Command**: Add to `src/bot/telegram.ts` in `setupCommands()`
2. **New Service**: Create in `src/services/` and inject in `src/index.ts`
3. **New DB Table**: Add to `src/database/schema.ts` and create migration
4. **New Config**: Add to `Config` type in `src/types/index.ts`

### Logging

Logs are written to:
- `logs/combined.log` - All logs
- `logs/error.log` - Errors only
- Console output - Real-time monitoring

---

## 🤝 Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Update documentation
6. Submit a pull request

---

## 📝 License

MIT License - see LICENSE file for details

---

## 🙏 Acknowledgments

- Solana Foundation for Kora protocol
- SuperteamNG for the bounty opportunity
- Telegram Bot API for easy bot creation

---

## 📞 Support

- Issues: [GitHub Issues](https://github.com/sabbCodes/kora-rent-reclaim-bot/issues)
- Telegram: @CyberS0rcerer
- Email: sabbng01@gmail.com

---

**Built with ❤️ for the Solana ecosystem**
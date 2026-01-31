export interface SponsoredAccount {
  id?: number;
  accountAddress: string;
  createdAt: number; // Unix timestamp
  createdByTx: string;
  accountType: "token" | "program" | "system";
  rentAmount: number; // Lamports
  currentBalance: number; // Lamports
  tokenMint?: string;
  lastChecked: number;
  status: "active" | "closed" | "eligible" | "reclaimed";
  reclaimedAt?: number;
  reclaimedTx?: string;
}

export interface ReclaimReport {
  totalAccountsMonitored: number;
  activeAccounts: number;
  eligibleAccounts: number;
  reclaimedAccounts: number;
  totalRentLocked: number; // SOL
  totalRentReclaimed: number; // SOL
  potentialReclaim: number; // SOL
}

export interface Config {
  telegram: {
    token: string;
    adminIds: number[];
  };
  solana: {
    rpcUrl: string;
    wsUrl: string;
    network: "devnet" | "mainnet-beta";
  };
  kora: {
    operatorPubkey: string;
    operatorKeypair?: any;
  };
  monitoring: {
    scanIntervalMinutes: number;
    inactivityDays: number;
    minRentToReclaim: number;
  };
  safety: {
    dryRun: boolean;
    enableAutoReclaim: boolean;
    whitelistAccounts: string[];
  };
  database: {
    path: string;
  };
}

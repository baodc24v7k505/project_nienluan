import { apiClient } from "./client";

export interface WalletTransaction {
  id: string;
  type: "PAYMENT" | "REFUND";
  amount: string;
  balanceAfter: string;
  orderId: string | null;
  description: string;
  createdAt: string;
}

export interface WalletAccount {
  balance: string;
  transactions: WalletTransaction[];
}

export async function getMyWallet() {
  return (await apiClient.get<WalletAccount>("/wallet/me")).data;
}

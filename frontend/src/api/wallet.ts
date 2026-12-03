import { apiClient } from "./client";

export interface WalletTransaction {
  id: string;
  type: "PAYMENT" | "REFUND" | "TOP_UP";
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

export async function createWalletTopUp(amount: number) {
  return (
    await apiClient.post<{ payUrl: string }>("/payments/zalopay/wallet-topup", {
      amount,
    })
  ).data;
}

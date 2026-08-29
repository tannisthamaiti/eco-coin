import { apiClient } from "./client";
import { LinkWalletDto, WalletDetails } from "@repo/shared";
import { ApiResponse } from "@repo/shared";

export const getMyWallet = async (): Promise<WalletDetails> => {
  const response = await apiClient.get<ApiResponse<WalletDetails>>('/wallets/me');
  return response.data.data;
};

export const linkWallet = async (data: LinkWalletDto): Promise<WalletDetails> => {
  const response = await apiClient.post<ApiResponse<WalletDetails>>('/wallets/link', data);
  return response.data.data;
};

/**
 * The balance as the ledger records it: approved credits less debits.
 *
 * `pendingOnChain` is the part not yet minted. Kept separate rather than
 * subtracted, because an officer's approval is what earns a coin -- the mint is
 * a later step, and netting it out is what previously showed households zero.
 */
export type BalanceSummary = {
  balance: string;
  pendingOnChain?: number;
  source?: 'ledger';
};

export const getMyBalance = async (): Promise<BalanceSummary> => {
  const response = await apiClient.get<ApiResponse<BalanceSummary>>('/wallets/me/balance');
  return response.data.data;
};

export const getMyTransactions = async (query?: { page?: number; limit?: number; startDate?: string; endDate?: string }) => {
  const params = new URLSearchParams();
  if (query?.page) params.append('page', query.page.toString());
  if (query?.limit) params.append('limit', query.limit.toString());
  if (query?.startDate) params.append('startDate', query.startDate);
  if (query?.endDate) params.append('endDate', query.endDate);
  
  const queryString = params.toString();
  const url = queryString ? `/wallets/me/transactions?${queryString}` : '/wallets/me/transactions';
  
  const response = await apiClient.get<ApiResponse<any>>(url);
  return response.data.data;
};

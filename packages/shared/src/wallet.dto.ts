import { z } from 'zod';

export const LinkWalletSchema = z.object({
  walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum address"),
  privyUserId: z.string().min(1, "Privy User ID is required"),
  email: z.string().email("Invalid email format").optional(),
});

export type LinkWalletDto = z.infer<typeof LinkWalletSchema>;

export interface WalletDetails {
  id: string;
  userId: string;
  address: string;
  privyUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export const CreateTransactionSchema = z.object({
  amount: z.number().int().positive(),
  referenceId: z.string().uuid(),
  referenceType: z.string(),
  metadata: z.record(z.any()).optional(),
  accountId: z.string(),
});

export type CreateTransactionDto = z.infer<typeof CreateTransactionSchema>;

export interface TransactionDto {
  id: string;
  accountId: string;
  userId: string;
  createdByAdminId: string | null;
  amount: number;
  type: 'CREDIT' | 'DEBIT';
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  referenceId: string;
  referenceType: string;
  privyTxHash: string | null;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export const TransactionQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type TransactionQueryDto = z.infer<typeof TransactionQuerySchema>;

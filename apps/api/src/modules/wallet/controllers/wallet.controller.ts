import { Response, NextFunction } from "express";
import { walletService } from "../services/wallet.service.js";
import { AuthenticatedRequest } from "../../auth/auth.middleware.js";
import { ApiResponse, ApiError } from "../../../utils/api-response.js";
import { LinkWalletSchema } from "@repo/shared";

export class WalletController {
  async linkWallet(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const parseResult = LinkWalletSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw new ApiError(400, "Invalid payload: " + parseResult.error.errors.map(e => e.message).join(", "));
      }
      
      const userId = req.user!.userId;
      const result = await walletService.linkWallet(userId, parseResult.data);
      return res.status(200).json(new ApiResponse(200, result, "Wallet linked successfully"));
    } catch (err) { next(err); }
  }

  async getMyWallet(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const userId = req.user!.userId;
      const wallet = await walletService.getWalletByUserId(userId);
      return res.status(200).json(new ApiResponse(200, wallet, "Wallet retrieved successfully"));
    } catch (err) { next(err); }
  }

  async getMyBalance(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const userId = req.user!.userId;
      const balance = await walletService.getWalletBalance(userId);
      return res.status(200).json(new ApiResponse(200, balance, "Wallet balance retrieved successfully"));
    } catch (err) { next(err); }
  }

  async getMyTransactions(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const userId = req.user!.userId;
      const transactions = await walletService.getMyTransactions(userId, req.query);
      return res.status(200).json(new ApiResponse(200, transactions, "Transactions retrieved successfully"));
    } catch (err) { next(err); }
  }
}

export const walletController = new WalletController();

import { Router } from "express";
import { walletController } from "./controllers/wallet.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

const router: Router = Router();

router.post("/link", requireAuth, walletController.linkWallet.bind(walletController));
router.get("/me", requireAuth, walletController.getMyWallet.bind(walletController));
router.get("/me/balance", requireAuth, walletController.getMyBalance.bind(walletController));
router.get("/me/transactions", requireAuth, walletController.getMyTransactions.bind(walletController));

export default router;

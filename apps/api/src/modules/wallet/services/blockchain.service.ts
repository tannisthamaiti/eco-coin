import { ethers } from "ethers";
import { ApiError } from "../../../utils/api-response.js";

export class BlockchainService {
  private provider: ethers.JsonRpcProvider;
  private adminWallet: ethers.Wallet;
  private tokenContract: ethers.Contract;

  constructor() {
    const rpcUrl = process.env.RPC_URL || "https://rpc.sepolia.org";
    const privateKey = process.env.ADMIN_PRIVATE_KEY;
    const contractAddress = process.env.CONTRACT_ADDRESS;

    if (!privateKey) {
      console.warn("ADMIN_PRIVATE_KEY is not set. Minting will fail.");
    }
    
    if (!contractAddress) {
      console.warn("CONTRACT_ADDRESS is not set. Minting will fail.");
    }

    // Initialize provider and signer
    this.provider = new ethers.JsonRpcProvider(rpcUrl);
    this.adminWallet = new ethers.Wallet(privateKey || "0x0123456789012345678901234567890123456789012345678901234567890123", this.provider);

    // Minimal ABI required for minting and checking balance
    const contractABI = [
      "function mint(address to, uint256 amount) public",
      "function balanceOf(address owner) view returns (uint256)"
    ];

    this.tokenContract = new ethers.Contract(contractAddress || ethers.ZeroAddress, contractABI, this.adminWallet);
  }

  /**
   * Gets the BWFT balance of a target address
   * @param targetAddress The user's public wallet address
   */
  async getBalance(targetAddress: string): Promise<string> {
    if (!process.env.CONTRACT_ADDRESS) {
      throw new ApiError(500, "Blockchain configuration is missing on the server");
    }

    try {
      // Ethers v6 throws if address has mixed-case but bad checksum. Lowercase is always valid.
      const safeAddress = targetAddress.toLowerCase();
      const balance = await (this.tokenContract as any).balanceOf(safeAddress);
      // Format from 18 decimals to human readable string (e.g. "1.0")
      return ethers.formatUnits(balance, 18);
    } catch (error) {
      console.error("[BlockchainService] getBalance failed:", error);
      throw new ApiError(500, "Failed to read balance from the blockchain");
    }
  }

  /**
   * Mints BWFT (with 18 decimals) to the target address
   * @param targetAddress The user's public wallet address
   * @param amount The amount of Eco-Coins to mint
   */
  async mintEcoCoin(targetAddress: string, amount: number | string): Promise<string> {
    if (!process.env.ADMIN_PRIVATE_KEY || !process.env.CONTRACT_ADDRESS) {
      throw new ApiError(500, "Blockchain configuration is missing on the server");
    }

    try {
      // 1 Token with 18 decimal places
      const parsedAmount = ethers.parseUnits(amount.toString(), 18);
      const safeAddress = targetAddress.toLowerCase();
      
      console.log(`[BlockchainService] Minting ${amount} BWFT to: ${safeAddress}`);
      const tx = await (this.tokenContract as any).mint(safeAddress, parsedAmount);
      
      console.log(`[BlockchainService] Tx Sent. Hash: ${tx.hash}. Waiting for confirmation...`);
      // Wait for the block to be mined
      const receipt = await tx.wait();
      
      console.log(`[BlockchainService] Minting successful in block ${receipt.blockNumber}`);
      return receipt.hash;
    } catch (error) {
      console.error("[BlockchainService] Minting failed:", error);
      throw new ApiError(500, "Failed to mint Eco-Coin on the blockchain");
    }
  }
}

export const blockchainService = new BlockchainService();

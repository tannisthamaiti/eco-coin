import 'dotenv/config';
import { ethers } from 'ethers';

const rpcUrl = process.env.RPC_URL || "https://rpc.sepolia.org";
const provider = new ethers.JsonRpcProvider(rpcUrl);

const contractABI = ["function balanceOf(address owner) view returns (uint256)"];
const contractAddress = process.env.CONTRACT_ADDRESS;

async function run() {
  const contract = new ethers.Contract(contractAddress, contractABI, provider);
  const address = "0x19df4ceB32fde7b45121b8fB43112E78Cf9Aab08";
  
  // Safe way to pass address to ethers v6 if checksum might be bad
  const safeAddress = address.toLowerCase(); 
  
  const balance = await contract.balanceOf(safeAddress);
  console.log("Balance:", ethers.formatUnits(balance, 18));
}
run().catch(console.error);

import { IActivityVerifier } from "./activity-verifier.interface.js";
import { TreePlantationVerifierV0_1 } from "./tree-plantation.strategy.js";

export class ActivityFactory {
  private verifiers: Map<string, IActivityVerifier> = new Map();

  constructor() {
    // We register our specific strategy classes here as we build them.
    this.register(new TreePlantationVerifierV0_1());
  }

  /**
   * Registers a verifier into the factory. 
   * The key is a combination of typeIdentifier and version (e.g. TREE_PLANTATION_v1)
   */
  private register(verifier: IActivityVerifier) {
    const key = `${verifier.typeIdentifier}_v${verifier.version}`;
    this.verifiers.set(key, verifier);
  }

  /**
   * Fetches the correct algorithmic verifier based on type and version
   */
  public getVerifier(typeIdentifier: string, version: string): IActivityVerifier {
    const key = `${typeIdentifier}_v${version}`;
    const verifier = this.verifiers.get(key);
    
    if (!verifier) {
      throw new Error(`No verifier found for strategy: ${key}`);
    }
    
    return verifier;
  }
}

// Export a singleton instance of the factory
export const activityFactory = new ActivityFactory();

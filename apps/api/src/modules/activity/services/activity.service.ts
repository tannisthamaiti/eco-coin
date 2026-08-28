import { db } from "../../../db/index.js";
import { activityTypes, activityVersions } from "../schema/activity.schema.js";
import { eq, and, or, ilike } from "drizzle-orm";

export class ActivityService {
  /**
   * Fetches all active activity types and their active versions.
   */
  async getActiveActivitiesWithVersions(search?: string) {
    // 1. Fetch all active activity types
    const conditions = [eq(activityTypes.isActive, true)];
    
    if (search) {
      conditions.push(
        or(
          ilike(activityTypes.name, `%${search}%`),
          ilike(activityTypes.description, `%${search}%`)
        )!
      );
    }

    const types = await db.select().from(activityTypes).where(and(...conditions));

    if (!types.length) return [];

    // 2. Fetch all versions for those types (Assuming we had an isActive flag on versions, 
    //    but we didn't add one in the schema. For now we just fetch all versions for the active types).
    const versions = await db.select()
      .from(activityVersions);

    // 3. Map versions into their parent types
    return types.map(type => {
      const typeVersions = versions.filter(v => v.activityTypeId === type.id);
      return {
        ...type,
        versions: typeVersions.map(v => ({
          id: v.id,
          version: v.version,
          creationSchema: v.creationSchema as Record<string, any>,
          participationSchema: v.participationSchema as Record<string, any>
        }))
      };
    });
  }
}

export const activityService = new ActivityService();

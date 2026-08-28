import 'dotenv/config';
import { db } from '../src/db/index.js';
import { activityTypes, activityVersions } from '../src/modules/activity/schema/activity.schema.js';
import { TreePlantationActivityType, TreePlantationVersion0_1 } from '@repo/shared';

async function seedActivities() {
  console.log('🌱 Seeding activities into the database...');

  try {
    // 1. Insert or ignore the base Activity Type
    const [insertedType] = await db.insert(activityTypes)
      .values({
        typeIdentifier: TreePlantationActivityType.typeIdentifier,
        name: TreePlantationActivityType.name,
        description: TreePlantationActivityType.description,
      })
      .onConflictDoNothing({ target: activityTypes.typeIdentifier })
      .returning();
      
    // If it was already inserted, we need to fetch it to get the UUID
    let activityTypeId = insertedType?.id;
    if (!activityTypeId) {
      const { eq } = await import('drizzle-orm');
      const existing = await db.select()
        .from(activityTypes)
        .where(eq(activityTypes.typeIdentifier, TreePlantationActivityType.typeIdentifier))
        .limit(1);
      activityTypeId = existing[0]?.id;
    }

    if (!activityTypeId) {
      throw new Error('Failed to find or create the Activity Type.');
    }
    console.log(`✅ Base ActivityType synced: ${TreePlantationActivityType.typeIdentifier}`);

    // 2. Insert or ignore the Activity Version schemas
    await db.insert(activityVersions)
      .values({
        activityTypeId,
        version: TreePlantationVersion0_1.version,
        creationSchema: TreePlantationVersion0_1.creationSchema,
        participationSchema: TreePlantationVersion0_1.participationSchema,
      })
      .onConflictDoUpdate({
        target: [activityVersions.activityTypeId, activityVersions.version],
        set: {
          creationSchema: TreePlantationVersion0_1.creationSchema,
          participationSchema: TreePlantationVersion0_1.participationSchema
        }
      });
      
    console.log(`✅ ActivityVersion synced: v${TreePlantationVersion0_1.version}`);
    console.log('🎉 Seeding complete!');

  } catch (err) {
    console.error('❌ Failed to seed activities:', err);
  } finally {
    process.exit(0);
  }
}

seedActivities();

import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { activityTypes, activityVersions } from '../src/modules/activity/schema/activity.schema.js';
import {
  TreePlantationActivityType,
  TreePlantationVersion0_1,
  GreenOlympiadActivityType,
  GreenOlympiadVersion0_1,
  WasteDisposalActivityType,
  WasteDisposalVersion0_1,
} from '@repo/shared';

/**
 * Every activity the scheme offers, seeded from one list.
 *
 * This was written out longhand for the single tree activity, so adding a
 * second meant copying twenty lines and hoping both stayed in step. A list
 * makes "add an activity" a two-line change and guarantees the second one
 * cannot be seeded differently from the first.
 *
 * Idempotent: types are insert-or-ignore, versions are insert-or-UPDATE, so
 * re-running pushes edited schemas (labels, defaults) into the database. That
 * matters because the app renders the creation form from the stored schema, not
 * from the source file -- editing the source alone changes nothing anyone sees.
 */
const ACTIVITIES = [
  { type: TreePlantationActivityType, version: TreePlantationVersion0_1 },
  { type: GreenOlympiadActivityType, version: GreenOlympiadVersion0_1 },
  { type: WasteDisposalActivityType, version: WasteDisposalVersion0_1 },
];

async function seedActivities() {
  console.log('🌱 Seeding activities into the database...');

  try {
    for (const { type, version } of ACTIVITIES) {
      const [inserted] = await db
        .insert(activityTypes)
        .values({
          typeIdentifier: type.typeIdentifier,
          name: type.name,
          description: type.description,
        })
        .onConflictDoNothing({ target: activityTypes.typeIdentifier })
        .returning();

      // Already present: fetch it for the UUID the version rows reference.
      let activityTypeId = inserted?.id;
      if (!activityTypeId) {
        const existing = await db
          .select()
          .from(activityTypes)
          .where(eq(activityTypes.typeIdentifier, type.typeIdentifier))
          .limit(1);
        activityTypeId = existing[0]?.id;
      }

      if (!activityTypeId) {
        throw new Error(`Failed to find or create the Activity Type: ${type.typeIdentifier}`);
      }
      console.log(`✅ ActivityType synced: ${type.typeIdentifier}`);

      await db
        .insert(activityVersions)
        .values({
          activityTypeId,
          version: version.version,
          creationSchema: version.creationSchema,
          participationSchema: version.participationSchema,
        })
        .onConflictDoUpdate({
          target: [activityVersions.activityTypeId, activityVersions.version],
          set: {
            creationSchema: version.creationSchema,
            participationSchema: version.participationSchema,
          },
        });

      console.log(`✅ ActivityVersion synced: ${type.typeIdentifier} v${version.version}`);
    }

    console.log('🎉 Seeding complete!');
  } catch (err) {
    console.error('❌ Failed to seed activities:', err);
  } finally {
    process.exit(0);
  }
}

seedActivities();

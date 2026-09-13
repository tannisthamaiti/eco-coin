import { db } from "../../../db/index.js";
import { events, activityVersions, activityTypes, eventParticipations, eventSubmissions } from "../schema/activity.schema.js";
import { users } from "../../user/schema/user.schema.js";
import { userProfiles } from "../../user/schema/profile.schema.js";
import { eq, and, gt, or, isNull, ilike, desc, count, gte, lte, sql } from "drizzle-orm";
import { ApiError } from "../../../utils/api-response.js";
import { CreateEventDto, UpdateEventDto, EventSearchQueryDto, CreateEventParticipationDto, verifyParticipation, verifySubmission, CreateSubmissionThreadDto, CreateSubmissionRoundDto, UpdateSubmissionRoundDto, ReviewSubmissionDto } from "@repo/shared";
import crypto from "crypto";
import { getRewardModel, entitlementsFor, assessmentDate, getCheckPolicy, getApprovalRule, type ApprovalRule, type RoundCheckReport } from "@repo/shared";
import { recordSubmissionPhoto } from "./photo-hash.service.js";
import { checkRound, checkRoundInBackground, findingsForApproval } from "../../verification/verification.service.js";

/**
 * What a household is told when an activity is approved by its published rule
 * rather than by an officer.
 *
 *   approved  every check passed, the round is approved and paid
 *   pending   something did not pass, or the daily limit was reached: an officer decides
 *   checking  the checks took longer than the request waits; the answer follows
 */
type AutoDecision = {
  decision: 'approved' | 'pending' | 'checking';
  credited: number;
  message: string;
  thread?: unknown;
};

/**
 * How long a submission request waits for its checks before answering
 * "still checking". Under the app's 45-second request timeout, with room for
 * the upload round trip.
 */
const AUTOMATIC_WAIT_MS = 25_000;
const OFFICER_WILL_CHECK = 'An officer will check this one. You will see the result here.';
const STILL_CHECKING = 'Still checking your photo. The result will appear here in a moment.';

/**
 * How long an approved photo keeps a tree's token ACTIVE.
 *
 * 90 days is the scheme's rule. It is an env var because at 90 days the LAPSED
 * branch cannot be observed in a test -- you would wait a quarter to find out
 * whether lapsing works at all. Set TOKEN_WINDOW_MINUTES=120 to watch a token
 * lapse in two hours, and remove it to go back to the real rule; either way it
 * is a restart, not a migration.
 *
 * REMEMBER TO UNSET THIS BEFORE ANY REAL DRIVE. A short window in production
 * would lapse every household's tokens within hours, and while lapsing is
 * reversible by a new photo, the wallet would be wrong for everyone until then.
 */
const NINETY_DAYS_IN_MINUTES = 129600;
export const TOKEN_WINDOW_MINUTES = (() => {
  const raw = Number(process.env.TOKEN_WINDOW_MINUTES);
  // A non-numeric or nonsensical value falls back to the real rule rather than
  // silently expiring everything: NaN would make every comparison false.
  if (!Number.isFinite(raw) || raw <= 0) return NINETY_DAYS_IN_MINUTES;
  if (raw !== NINETY_DAYS_IN_MINUTES) {
    console.warn(
      `[EventService] TOKEN_WINDOW_MINUTES=${raw} -- tokens lapse after ` +
        `${(raw / 60).toFixed(1)}h, NOT the scheme's 90 days. Test setting.`,
    );
  }
  return Math.floor(raw);
})();

export class EventService {
  async createEvent(data: CreateEventDto) {
    const [newEvent] = await db.insert(events).values({
      activityVersionId: data.activityVersionId,
      title: data.title,
      description: data.description,
      creationData: data.creationData,
      eligibilityRules: data.eligibilityRules,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
      endDate: data.endDate ? new Date(data.endDate) : undefined,
    }).returning();
    return newEvent;
  }

  private buildEventConditions(query: EventSearchQueryDto) {
    const now = new Date();
    const conditions = [
      eq(events.isActive, true),
      or(isNull(events.endDate), gt(events.endDate, now))!
    ];

    if (query.search) {
      conditions.push(
        or(
          ilike(events.title, `%${query.search}%`),
          ilike(events.description, `%${query.search}%`)
        )!
      );
    }
    
    if (query.startDate) {
      conditions.push(gte(events.startDate, new Date(query.startDate)));
    }
    
    if (query.endDate) {
      conditions.push(lte(events.endDate, new Date(query.endDate)));
    }
    
    return conditions;
  }

  async getActiveEvents(query: EventSearchQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);
    const offset = (page - 1) * limit;
    
    const conditions = this.buildEventConditions(query);

    const [totalRes] = await db.select({ count: count() }).from(events).where(and(...conditions));
    const total = totalRes?.count ?? 0;

    const data = await db.select().from(events)
      .where(and(...conditions))
      .orderBy(desc(events.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }

  async getPublicActiveEvents(query: EventSearchQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);
    const offset = (page - 1) * limit;
    
    const conditions = this.buildEventConditions(query);

    const [totalRes] = await db.select({ count: count() }).from(events).where(and(...conditions));
    const total = totalRes?.count ?? 0;

    const dataRows = await db.select({
      id: events.id,
      title: events.title,
      description: events.description,
      startDate: events.startDate,
      endDate: events.endDate,
      createdAt: events.createdAt,
      participationSchema: activityVersions.participationSchema,
      activityTypeIdentifier: activityTypes.typeIdentifier
    })
      .from(events)
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(and(...conditions))
      .orderBy(desc(events.createdAt))
      .limit(limit)
      .offset(offset);

    const data = dataRows.map(row => ({
      ...row,
      startDate: row.startDate.toISOString(),
      endDate: row.endDate ? row.endDate.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }

  async getEventById(eventId: string) {
    const [event] = await db.select().from(events).where(eq(events.id, eventId));
    if (!event) throw new ApiError(404, "Event not found");
    return event;
  }

  async getPublicEventById(eventId: string) {
    const [eventRow] = await db.select({
      id: events.id,
      title: events.title,
      description: events.description,
      startDate: events.startDate,
      endDate: events.endDate,
      createdAt: events.createdAt,
      participationSchema: activityVersions.participationSchema,
      activityTypeIdentifier: activityTypes.typeIdentifier
    })
      .from(events)
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(and(eq(events.id, eventId), eq(events.isActive, true)));

    if (!eventRow) throw new ApiError(404, "Event not found");
    
    return {
      ...eventRow,
      startDate: eventRow.startDate.toISOString(),
      endDate: eventRow.endDate ? eventRow.endDate.toISOString() : null,
      createdAt: eventRow.createdAt.toISOString(),
    };
  }

  async updateEvent(eventId: string, data: UpdateEventDto) {
    const event = await this.getEventById(eventId);
    
    // Can only PATCH before startDate
    if (new Date() >= event.startDate) {
      throw new ApiError(400, "Cannot update event after it has started");
    }

    const [updatedEvent] = await db.update(events).set({
      ...data,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
      endDate: data.endDate ? new Date(data.endDate) : undefined,
    }).where(eq(events.id, eventId)).returning();
    return updatedEvent;
  }

  async deleteEvent(eventId: string) {
    const [deletedEvent] = await db.update(events).set({ isActive: false }).where(eq(events.id, eventId)).returning();
    if (!deletedEvent) throw new ApiError(404, "Event not found");
    return deletedEvent;
  }

  /**
   * The signed-in user's own profile.
   *
   * Every caller that needs an accountId must go through this. Reading it from
   * the request instead -- body or query -- is what let one account act as, and
   * read the data of, another.
   */
  async resolveOwnProfile(userId: string) {
    const [profile] = await db
      .select({ accountId: userProfiles.accountId, status: userProfiles.status })
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId));

    if (!profile) {
      throw new ApiError(400, "Create a profile first");
    }
    return profile;
  }

  async participateInEvent(eventId: string, userId: string, data: CreateEventParticipationDto) {
    // 1. Ensure event exists and is active
    const [event] = await db
      .select({
        id: events.id,
        isActive: events.isActive,
        eligibilityRules: events.eligibilityRules,
        typeIdentifier: activityTypes.typeIdentifier,
        version: activityVersions.version
      })
      .from(events)
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(eq(events.id, eventId));

    if (!event) {
      throw new ApiError(404, "Event not found");
    }

    if (!event.isActive) {
      throw new ApiError(400, "Cannot participate in an inactive event");
    }
    
    // 2. Validate eligibility using shared verifiers
    const verification = verifyParticipation(
      event.typeIdentifier,
      event.version,
      event.eligibilityRules as Record<string, any>,
      data.participationData
    );

    if (!verification.isValid) {
      throw new ApiError(400, verification.message || "You do not meet the eligibility criteria for this event.");
    }
    
    // The account id is resolved from the authenticated user, NOT taken from
    // the request body.
    //
    // It used to be `data.accountId`, trusted as sent. That let any signed-in
    // user participate as somebody else's profile simply by naming it -- and
    // because the duplicate check below keys on accountId, it also let them
    // block that person from ever participating. It misfired in ordinary use
    // too: a client holding a stale accountId after switching accounts wrote
    // one user's participation against another's profile.
    const ownProfile = await this.resolveOwnProfile(userId);

    if (ownProfile.status !== 'APPROVED') {
      throw new ApiError(403, "Your profile is still being verified");
    }

    const accountId = ownProfile.accountId;

    // 3. Ensure profile hasn't already participated
    const [existing] = await db.select().from(eventParticipations)
      .where(and(eq(eventParticipations.eventId, eventId), eq(eventParticipations.accountId, accountId)));
    
    if (existing) {
      throw new ApiError(400, "This profile has already participated in this event");
    }

    // 3. Insert participation
    const [participation] = await db.insert(eventParticipations).values({
      eventId,
      userId,
      accountId,
      participationData: data.participationData
    }).returning();

    return {
      ...participation,
      joinedAt: participation!.joinedAt.toISOString(),
    };
  }

  async getMyParticipations(accountId: string, query: EventSearchQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);
    const offset = (page - 1) * limit;

    const conditions = [eq(eventParticipations.accountId, accountId)];
    
    if (query.search) {
      conditions.push(ilike(events.title, `%${query.search}%`));
    }

    const [totalRes] = await db
      .select({ count: count() })
      .from(eventParticipations)
      .innerJoin(events, eq(eventParticipations.eventId, events.id))
      .where(and(...conditions));
    
    const total = totalRes?.count ?? 0;

    const dataRows = await db
      .select({
        participationId: eventParticipations.id,
        eventId: events.id,
        eventTitle: events.title,
        activityTypeIdentifier: activityTypes.typeIdentifier,
        joinedAt: eventParticipations.joinedAt,
      })
      .from(eventParticipations)
      .innerJoin(events, eq(eventParticipations.eventId, events.id))
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(and(...conditions))
      .orderBy(desc(eventParticipations.joinedAt))
      .limit(limit)
      .offset(offset);

    return {
      data: dataRows.map(row => ({
        ...row,
        joinedAt: row.joinedAt.toISOString(),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }

  async getEventParticipants(eventId: string, query: EventSearchQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);
    const offset = (page - 1) * limit;
    
    const conditions = [eq(eventParticipations.eventId, eventId)];
    
    if (query.search) {
      conditions.push(
        or(
          ilike(users.name, `%${query.search}%`),
          ilike(users.phone, `%${query.search}%`)
        )!
      );
    }

    const [totalRes] = await db
      .select({ count: count() })
      .from(eventParticipations)
      .innerJoin(users, eq(eventParticipations.userId, users.id))
      .where(and(...conditions));
    
    const total = totalRes?.count ?? 0;

    const dataRows = await db
      .select({
        participationId: eventParticipations.id,
        userId: users.id,
        userName: users.name,
        userPhone: users.phone,
        participationData: eventParticipations.participationData,
        joinedAt: eventParticipations.joinedAt,
      })
      .from(eventParticipations)
      .innerJoin(users, eq(eventParticipations.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(eventParticipations.joinedAt))
      .limit(limit)
      .offset(offset);

    return {
      data: dataRows.map(row => ({
        ...row,
        joinedAt: row.joinedAt.toISOString(),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }

  async getMySubmissions(accountId: string, participationId: string) {
    // Ensure participation belongs to account
    const [participation] = await db.select().from(eventParticipations)
      .where(and(eq(eventParticipations.id, participationId), eq(eventParticipations.accountId, accountId)));
    
    if (!participation) throw new ApiError(404, "Participation not found");

    const submissionThreads = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.participationId, participationId));

    // The activity this participation belongs to.
    //
    // Returned because the screen that renders the submission form needs the
    // type and version to choose one, and previously had neither: it read the
    // type from a navigation parameter -- undefined whenever the user arrived
    // by a route that did not pass it -- and hardcoded the version to '0.1'.
    // The result was a form that silently failed to render, an empty payload,
    // and a 400 the household could do nothing about.
    const [activity] = await db
      .select({
        typeIdentifier: activityTypes.typeIdentifier,
        version: activityVersions.version,
        eventTitle: events.title,
      })
      .from(eventParticipations)
      .innerJoin(events, eq(eventParticipations.eventId, events.id))
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(eq(eventParticipations.id, participationId));

    return { threads: submissionThreads, activity: activity ?? null };
  }

  async createSubmissionThread(accountId: string, participationId: string, data: CreateSubmissionThreadDto) {
    // Ensure participation belongs to account
    const [participation] = await db.select().from(eventParticipations)
      .where(and(eq(eventParticipations.id, participationId), eq(eventParticipations.accountId, accountId)));
    
    if (!participation) throw new ApiError(404, "Participation not found");

    // Check if name is unique for this participation
    const [existing] = await db.select().from(eventSubmissions)
      .where(and(eq(eventSubmissions.participationId, participationId), eq(eventSubmissions.name, data.name)));

    if (existing) throw new ApiError(400, "A submission thread with this name already exists");

    const [newThread] = await db.insert(eventSubmissions)
      .values({
        participationId,
        name: data.name,
        history: [],
        status: 'APPROVED'
      })
      .returning();

    return newThread;
  }

  /**
   * Every token a household holds, with its state worked out now rather than
   * read from a stored flag.
   *
   * One token per tree. The code is t<batch><tree> -- t11, t12 for the first
   * participation, t21 onward for the next -- so a household can read its own
   * planting history off the codes.
   */
  async getHouseholdTokens(accountId: string, windowMins = TOKEN_WINDOW_MINUTES) {
    const rows = await db.execute(sql`
      select * from public.household_tokens(${accountId}, ${windowMins}::int)
    `);
    const tokens = rows as unknown as any[];
    // Counted here rather than in the client so every screen agrees on what
    // "held" means: DEAD is gone for good, LAPSED is recoverable, PENDING has
    // never been proved.
    const summary = tokens.reduce(
      (acc, t) => ({ ...acc, [t.state]: (acc[t.state] ?? 0) + 1 }),
      {} as Record<string, number>,
    );

    // WHAT THIS MONTH IS WORTH, judged at the first of the month rather than
    // at this instant.
    //
    // Tokens change state daily and a benefit is monthly, so something has to
    // reconcile the two. Assessing at a cut-off means a token going inactive
    // on the third does not stop that month's milk, and a household is never
    // told mid-month that something has been taken away. It is reassessed next
    // month. The live count is returned alongside so the app can say what will
    // change at the next assessment, which is the honest thing to show.
    const assessedOn = assessmentDate();
    const snapRows = (await db.execute(sql`
      select state, count(*)::int as n
      from public.household_tokens(${accountId}, ${windowMins}::int, ${assessedOn.toISOString()}::timestamptz)
      group by state
    `)) as unknown as { state: string; n: number }[];

    const activeAtAssessment = snapRows.find((r) => r.state === 'ACTIVE')?.n ?? 0;
    const activeNow = summary.ACTIVE ?? 0;

    return {
      tokens,
      summary,
      windowMins,
      // windowDays kept in the response for the existing client, rounded UP so
      // a ten-minute test window reports 1 rather than 0. A client rendering
      // "photo needed every 0 days" would be worse than slightly imprecise.
      windowDays: Math.max(1, Math.ceil(windowMins / 1440)),
      entitlement: {
        assessedOn: assessedOn.toISOString(),
        activeAtAssessment,
        activeNow,
        // Non-zero means this month's benefits and the tokens on screen
        // disagree, which is expected and has to be explained rather than hidden.
        changeSinceAssessment: activeNow - activeAtAssessment,
        benefits: entitlementsFor(activeAtAssessment),
      },
    };
  }

  /**
   * Record a tree as dead. Officer only, and PERMANENT -- unlike lapsing, no
   * later photo revives it, which is why it is a deliberate action rather than
   * something the upkeep window infers.
   */
  async markTreeDead(submissionId: string, adminId: string, reason: string) {
    const [row] = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.id, submissionId));
    if (!row) throw new ApiError(404, "No such tree");
    if ((row as any).diedAt) {
      throw new ApiError(400, "This tree is already recorded as dead");
    }

    await db.execute(sql`
      update public.event_submissions
         set died_at = now(), died_reason = ${reason}, died_by = ${adminId}::uuid
       where id = ${submissionId}
    `);

    const [state] = (await db.execute(sql`
      select * from public.token_state(${submissionId}::uuid, ${TOKEN_WINDOW_MINUTES}::int)
    `)) as unknown as any[];
    return state;
  }

  async submitActivityRound(accountId: string, participationId: string, threadId: string, data: CreateSubmissionRoundDto) {
    // 1. Fetch participation and activity details
    const [participationInfo] = await db
      .select({
        participationData: eventParticipations.participationData,
        typeIdentifier: activityTypes.typeIdentifier,
        version: activityVersions.version,
        eventId: eventParticipations.eventId,
        userId: eventParticipations.userId
      })
      .from(eventParticipations)
      .innerJoin(events, eq(eventParticipations.eventId, events.id))
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(and(eq(eventParticipations.id, participationId), eq(eventParticipations.accountId, accountId)));

    if (!participationInfo) throw new ApiError(404, "Participation not found");

    // 2. Fetch event_submissions row
    let [submissionThread] = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.id, threadId));

    if (!submissionThread) throw new ApiError(404, "Submission thread not found");
    if (submissionThread.participationId !== participationId) throw new ApiError(400, "Thread doesn't belong to this participation");

    const existingHistory = Array.isArray(submissionThread?.history) ? submissionThread.history : [];

    // 3. Call verifySubmission
    const verification = await verifySubmission(
      participationInfo.typeIdentifier,
      participationInfo.version,
      participationInfo.participationData as Record<string, any>,
      existingHistory,
      data.data
    );

    if (!verification.isValid) {
      throw new ApiError(400, verification.message || "Invalid submission");
    }

    const newRound = {
      id: crypto.randomUUID(),
      submittedAt: new Date().toISOString(),
      data: verification.sanitizedData || data.data,
      status: verification.assignedStatus,
    };

    const newHistory = [...existingHistory, newRound];

    // 4. Update event_submissions
    [submissionThread] = await db.update(eventSubmissions)
      .set({
        status: verification.assignedStatus,
        history: newHistory,
        updatedAt: new Date()
      })
      .where(eq(eventSubmissions.id, submissionThread.id))
      .returning();

    // Verification checks are declared on the ACTIVITY VERSION, so every event
    // built on TREE_PLANTATION 0.1 -- the Ranchi drive included -- inherits them
    // without the organiser opting in. An activity that declares no policy is
    // simply not checked.
    const hasChecks = getCheckPolicy(participationInfo.typeIdentifier, participationInfo.version).length > 0;
    const photoUrl = (newRound.data as any)?.photoUrl;

    if (hasChecks) {
      const lat = Number((newRound.data as any)?.latitude);
      const lng = Number((newRound.data as any)?.longitude);

      // Deliberately not awaited. The submission is already stored and the
      // household is waiting; fetching a photo, measuring a video and asking a
      // model take seconds and must not be charged to their request. Neither
      // function throws, so there is no unhandled rejection to leak.
      //
      // The photo is hashed first because the similarity check's image search
      // reads that hash. A round with only a video goes straight to the checks.
      const photoRecorded =
        typeof photoUrl === 'string' && photoUrl
          ? recordSubmissionPhoto({
              roundId: newRound.id,
              submissionId: submissionThread!.id,
              participationId,
              eventId: participationInfo.eventId,
              userId: participationInfo.userId,
              accountId,
              photoUrl,
              latitude: Number.isFinite(lat) ? lat : null,
              longitude: Number.isFinite(lng) ? lng : null,
            })
          : Promise.resolve();

      // An activity whose published rule is automatic (waste disposal) gets its
      // answer in this request: the household waits seconds, not a day for an
      // officer. See getApprovalRule in @repo/shared for why the rule may only
      // approve and never reject.
      const rule = getApprovalRule(participationInfo.typeIdentifier, participationInfo.version);
      if (rule.mode === 'automatic') {
        const decided = photoRecorded
          .then(() => checkRound(newRound.id))
          .then((report) =>
            this.decideAutomatically({
              report,
              rule,
              accountId,
              participationId,
              threadId: submissionThread!.id,
              roundId: newRound.id,
              eventId: participationInfo.eventId,
            }),
          )
          .catch((err): AutoDecision => {
            console.error(`[EventService] automatic decision failed for round ${newRound.id}:`, err?.message);
            return { decision: 'pending', credited: 0, message: OFFICER_WILL_CHECK };
          });

        // Waits a bounded time. When the checks are slow the household is told
        // the answer is on its way, and the run above still finishes and
        // approves; the round then shows as approved on their next refresh.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waited = new Promise<AutoDecision>((resolve) => {
          timer = setTimeout(
            () => resolve({ decision: 'checking', credited: 0, message: STILL_CHECKING }),
            AUTOMATIC_WAIT_MS,
          );
        });
        const verdict = await Promise.race([decided, waited]);
        clearTimeout(timer);

        const { thread, ...shown } = verdict;
        return { ...(thread ?? submissionThread), verification: shown };
      }

      void photoRecorded.then(() => checkRoundInBackground(newRound.id));
    }

    return { ...submissionThread, verification: null };
  }

  /**
   * Applies an activity's automatic approval rule to a round whose checks have
   * run. Approves and pays only when every check in the policy passed and the
   * household is under its daily limit. Everything else leaves the round
   * PENDING for an officer; nothing here ever rejects.
   *
   * The approval itself goes through reviewActivityRound, the same path an
   * officer's approval takes, so the payment, the no-double-pay guard and the
   * findings recorded with the decision are identical. It is marked automatic
   * so an auditor can tell the two apart.
   */
  private async decideAutomatically(args: {
    report: RoundCheckReport;
    rule: ApprovalRule;
    accountId: string;
    participationId: string;
    threadId: string;
    roundId: string;
    eventId: string;
  }): Promise<AutoDecision> {
    const { report, rule } = args;

    // Every check must have PASSED. skipped and error are not passes: an
    // identification that could not run has not said the photo is fine.
    const notPassed = report.checks.filter((c) => c.finding?.outcome !== 'pass');
    if (!report.recorded || report.checks.length === 0 || notPassed.length > 0) {
      console.log(
        `[EventService] round ${args.roundId} left for an officer: ` +
          (notPassed.map((c) => `${c.checkId}=${c.finding?.outcome ?? 'none'}`).join(' ') || 'no checks ran'),
      );
      return { decision: 'pending', credited: 0, message: OFFICER_WILL_CHECK };
    }

    if (rule.dailyLimit) {
      const [row] = (await db.execute(sql`
        select count(*)::int as n
          from public.event_submissions s
          join public.event_participations p on p.id = s.participation_id
          cross join lateral jsonb_array_elements(s.history) r
         where p.account_id = ${args.accountId}
           and r->>'status' = 'APPROVED'
           and r->'verifierResponse'->>'automatic' = 'true'
           and (r->>'reviewedAt')::timestamptz >= date_trunc('day', now())
      `)) as unknown as { n: number }[];

      if ((row?.n ?? 0) >= rule.dailyLimit) {
        console.log(`[EventService] round ${args.roundId} left for an officer: daily limit ${rule.dailyLimit} reached`);
        return {
          decision: 'pending',
          credited: 0,
          message: `You have had ${rule.dailyLimit} instant approvals today, the most allowed. An officer will check this one.`,
        };
      }
    }

    // The amount the organiser set for the event, read the same way the
    // officer's review screen reads it: the first reward in creationData.
    const [event] = await db.select({ creationData: events.creationData }).from(events).where(eq(events.id, args.eventId));
    const rewards = ((event?.creationData as any)?.rewards ?? {}) as Record<string, unknown>;
    const amount = Math.max(0, Math.floor(Number(Object.values(rewards)[0]) || 0));

    const note =
      amount > 0
        ? `Verified automatically, every published check passed. ${amount} Rainbow Currency credited.`
        : 'Verified automatically, every published check passed.';

    const thread = await this.reviewActivityRound(args.participationId, args.threadId, args.roundId, {
      status: 'APPROVED',
      note,
      verifierResponse: { automatic: true, note, coinReward: amount },
    });

    console.log(`[EventService] round ${args.roundId} approved automatically, ${amount} credited to ${args.accountId}`);
    return {
      decision: 'approved',
      credited: amount,
      message: amount > 0 ? `${amount} Rainbow Currency has been added to your wallet.` : 'Your photo passed the checks.',
      thread,
    };
  }

  async updateActivityRound(accountId: string, participationId: string, threadId: string, submissionId: string, data: UpdateSubmissionRoundDto) {
    // 1. Fetch participation info
    const [participationInfo] = await db
      .select({
        participationData: eventParticipations.participationData,
        typeIdentifier: activityTypes.typeIdentifier,
        version: activityVersions.version
      })
      .from(eventParticipations)
      .innerJoin(events, eq(eventParticipations.eventId, events.id))
      .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
      .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
      .where(and(eq(eventParticipations.id, participationId), eq(eventParticipations.accountId, accountId)));

    if (!participationInfo) throw new ApiError(404, "Participation not found");

    // 2. Fetch event_submissions
    const [submissionThread] = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.id, threadId));

    if (!submissionThread) throw new ApiError(404, "Submission thread not found");
    if (submissionThread.participationId !== participationId) throw new ApiError(400, "Thread doesn't belong to this participation");

    const history = Array.isArray(submissionThread.history) ? submissionThread.history : [];
    const roundIndex = history.findIndex((r: any) => r.id === submissionId);

    if (roundIndex === -1) throw new ApiError(404, "Submission round not found");

    // We cannot update approved/rejected submissions typically, but let's assume PENDING ones can be updated
    if (history[roundIndex].status !== 'PENDING') {
      throw new ApiError(400, "Can only update pending submissions");
    }

    // 3. Re-verify
    const existingHistoryExcludingThis = history.filter((_: any, idx: number) => idx !== roundIndex);
    const verification = await verifySubmission(
      participationInfo.typeIdentifier,
      participationInfo.version,
      participationInfo.participationData as Record<string, any>,
      existingHistoryExcludingThis,
      data.data
    );

    if (!verification.isValid) {
      throw new ApiError(400, verification.message || "Invalid submission update");
    }

    // 4. Update history array
    history[roundIndex] = {
      ...history[roundIndex],
      data: verification.sanitizedData || data.data,
      status: verification.assignedStatus,
    };

    const overallStatus = history.length > 0 ? history[history.length - 1].status : 'APPROVED';

    const [updatedThread] = await db.update(eventSubmissions)
      .set({
        status: overallStatus,
        history,
        updatedAt: new Date()
      })
      .where(eq(eventSubmissions.id, submissionThread.id))
      .returning();

    return updatedThread;
  }

  // -------------------------------------------------------------
  // ADMIN METHODS
  // -------------------------------------------------------------
  
  async getAdminSubmissions(participationId: string) {
    const submissionThreads = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.participationId, participationId));

    const [participation] = await db.select().from(eventParticipations)
      .where(eq(eventParticipations.id, participationId));
      
    let event = null;
    let activityVersion = null;
    let user = null;
    if (participation) {
       const [u] = await db.select().from(users).where(eq(users.id, participation.userId));
       user = u ? { name: u.name, phone: u.phone, email: u.email } : null;

       const [ev] = await db.select().from(events).where(eq(events.id, participation.eventId));
       if (ev) {
           event = ev;
           const [av] = await db.select()
             .from(activityVersions)
             .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
             .where(eq(activityVersions.id, ev.activityVersionId));
             
           if (av) {
             activityVersion = av.activity_versions;
             (activityVersion as any).typeIdentifier = av.activity_types.typeIdentifier;
           }
       }
    }

    // What this household has actually been granted, and what its tokens are
    // worth right now. A reviewer deciding on a photo needs both: the tokens
    // say how many trees are still standing, and the total says how close the
    // household already is to the ceiling this drive sets.
    let tokens = null;
    if (participation) {
      const rows = (await db.execute(sql`
        select state, count(*)::int as n
        from public.household_tokens(${participation.accountId})
        group by state
      `)) as unknown as { state: string; n: number }[];

      const [granted] = (await db.execute(sql`
        select coalesce(sum(amount), 0)::int as total
        from public.transactions
        where account_id = ${participation.accountId}
          and reference_type = 'ACTIVITY_REWARD'
      `)) as unknown as { total: number }[];

      const cap = Number((event?.creationData as any)?.maxTokensPerProfile);
      tokens = {
        byState: rows.reduce((a, r) => ({ ...a, [r.state]: r.n }), {} as Record<string, number>),
        total: rows.reduce((n, r) => n + r.n, 0),
        granted: granted?.total ?? 0,
        cap: Number.isFinite(cap) && cap > 0 ? cap : 1,
      };
    }

    return {
       threads: submissionThreads,
       event,
       activityVersion,
       user,
       tokens
    };
  }

  async getAllEventSubmissions(eventId: string, query: EventSearchQueryDto) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 10);
    const offset = (page - 1) * limit;

    const conditions = [eq(eventParticipations.eventId, eventId)];

    if (query.search) {
      conditions.push(
        or(
          ilike(eventSubmissions.name, `%${query.search}%`),
          ilike(users.name, `%${query.search}%`),
          ilike(users.phone, `%${query.search}%`)
        )!
      );
    }

    const [totalRes] = await db
      .select({ count: count() })
      .from(eventSubmissions)
      .innerJoin(eventParticipations, eq(eventSubmissions.participationId, eventParticipations.id))
      .innerJoin(users, eq(eventParticipations.userId, users.id))
      .where(and(...conditions));

    const total = totalRes?.count ?? 0;

    const dataRows = await db
      .select({
        thread: eventSubmissions,
        user: {
          id: users.id,
          name: users.name,
          phone: users.phone,
          email: users.email
        },
        participationId: eventParticipations.id
      })
      .from(eventSubmissions)
      .innerJoin(eventParticipations, eq(eventSubmissions.participationId, eventParticipations.id))
      .innerJoin(users, eq(eventParticipations.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(eventSubmissions.updatedAt))
      .limit(limit)
      .offset(offset);

    return {
      data: dataRows.map(row => ({
        ...row.thread,
        participationId: row.participationId,
        user: row.user
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }

  async reviewActivityRound(participationId: string, threadId: string, submissionId: string, data: ReviewSubmissionDto, adminId?: string) {
    const [submissionThread] = await db.select().from(eventSubmissions)
      .where(eq(eventSubmissions.id, threadId));

    if (!submissionThread) throw new ApiError(404, "Submission thread not found");
    if (submissionThread.participationId !== participationId) throw new ApiError(400, "Thread doesn't belong to this participation");

    const history = Array.isArray(submissionThread.history) ? submissionThread.history : [];
    const roundIndex = history.findIndex((r: any) => r.id === submissionId);

    if (roundIndex === -1) throw new ApiError(404, "Submission round not found");

    if (history[roundIndex].status !== 'PENDING') {
      throw new ApiError(400, "Can only review PENDING submissions");
    }

    // What the verification checks had found when the officer decided, current
    // check versions only. Kept on the round with the decision, so a token can
    // be traced to the published checks, and their versions, it was approved
    // under -- the record the authorisation document's section 6 relies on.
    const checks = await findingsForApproval(submissionId);

    // Update history
    history[roundIndex] = {
      ...history[roundIndex],
      status: data.status,
      reason: data.reason ?? null,
      note: data.note ?? null,
      // WHEN the decision was made, which is what the upkeep window now runs
      // from. Dating a token's life from submittedAt charged the household for
      // however long the officer's queue was: a photo uploaded at 17:16 and
      // approved at 17:20 was already past a 10-minute deadline the moment it
      // was accepted, so approving it did not revive the token.
      reviewedAt: new Date().toISOString(),
      verifierResponse: data.verifierResponse,
      checks,
    };

    const overallStatus = history.length > 0 ? history[history.length - 1].status : 'APPROVED';

    // Start DB Transaction for atomicity
    return await db.transaction(async (tx) => {
      const [updatedThread] = await tx.update(eventSubmissions)
        .set({
          status: overallStatus,
          history,
          updatedAt: new Date()
        })
        .where(eq(eventSubmissions.id, submissionThread.id))
        .returning();

      // Mirrored onto submission_photos because history is a jsonb array: a
      // reason buried in it cannot be grouped, counted, or joined against the
      // hash and geo signals sitting on the same row. Best-effort -- a missing
      // photo row must not fail the review, since the decision itself is
      // already recorded above.
      await tx.execute(sql`
        update public.submission_photos
           set review_status = ${data.status},
               review_reason = ${data.reason ?? null},
               reviewed_at   = now(),
               reviewed_by   = ${adminId ?? null}::uuid
         where round_id = ${submissionId}::uuid
      `).catch((e: any) =>
        console.warn('[EventService] could not record review on submission_photos:', e?.message),
      );

      // CURRENCY IS THE OFFICER'S DECISION, and separate from the token.
      //
      // A tree earns a token by default and no money. An officer may still
      // credit Rainbow Currency on top -- for a Green Olympiad registration,
      // where currency IS the reward, or as a discretionary award on a tree.
      // So the amount comes from the reviewer, not from the activity: the
      // activity decides only what the app SUGGESTS.
      //
      // This endpoint is requireAdmin, so "the client sent an amount" and "an
      // officer decided an amount" are the same statement here.
      const [act] = await tx
        .select({ typeIdentifier: activityTypes.typeIdentifier })
        .from(eventParticipations)
        .innerJoin(events, eq(eventParticipations.eventId, events.id))
        .innerJoin(activityVersions, eq(events.activityVersionId, activityVersions.id))
        .innerJoin(activityTypes, eq(activityVersions.activityTypeId, activityTypes.id))
        .where(eq(eventParticipations.id, participationId));

      const rawReward = data.verifierResponse?.coinReward ?? data.verifierResponse?.coinsCredited;
      const rewardAmount = Math.floor(Number(rawReward) || 0);

      if (data.status === 'APPROVED' && rewardAmount > 0) {
        const [participant] = await tx.select().from(eventParticipations)
          .where(eq(eventParticipations.id, participationId));

        if (!participant) throw new ApiError(404, "Participant not found");

        const { transactions } = await import('../../wallet/schema/wallet.schema.js');

        // NOT CAPPED BY maxTokensPerProfile.
        //
        // That field is a number of TREES. It used to clamp the currency grant,
        // so a Green Olympiad event with the default ceiling of 1 turned a
        // 10000 payment into 1 -- silently, with the real figure left behind in
        // metadata.coinReward. That happened to a real registration in this
        // database: amount=1 against coinReward=10000.
        //
        // Trees are capped where trees are counted, not here. Nothing may
        // clamp a sum of money using a count of plants.
        const grantedAmount = rewardAmount;

        console.log(
          `[EventService] ${act?.typeIdentifier}: admin ${adminId ?? 'unknown'} granting ` +
          `${grantedAmount} Rainbow Currency to ${participant.accountId} on round ${submissionId}`,
        );

        try {
          await tx.insert(transactions).values({
            accountId: participant.accountId,
            userId: participant.userId,
            createdByAdminId: adminId || null,
            amount: grantedAmount,
            type: 'CREDIT',
            status: 'PENDING',
            // Keyed on the ROUND. transactions has a unique index on
            // (reference_id, reference_type), so re-approving the same round
            // cannot pay twice -- while a later round of the same participation
            // still can, which is what an officer crediting each approval on
            // its own merits needs.
            referenceId: submissionId,
            referenceType: 'ACTIVITY_REWARD',
            metadata: { ...data.verifierResponse, participationId, grantedAmount }
          });
          
          // Real Blockchain Transaction
          const { wallets } = await import('../../wallet/schema/wallet.schema.js');
          const [wallet] = await tx.select().from(wallets).where(eq(wallets.userId, participant.userId));
          
          if (!wallet) {
            console.warn(`[EventService] No wallet found for user ${participant.userId}, reward remains PENDING.`);
          } else {
            const { blockchainService } = await import('../../wallet/services/blockchain.service.js');
            console.log(`[EventService] Triggering mint for ${wallet.address} - Amount: ${grantedAmount}`);
            
            // Mint the coins on the blockchain
            const txHash = await blockchainService.mintEcoCoin(wallet.address, grantedAmount);
            
            // Mark as completed and save the transaction hash
            await tx.update(transactions)
               .set({ status: 'COMPLETED', privyTxHash: txHash })
               .where(and(eq(transactions.referenceId, submissionId), eq(transactions.referenceType, 'ACTIVITY_REWARD')));
          }
             
        } catch (error: any) {
          // 23505 now means "this profile has already been paid for this
          // activity", which is the rule working -- not a failure. Approving a
          // later round of an already-rewarded participation is a legitimate
          // thing for a reviewer to do; it simply must not pay again. Throwing
          // here would block the review itself.
          // Drizzle wraps driver errors in DrizzleQueryError, so the postgres
          // error carrying the SQLSTATE sits on .cause. Checking only
          // error.code silently missed every duplicate and surfaced it as a
          // 500, which rolled the whole review back.
          const sqlState = error?.code ?? error?.cause?.code;
          if (sqlState === '23505') {
            console.log(
              `[EventService] participation ${participationId} already rewarded; approving round ${submissionId} without minting again`,
            );
          } else {
            throw error;
          }
        }
      }

      return updatedThread;
    });
  }
}

export const eventService = new EventService();

import { Request, Response, NextFunction } from 'express';
import { eventService } from '../services/event.service.js';
import { ApiError } from '../../../utils/api-response.js';
import { CreateEventDtoSchema, UpdateEventDtoSchema, EventSearchQuerySchema, CreateEventParticipationDtoSchema, CreateSubmissionThreadSchema, CreateSubmissionRoundSchema, UpdateSubmissionRoundSchema, ReviewSubmissionSchema } from '@repo/shared';
import { AuthenticatedRequest } from '../../auth/auth.middleware.js';

export class EventController {
  async createEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const validatedData = CreateEventDtoSchema.parse(req.body);
      const event = await eventService.createEvent(validatedData);
      res.status(201).json({ success: true, data: event });
    } catch (error) {
      next(error);
    }
  }

  async getActiveEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const query = EventSearchQuerySchema.parse(req.query);
      const result = await eventService.getActiveEvents(query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async getPublicActiveEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const query = EventSearchQuerySchema.parse(req.query);
      const result = await eventService.getPublicActiveEvents(query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async getPublicEventById(req: Request, res: Response, next: NextFunction) {
    try {
      const event = await eventService.getPublicEventById(req.params.eventId as string);
      res.status(200).json({ success: true, data: event });
    } catch (error) {
      next(error);
    }
  }

  async participateInEvent(req: Request, res: Response, next: NextFunction) {
    try {
      // Assuming AuthenticatedRequest attaches user info
      const userId = (req as any).user.userId;
      const validatedData = CreateEventParticipationDtoSchema.parse(req.body);
      const participation = await eventService.participateInEvent(req.params.eventId as string, userId, validatedData);
      res.status(201).json({ success: true, data: participation });
    } catch (error) {
      next(error);
    }
  }

  async getEventById(req: Request, res: Response, next: NextFunction) {
    try {
      const event = await eventService.getEventById(req.params.eventId as string);
      res.status(200).json({ success: true, data: event });
    } catch (error) {
      next(error);
    }
  }

  async updateEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const validatedData = UpdateEventDtoSchema.parse(req.body);
      const updatedEvent = await eventService.updateEvent(req.params.eventId as string, validatedData);
      res.status(200).json({ success: true, data: updatedEvent });
    } catch (error) {
      next(error);
    }
  }

  async deleteEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const deletedEvent = await eventService.deleteEvent(req.params.eventId as string);
      res.status(200).json({ success: true, data: deletedEvent });
    } catch (error) {
      next(error);
    }
  }

  /** Admin only: what else looks like this round's photo. */
  async getRoundDuplicates(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await eventService.findDuplicatesForRound(
        req.params.roundId as string,
        String(req.query.typeIdentifier ?? 'TREE_PLANTATION'),
        String(req.query.version ?? '0.1'),
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /** The signed-in household's own tokens. */
  async getMyTokens(req: Request, res: Response, next: NextFunction) {
    try {
      const { accountId } = await eventService.resolveOwnProfile((req as any).user.userId);
      const result = await eventService.getHouseholdTokens(accountId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /** Officer records a tree as dead. Permanent. */
  async markTreeDead(req: Request, res: Response, next: NextFunction) {
    try {
      const reason = String(req.body?.reason ?? '').trim();
      if (!reason) throw new ApiError(400, "A reason is required to record a tree as dead");
      const result = await eventService.markTreeDead(
        req.params.submissionId as string,
        (req as any).user.userId,
        reason,
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async getMyParticipations(req: Request, res: Response, next: NextFunction) {
    try {
      const query = EventSearchQuerySchema.parse(req.query);
      // The accountId is whoever is signed in -- NOT the ?accountId= the client
      // sends. Honouring that parameter meant any user could read another
      // user's participations just by naming their account.
      const { accountId } = await eventService.resolveOwnProfile((req as any).user.userId);
      const result = await eventService.getMyParticipations(accountId, query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async getEventParticipants(req: Request, res: Response, next: NextFunction) {
    try {
      const query = EventSearchQuerySchema.parse(req.query);
      const result = await eventService.getEventParticipants(req.params.eventId as string, query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async getMySubmissions(req: Request, res: Response, next: NextFunction) {
    try {
      // Same rule as getMyParticipations: resolved from the token, not the query.
      const { accountId } = await eventService.resolveOwnProfile((req as any).user.userId);
      const result = await eventService.getMySubmissions(accountId, req.params.participationId as string);
      // `data` stays the threads array so an already-installed build keeps
      // working; the activity rides alongside it rather than reshaping it.
      res.status(200).json({ success: true, data: result.threads, activity: result.activity });
    } catch (error) {
      next(error);
    }
  }

  async createSubmissionThread(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = CreateSubmissionThreadSchema.parse(req.body);
      // dto.accountId is ignored: a submission belongs to whoever is signed in.
      const { accountId } = await eventService.resolveOwnProfile((req as any).user.userId);
      const result = await eventService.createSubmissionThread(accountId, req.params.participationId as string, dto);
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async submitActivityRound(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = CreateSubmissionRoundSchema.parse(req.body);
      const result = await eventService.submitActivityRound(dto.accountId, req.params.participationId as string, req.params.threadId as string, dto);
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async updateActivityRound(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = UpdateSubmissionRoundSchema.parse(req.body);
      const result = await eventService.updateActivityRound(dto.accountId, req.params.participationId as string, req.params.threadId as string, req.params.submissionId as string, dto);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async getAdminSubmissions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await eventService.getAdminSubmissions(req.params.participationId as string);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async reviewActivityRound(req: Request, res: Response, next: NextFunction) {
    try {
      const authReq = req as AuthenticatedRequest;
      const dto = ReviewSubmissionSchema.parse(req.body);
      const adminId = authReq.user?.userId;
      
      const result = await eventService.reviewActivityRound(req.params.participationId as string, req.params.threadId as string, req.params.submissionId as string, dto, adminId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async getAllEventSubmissions(req: Request, res: Response, next: NextFunction) {
    try {
      const query = {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: req.query.search as string | undefined
      };
      const result = await eventService.getAllEventSubmissions(req.params.eventId as string, query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }
}

export const eventController = new EventController();

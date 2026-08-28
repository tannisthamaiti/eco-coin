import { z } from 'zod';

export const CreatePollSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters long"),
  description: z.string().optional(),
  calculationType: z.string().min(1, "Calculation type is required"),
  endTime: z.string().datetime().optional(), // ISO 8601 string
  choices: z.array(z.string().min(1, "Choice cannot be empty")).min(2, "At least 2 choices are required"),
});

export type CreatePollDto = z.infer<typeof CreatePollSchema>;

export const CastVoteSchema = z.object({
  choiceId: z.string().uuid("Invalid choice ID format"),
});

export type CastVoteDto = z.infer<typeof CastVoteSchema>;

// Response Types
export interface VoteMechanismDto {
  id: string;
  name: string;
}

export interface PollChoiceDto {
  id: string;
  pollId: string;
  text: string;
}

export interface PollDto {
  id: string;
  title: string;
  description: string | null;
  adminId: string;
  calculationType: string;
  status: string;
  endTime: Date | null;
  results: any;
  createdAt: Date | null;
  updatedAt: Date | null;
  choices?: PollChoiceDto[];
}

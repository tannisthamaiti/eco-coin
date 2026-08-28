import { z } from 'zod';

export const CreateProfileSchema = z.object({
  address: z.object({
    country: z.literal("India"),
    state: z.literal("Jharkhand"),
    district: z.string().min(1, "District is required"),
    block: z.string().min(1, "Block is required"),
    village: z.string().min(1, "Village is required"),
    pincode: z.string().length(6, "Pincode must be exactly 6 digits").regex(/^\d+$/, "Must be numbers"),
    restAddress: z.string().min(10, "Address details are required"),
  })
});

export type CreateProfileDto = z.infer<typeof CreateProfileSchema>;

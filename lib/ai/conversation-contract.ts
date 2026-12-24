import { z } from "zod";

export const PersistentChatRequestSchema = z.object({
  conversationId: z.string().uuid(),
  message: z.string().trim().min(1).max(2000),
}).strict();

const TraceSchema = z.object({
  callId: z.string().max(120),
  tool: z.string().max(80),
  status: z.enum(["running", "ok", "blocked", "error"]),
  summary: z.string().max(500),
}).strict();

const RestaurantSchema = z.object({
  id: z.string().max(80),
  name: z.string().max(100),
  city: z.string().max(60).nullable(),
  cuisine: z.string().max(80).nullable(),
  rating: z.number().nullable(),
  price_band: z.number().nullable(),
  is_open: z.boolean(),
}).strict();

const DishSchema = z.object({
  id: z.string().max(80),
  name: z.string().max(100),
  restaurant_id: z.string().max(80),
  price: z.number().nonnegative(),
  veg_type: z.string().nullable(),
  rating: z.number().nullable(),
  jain_friendly: z.boolean(),
  spice_level: z.number().nullable(),
  prep_minutes: z.number().nullable(),
  allergens: z.array(z.string()).optional(),
}).strict();

export const ConversationMetadataSchema = z.object({
  traces: z.array(TraceSchema).max(30).default([]),
  restaurants: z.array(RestaurantSchema).max(20).default([]),
  dishes: z.array(DishSchema).max(30).default([]),
  isError: z.boolean().optional(),
}).strict();

export type PersistentConversationMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata: unknown;
};

export function hydrateConversationMessages(rows: PersistentConversationMessage[]) {
  return rows.map((row) => {
    const metadata = ConversationMetadataSchema.safeParse(row.metadata);
    const safeMetadata = metadata.success ? metadata.data : ConversationMetadataSchema.parse({});
    return {
      id: row.id,
      role: row.role,
      content: row.content,
      traces: safeMetadata.traces,
      restaurants: safeMetadata.restaurants,
      dishes: safeMetadata.dishes,
      isError: safeMetadata.isError,
    };
  });
}

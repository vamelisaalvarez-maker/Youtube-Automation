import { z } from "zod";

export const renderOptions = z.object({
  aspect: z.enum(["16:9", "9:16", "1:1", "4:5"]), quality: z.enum(["draft", "final"]), burnCaptions: z.boolean().default(true),
  music: z.string().default("none"), introOutro: z.boolean().default(true),
});

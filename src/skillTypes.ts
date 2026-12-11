export type SkillCatalogItem = {
  id: string;
  name: string;
  description: string;
  version: string;
  /** Publisher shown on Shop cards. */
  uploadedBy: string;
  /** OpenAI tool name when installed (e.g. design_skill). */
  toolName: string;
  /** Public URL (e.g. /skills/foo.png) for card thumbnail. */
  thumbnailSrc: string;
  /** Instruction payload size in bytes (approximate until server catalog). */
  sizeBytes: number;
  /** Shown under "What you get:" on the shop card. */
  highlights?: string[];
  author?: string;
  instructions?: string;
  builtIn?: boolean;
};

export type InstalledSkill = SkillCatalogItem & {
  installedAt: number;
  /** Markdown instructions the model applies via use_skill. */
  instructions: string;
};
import type { SkillCatalogItem } from "./skillTypes";
import assetLibraryInstructions from "./skills/asset-library/SKILL.md?raw";
import gradientDesignInstructions from "./skills/gradient-design/SKILL.md?raw";

function skillBody(raw: string) {
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();
}

export const ASSET_LIBRARY_INSTRUCTIONS = skillBody(assetLibraryInstructions);
export const GRADIENT_DESIGN_INSTRUCTIONS = skillBody(gradientDesignInstructions);

const ADE_DESIGN_SKILL_PREAMBLE = `## Ferrite ADE adapter
This skill is the Margin AI visual-design prompt library. Ferrite does **not** expose Margin canvas tools (\`add_element\`, \`preview_design\`, \`set_design_structure\`, marketplace assets, etc.). When the user asks for UI, landing pages, or product design **in their codebase**, apply the **process, typography, spacing, color, hierarchy, and critique habits** below while implementing with normal Ferrite tools (\`read_file\`, \`edit_file\`, React/CSS in the repo). Only invoke Margin-specific tool names if the user is explicitly working in Margin, not ADE.

---

`;

/** Browseable skills in the Shop (later synced from server). */
/** Matches `src/skills/margin-ai-full-design-prompts.txt` on disk (+ preamble at install). */
const DESIGN_SKILL_BYTES = 449_408;

export const SKILL_CATALOG: SkillCatalogItem[] = [
  {
    id: "asset-library",
    toolName: "asset_library_skill",
    name: "Asset Library",
    description: "Finds curated images for website heroes, backgrounds, and sections by subject, color, mood, and layout.",
    version: "1.0.0",
    uploadedBy: "Ferrite Team",
    thumbnailSrc: "/skills/asset-library.jpg",
    sizeBytes: new TextEncoder().encode(assetLibraryInstructions).length,
    instructions: ASSET_LIBRARY_INSTRUCTIONS,
    builtIn: true,
  },
  {
    id: "gradient-design",
    toolName: "gradient_design_skill",
    name: "Gradient Design",
    description: "Builds atmospheric CSS gradient backgrounds and matches reference lighting, color, and composition.",
    version: "1.0.0",
    uploadedBy: "Ferrite Team",
    thumbnailSrc: "/skills/gradient-design.jpg",
    sizeBytes: new TextEncoder().encode(gradientDesignInstructions).length,
    instructions: GRADIENT_DESIGN_INSTRUCTIONS,
    builtIn: true,
  },
  {
    id: "margin-ai-design",
    toolName: "design_skill",
    name: "The Design skill",
    description:
      "Full visual-design playbook: briefs, concepts, typography, spacing, dashboards, landing sections, and pixel critique — adapted for building UI in your repo.",
    version: "1.0.0",
    uploadedBy: "Ferrite Team",
    thumbnailSrc: "/skills/the-design-skill.jpg",
    sizeBytes: DESIGN_SKILL_BYTES,
    highlights: [
      "Design brief, concept, and critique workflows",
      "Typography, spacing, color, and section guides",
      "Invoke design_skill in chat when doing visual UI work",
    ],
    author: "Ferrite Team",
  },
];

export function getSkillIdForToolName(toolName: string): string | null {
  const hit = SKILL_CATALOG.find((s) => s.toolName === toolName);
  return hit?.id ?? null;
}

export function getCatalogSkillByToolName(
  toolName: string,
): SkillCatalogItem | undefined {
  return SKILL_CATALOG.find((s) => s.toolName === toolName);
}

export async function loadCatalogSkillInstructions(
  skillId: string,
): Promise<string | null> {
  const builtIn = SKILL_CATALOG.find((skill) => skill.id === skillId && skill.builtIn);
  if (builtIn?.instructions) return builtIn.instructions;
  if (skillId === "margin-ai-design") {
    const mod = await import("./skills/margin-ai-full-design-prompts.txt?raw");
    return `${ADE_DESIGN_SKILL_PREAMBLE}${mod.default}`;
  }
  return null;
}
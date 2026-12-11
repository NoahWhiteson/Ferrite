import { SKILL_CATALOG, loadCatalogSkillInstructions } from "./skillCatalog";
import type { InstalledSkill, SkillCatalogItem } from "./skillTypes";

const STORAGE_KEY = "ade-skills-installed";

function readInstalledRaw(): InstalledSkill[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InstalledSkill[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeInstalled(skills: InstalledSkill[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(skills));
    window.dispatchEvent(new CustomEvent("ade-skills-changed"));
  } catch {
    /* ignore */
  }
}

export function loadInstalledSkills(): InstalledSkill[] {
  const builtIns = SKILL_CATALOG.flatMap((skill): InstalledSkill[] => skill.builtIn
    ? [{ ...skill, installedAt: 0, instructions: skill.instructions ?? "" }] : []);
  const ids = new Set(builtIns.map((skill) => skill.id));
  return [...builtIns, ...readInstalledRaw().filter((skill) => !ids.has(skill.id))];
}

export function getCatalogSkill(id: string): SkillCatalogItem | undefined {
  return SKILL_CATALOG.find((s) => s.id === id);
}

export async function installSkill(skillId: string): Promise<InstalledSkill | null> {
  const catalog = getCatalogSkill(skillId);
  if (!catalog) return null;
  if (catalog.builtIn) return getInstalledSkill(skillId) ?? null;
  const instructions =
    (await loadCatalogSkillInstructions(skillId)) ??
    (typeof catalog.instructions === "string" ? catalog.instructions : "");
  const next: InstalledSkill = {
    ...catalog,
    installedAt: Date.now(),
    instructions,
  };
  const prev = readInstalledRaw().filter((s) => s.id !== skillId);
  writeInstalled([...prev, next]);
  return next;
}

export function uninstallSkill(skillId: string): void {
  if (getCatalogSkill(skillId)?.builtIn) return;
  writeInstalled(readInstalledRaw().filter((s) => s.id !== skillId));
}

export function getInstalledSkill(skillId: string): InstalledSkill | undefined {
  return loadInstalledSkills().find((s) => s.id === skillId);
}

export function listSkillsForAgent(): {
  id: string;
  toolName: string;
  name: string;
  description: string;
}[] {
  return loadInstalledSkills().map((s) => {
    const cat = getCatalogSkill(s.id);
    return {
      id: s.id,
      toolName: cat?.toolName ?? s.id,
      name: s.name,
      description: s.description,
    };
  });
}

export function useSkillForAgent(skillId: string): { ok: true; summary: string } | { ok: false; error: string } {
  const skill = getInstalledSkill(skillId.trim());
  if (!skill) {
    const installed = loadInstalledSkills();
    if (installed.length === 0) {
      return {
        ok: false,
        error:
          "No skills installed. The user can add skills from Shop in the sidebar.",
      };
    }
    return {
      ok: false,
      error: `Unknown skill_id "${skillId}". Installed: ${installed.map((s) => s.id).join(", ")}`,
    };
  }
  const body =
    skill.instructions.trim() ||
    "(This skill has no instruction body yet.)";
  return {
    ok: true,
    summary: `# Skill: ${skill.name} (${skill.id})\n\nFollow these instructions for the rest of this task unless the user overrides:\n\n${body}`,
  };
}

export function formatSkillsSystemHint(): string {
  const installed = loadInstalledSkills();
  if (installed.length === 0) {
    return "\n\n## Skills\nNone installed. User can add skills from **Shop**.";
  }
  return `\n\n## Available skills\n${installed
    .map((s) => {
      const cat = getCatalogSkill(s.id);
      const tool = cat?.toolName ?? s.id;
      return `- **${tool}** — ${s.name}: ${s.description}`;
    })
    .join("\n")}\nCall the matching skill tool before specialized work. Use **search_assets** directly when a website or interface needs an image. Use **gradient_design_skill** when creating or matching an atmospheric gradient background.`;
}
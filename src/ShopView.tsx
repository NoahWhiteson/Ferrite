import { useCallback, useEffect, useState } from "react";
import { ShopSkillCard } from "./ShopSkillCard";
import { SKILL_CATALOG } from "./skillCatalog";
import {
  installSkill,
  loadInstalledSkills,
  uninstallSkill,
} from "./skillStore";
import type { InstalledSkill } from "./skillTypes";

export function ShopView() {
  const [installed, setInstalled] = useState<InstalledSkill[]>(() =>
    loadInstalledSkills(),
  );
  const [installingId, setInstallingId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setInstalled(loadInstalledSkills());
  }, []);

  useEffect(() => {
    const onChange = () => refresh();
    window.addEventListener("ade-skills-changed", onChange);
    return () => window.removeEventListener("ade-skills-changed", onChange);
  }, [refresh]);

  return (
    <div className="shop">
      <header className="shop__header">
        <h1 className="shop__title">Shop</h1>
        <p className="shop__subtitle">
          Skills teach the assistant specialized workflows. Installed skills work
          in chat via skill tools (e.g. <code>design_skill</code>).
        </p>
      </header>

      <section className="shop__section">
        <h2 className="shop__section-title">Browse</h2>
        {SKILL_CATALOG.length === 0 ? (
          <div className="shop__empty">
            <p className="shop__empty-title">No skills yet</p>
            <p className="shop__empty-desc">
              New skills will show up here when they are published.
            </p>
          </div>
        ) : (
          <div className="shop__grid">
            {SKILL_CATALOG.map((skill) => {
              const isInstalled = installed.some((s) => s.id === skill.id);
              return (
                <ShopSkillCard
                  key={skill.id}
                  skill={skill}
                  installed={isInstalled}
                  installing={installingId === skill.id}
                  onInstall={() => {
                    setInstallingId(skill.id);
                    void installSkill(skill.id).finally(() =>
                      setInstallingId(null),
                    );
                  }}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="shop__section">
        <h2 className="shop__section-title">Installed</h2>
        {installed.length === 0 ? (
          <p className="shop__muted">Nothing installed yet.</p>
        ) : (
          <ul className="shop__installed">
            {installed.map((skill) => (
              <li key={skill.id} className="shop__installed-row">
                <div className="shop__installed-text">
                  <span className="shop__installed-name">{skill.name}</span>
                  <span className="shop__installed-id">{skill.id}</span>
                </div>
                {skill.builtIn ? <span className="shop__muted">Built in</span> : (
                  <button
                    type="button"
                    className="shop__installed-remove"
                    onClick={() => uninstallSkill(skill.id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
/** Contenu de `plugins/<nom>/plugin.json`. */
export interface PluginManifest {
  /** Identique au nom du dossier. */
  name: string;
  description?: string;
  /** Noms des plugins requis. Ils sont chargés avant celui-ci. */
  dependsOn?: string[];
  /** Plus petit = chargé plus tôt (à dépendances égales). Défaut 0. */
  priority?: number;
}

export interface SkippedPlugin {
  name: string;
  reason: string;
}

export interface ResolveResult<M extends PluginManifest = PluginManifest> {
  /** Ordre de chargement. */
  ordered: M[];
  /** Plugins écartés, avec la raison. */
  skipped: SkippedPlugin[];
}

/**
 * Ordonne les plugins : tri topologique (dépendances d'abord), puis `priority`,
 * puis ordre alphabétique. Ne lève jamais d'exception : doublons, dépendances
 * manquantes (propagées aux dépendants) et cycles sont écartés avec une raison.
 */
export function resolvePlugins<M extends PluginManifest>(manifests: readonly M[]): ResolveResult<M> {
  const skipped: SkippedPlugin[] = [];
  const byName = new Map<string, M>();
  const seen = new Set<string>();

  for (const m of manifests) {
    if (!m || typeof m.name !== "string" || m.name === "") {
      skipped.push({ name: String(m?.name ?? "?"), reason: "manifeste invalide : `name` manquant" });
      continue;
    }
    if (seen.has(m.name)) {
      byName.delete(m.name);
      if (!skipped.some((s) => s.name === m.name)) {
        skipped.push({ name: m.name, reason: `nom en double : "${m.name}"` });
      }
      continue;
    }
    seen.add(m.name);
    byName.set(m.name, m);
  }

  const deps = (m: M): string[] => (Array.isArray(m.dependsOn) ? m.dependsOn : []);
  const prio = (m: M): number => (typeof m.priority === "number" && Number.isFinite(m.priority) ? m.priority : 0);

  // Dépendances manquantes, propagées jusqu'à stabilité.
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of [...byName.values()]) {
      const missing = deps(m).filter((d) => !byName.has(d));
      if (missing.length > 0) {
        byName.delete(m.name);
        const why = missing
          .map((d) => {
            const s = skipped.find((x) => x.name === d);
            return s ? `"${d}" (écarté : ${s.reason})` : `"${d}"`;
          })
          .join(", ");
        skipped.push({ name: m.name, reason: `dépendance manquante : ${why}` });
        changed = true;
      }
    }
  }

  // Kahn : à chaque étape on prend, parmi les prêts, le plus petit (priorité, nom).
  const compare = (a: M, b: M) => prio(a) - prio(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const remaining = new Map(byName);
  const done = new Set<string>();
  const ordered: M[] = [];
  for (;;) {
    const ready = [...remaining.values()].filter((m) => deps(m).every((d) => done.has(d))).sort(compare);
    const next = ready[0];
    if (!next) break;
    ordered.push(next);
    done.add(next.name);
    remaining.delete(next.name);
  }

  // Ce qui reste est dans un cycle ou dépend d'un cycle.
  for (const m of [...remaining.values()].sort(compare)) {
    const blockers = deps(m).filter((d) => !done.has(d));
    skipped.push({ name: m.name, reason: `cycle de dépendances (bloqué par : ${blockers.join(", ")})` });
  }

  return { ordered, skipped };
}

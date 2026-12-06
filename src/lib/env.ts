import type { DatabaseId, DatabaseTargetSummary } from "@/types/postgres";

export type PgsaEnvVarName =
  | "DATABASE_URL"
  | "DATABASE_URL_1"
  | "DATABASE_URL_2"
  | "DATABASE_LABEL_1"
  | "DATABASE_LABEL_2"
  | "PGSA_USERNAME"
  | "PGSA_PASSWORD";

export type PgsaRequiredEnvVarName =
  | "DATABASE_URL"
  | "PGSA_USERNAME"
  | "PGSA_PASSWORD";

export interface DatabaseTargetConfig extends DatabaseTargetSummary {
  connectionString: string;
}

export interface PgsaEnvConfig {
  databaseUrl: string;
  databases: DatabaseTargetConfig[];
  username: string;
  password: string;
}

export interface PgsaEnvStatus {
  configured: boolean;
  missing: PgsaRequiredEnvVarName[];
}

function readEnvValue(key: string): string {
  const raw = process.env[key];
  if (typeof raw !== "string") {
    return "";
  }
  return raw;
}

function parseDatabaseMetadata(connectionString: string): {
  host?: string;
  port?: string;
  database?: string;
  sslMode?: string;
} {
  try {
    const parsed = new URL(connectionString);
    const rawDb = parsed.pathname.replace(/^\/+/, "");
    return {
      host: parsed.hostname || undefined,
      port: parsed.port || undefined,
      database: rawDb ? decodeURIComponent(rawDb) : undefined,
      sslMode: parsed.searchParams.get("sslmode") || undefined,
    };
  } catch {
    return {};
  }
}

function buildConfiguredDatabases(): DatabaseTargetConfig[] {
  const numberedEntries = new Map<number, string>();

  const primaryUrl =
    readEnvValue("DATABASE_URL").trim() || readEnvValue("DATABASE_URL_1").trim();
  if (primaryUrl) {
    numberedEntries.set(1, primaryUrl);
  }

  for (const [key, value] of Object.entries(process.env)) {
    const match = /^DATABASE_URL_(\d+)$/.exec(key);
    if (!match) continue;
    const slot = Number(match[1]);
    if (!Number.isInteger(slot) || slot < 1) continue;
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) continue;
    if (!numberedEntries.has(slot)) {
      numberedEntries.set(slot, trimmed);
    }
  }

  const sortedSlots = Array.from(numberedEntries.keys()).sort((a, b) => a - b);
  const targets: DatabaseTargetConfig[] = [];
  const hasCustomLabel = new Map<DatabaseId, boolean>();

  for (const slot of sortedSlots) {
    const connectionString = numberedEntries.get(slot);
    if (!connectionString) continue;

    const id: DatabaseId = `db${slot}`;
    const meta = parseDatabaseMetadata(connectionString);
    const customLabel =
      readEnvValue(`DATABASE_LABEL_${slot}`).trim() ||
      (slot === 1 ? readEnvValue("DATABASE_LABEL").trim() : "");

    hasCustomLabel.set(id, Boolean(customLabel));
    targets.push({
      id,
      label: customLabel || meta.database || `DB ${slot}`,
      connectionString,
      ...meta,
    });
  }

  // Disambiguate automatically when multiple databases share the same derived label
  const labelCounts = new Map<string, number>();
  for (const target of targets) {
    labelCounts.set(target.label, (labelCounts.get(target.label) ?? 0) + 1);
  }

  for (const target of targets) {
    if ((labelCounts.get(target.label) ?? 0) > 1 && !hasCustomLabel.get(target.id)) {
      const slotNum = target.id.replace(/^db/, "");
      target.label = target.host
        ? `${target.label} (${target.host})`
        : `${target.label} #${slotNum}`;
    }
  }

  const finalCounts = new Map<string, number>();
  for (const target of targets) {
    const seen = finalCounts.get(target.label) ?? 0;
    finalCounts.set(target.label, seen + 1);
    if (seen > 0 && !hasCustomLabel.get(target.id)) {
      const slotNum = target.id.replace(/^db/, "");
      target.label = `${target.label} #${slotNum}`;
    }
  }

  return targets;
}

export function getEnvStatus(): PgsaEnvStatus {
  const missing: PgsaRequiredEnvVarName[] = [];

  if (buildConfiguredDatabases().length === 0) {
    missing.push("DATABASE_URL");
  }

  if (readEnvValue("PGSA_USERNAME").trim().length === 0) {
    missing.push("PGSA_USERNAME");
  }

  if (readEnvValue("PGSA_PASSWORD").trim().length === 0) {
    missing.push("PGSA_PASSWORD");
  }

  return {
    configured: missing.length === 0,
    missing,
  };
}

export function getEnvConfig(): PgsaEnvConfig {
  const status = getEnvStatus();
  if (!status.configured) {
    throw new Error(
      `Configuration Error: Missing required environment variable(s): ${status.missing.join(", ")}. Set them in .env before running PGSA.`
    );
  }

  const databases = buildConfiguredDatabases();

  return {
    databaseUrl: databases[0]?.connectionString ?? "",
    databases,
    username: readEnvValue("PGSA_USERNAME").trim(),
    password: readEnvValue("PGSA_PASSWORD"),
  };
}

export function getConfiguredDatabases(): DatabaseTargetConfig[] {
  if (!getEnvStatus().configured) {
    return [];
  }
  return buildConfiguredDatabases();
}

export function getConfiguredDatabaseSummaries(): DatabaseTargetSummary[] {
  return getConfiguredDatabases().map(
    ({ connectionString: _omit, ...summary }) => {
      void _omit;
      return summary;
    }
  );
}

export function getDatabaseConfig(
  dbId?: DatabaseId
): DatabaseTargetConfig {
  const { databases } = getEnvConfig();
  if (dbId) {
    const match = databases.find((db) => db.id === dbId);
    if (!match) {
      throw new Error(
        `Database "${dbId}" is not configured in environment variables.`
      );
    }
    return match;
  }
  return databases[0];
}

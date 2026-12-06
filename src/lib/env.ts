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
  const rawDb1 =
    readEnvValue("DATABASE_URL").trim() || readEnvValue("DATABASE_URL_1").trim();
  const rawDb2 = readEnvValue("DATABASE_URL_2").trim();

  const customLabel1 =
    readEnvValue("DATABASE_LABEL_1").trim() ||
    readEnvValue("DATABASE_LABEL").trim();
  const customLabel2 = readEnvValue("DATABASE_LABEL_2").trim();

  const targets: DatabaseTargetConfig[] = [];

  if (rawDb1) {
    const meta = parseDatabaseMetadata(rawDb1);
    targets.push({
      id: "db1",
      label: customLabel1 || meta.database || "Primary DB",
      connectionString: rawDb1,
      ...meta,
    });
  }

  if (rawDb2) {
    const meta = parseDatabaseMetadata(rawDb2);
    targets.push({
      id: "db2",
      label: customLabel2 || meta.database || "Secondary DB",
      connectionString: rawDb2,
      ...meta,
    });
  }

  // Disambiguate automatically when both databases share the same derived label
  if (targets.length === 2 && targets[0].label === targets[1].label) {
    if (!customLabel1) {
      targets[0].label = targets[0].host
        ? `${targets[0].label} (${targets[0].host})`
        : `${targets[0].label} #1`;
    }
    if (!customLabel2) {
      targets[1].label = targets[1].host
        ? `${targets[1].label} (${targets[1].host})`
        : `${targets[1].label} #2`;
    }
    if (targets[0].label === targets[1].label) {
      if (!customLabel1) targets[0].label = `${targets[0].label} #1`;
      if (!customLabel2) targets[1].label = `${targets[1].label} #2`;
    }
  }

  return targets;
}

export function getEnvStatus(): PgsaEnvStatus {
  const missing: PgsaRequiredEnvVarName[] = [];

  const hasPrimaryDb =
    readEnvValue("DATABASE_URL").trim().length > 0 ||
    readEnvValue("DATABASE_URL_1").trim().length > 0;
  if (!hasPrimaryDb) {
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

import { io } from "next/cache";
import { getActiveDatabaseId, getSession } from "@/lib/auth";
import { pingAllDatabases } from "@/lib/db";
import { getEnvStatus } from "@/lib/env";

export async function GET() {
  await io();

  const session = await getSession();
  const timestamp = new Date().toISOString();

  if (!session) {
    return Response.json(
      {
        ok: true,
        timestamp,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const envStatus = getEnvStatus();
  const envConfigured = envStatus.configured;
  const activeDbId = await getActiveDatabaseId();
  const databases = envConfigured ? await pingAllDatabases() : [];
  const activeHealth =
    databases.find((db) => db.id === activeDbId) ?? databases[0];
  const dbConnected = activeHealth ? activeHealth.ok : false;

  return Response.json(
    {
      ok: true,
      stack: "pgsa-ultra-lean",
      envConfigured,
      activeDbId,
      dbConnected,
      databases,
      timestamp,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

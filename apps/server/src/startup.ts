export type RuntimeMode = "production" | "development" | "test";

export class StartupConfigError extends Error {}

export function readStartupConfig(env: NodeJS.ProcessEnv) {
  const mode = env.NODE_ENV ?? "development";
  if (mode !== "production" && mode !== "development" && mode !== "test") {
    throw new StartupConfigError("NODE_ENV must be production, development, or test.");
  }

  const mongoUri = env.MONGO_URI?.trim();
  if (!mongoUri) throw new StartupConfigError("MONGO_URI is required.");

  const rawPort = env.PORT ?? env.EXPRESS_PORT ?? "4000";
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new StartupConfigError("PORT (or local EXPRESS_PORT) is invalid.");
  }

  return {
    mode: mode as RuntimeMode,
    port,
    mongoUri,
    reseed: mode === "development" && env.RESEED_DB === "true",
    databaseOptions: { autoCreate: mode !== "production", autoIndex: mode !== "production" },
  };
}

type StartupConfig = ReturnType<typeof readStartupConfig>;
type StartupSteps = {
  connect(uri: string, options: StartupConfig["databaseOptions"]): Promise<void>;
  reseed(uri: string): Promise<void>;
  bindGraphQL(): Promise<void>;
  listen(port: number): Promise<void>;
};

export async function bootServer(config: StartupConfig, steps: StartupSteps) {
  await steps.connect(config.mongoUri, config.databaseOptions);
  if (config.mode === "development" && config.reseed) await steps.reseed(config.mongoUri);
  await steps.bindGraphQL();
  await steps.listen(config.port);
}

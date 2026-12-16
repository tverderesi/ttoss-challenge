import express from "express";
import { rateLimit } from "express-rate-limit";
import { setEnv } from "@/config/env";
import connectDb from "./db";
import { applyCors } from "@/config/cors";
import { bindGraphQLServer } from "./graphql";
import { bootServer, readStartupConfig, StartupConfigError } from "./startup";

async function start() {
  setEnv();
  const config = readStartupConfig(process.env);
  const app = express();
  let databaseReady = () => false;

  applyCors(app, config.mode);
  app.get("/", (_req, res) => res.status(200).send("Video Rate"));
  app.get("/healthz", (_req, res) => {
    const ready = databaseReady();
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });
  app.use("/graphql", rateLimit({
    windowMs: 60_000,
    limit: 180,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: () => "global-browse-budget",
  }), express.json({ limit: "16kb" }));

  await bootServer({
    ...config,
    reseed: false,
    databaseOptions: { autoCreate: false, autoIndex: false },
  }, {
    async connect(uri, options) {
      const db = await connectDb(uri, { ...options, serverSelectionTimeoutMS: 10_000 });
      databaseReady = () => db.connection.readyState === 1;
    },
    async reseed() {
      throw new Error("Seeding is not available in browse-only recovery.");
    },
    bindGraphQL: () => bindGraphQLServer(app),
    listen: (port) => new Promise<void>((resolve, reject) => {
      const server = app.listen(port, "0.0.0.0", resolve);
      server.once("error", reject);
    }),
  });
  console.log("Server is ready on port", config.port);
}

void start().catch((error: unknown) => {
  if (error instanceof StartupConfigError) {
    console.error(error.message);
  } else {
    console.error("Server startup failed; check the database connection and server configuration.");
  }
  process.exit(1);
});

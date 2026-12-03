import express from "express";
import { setEnv } from "@/config/env";
import connectDb from "./db";
import cookieParser from "cookie-parser";
import { applyCors } from "@/config/cors";
import bodyParser from "body-parser";
import { clearDb } from "@/seed/clearDb";
import { seedAll } from "./seed";
import { bindGraphQLServer } from "./graphql";
import { bootServer, readStartupConfig, StartupConfigError } from "./startup";

async function start() {
  setEnv();
  const config = readStartupConfig(process.env);
  const app = express();
  let databaseReady = () => false;

  app.use(bodyParser.json());
  app.use(cookieParser());
  applyCors(app, config.mode);

  app.get("/", (_req, res) => {
    res.send("Hello World");
  });

  app.get("/healthz", (_req, res) => {
    const ready = databaseReady();
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });

  await bootServer(config, {
    async connect(uri, options) {
      const db = await connectDb(uri, options);
      databaseReady = () => db.connection.readyState === 1;
    },
    async reseed(uri) {
      await clearDb(uri);
      await seedAll();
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
    // A driver or framework error can embed credentials. Never print it here.
    console.error("Server startup failed; check the database connection and server configuration.");
  }
  process.exit(1);
});

import express from "express";
import { rateLimit } from "express-rate-limit";
import { setEnv } from "@/config/env";
import connectDb from "./db";
import { applyCors } from "@/config/cors";
import { bindGraphQLServer } from "./graphql";

setEnv();
const port = Number(process.env.PORT ?? process.env.EXPRESS_PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid HTTP port");

const app = express();
applyCors(app, process.env.NODE_ENV);
app.get("/", (_req, res) => res.status(200).send("Video Rate"));
app.get("/healthz", (_req, res) => res.status(200).json({ mode: "browse-only" }));
app.use("/graphql", rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: () => "global-browse-budget",
}), express.json({ limit: "16kb" }));

async function start() {
  await connectDb();
  await bindGraphQLServer(app);
  app.listen(port, () => console.log("Server is running on port", port));
}

void start().catch(() => {
  console.error("Video Rate startup failed: database or GraphQL unavailable");
  process.exitCode = 1;
});

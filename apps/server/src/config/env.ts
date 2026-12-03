import path from "path";

export const envPath = path.resolve(__dirname, "../..", ".env." + (process.env.NODE_ENV ?? "development"));

export const setEnv = () => {
  // Hosted production uses Render's environment, not a checked-in or baked-in file.
  if (process.env.NODE_ENV === "production") return;
  require("dotenv").config({ path: envPath });
};

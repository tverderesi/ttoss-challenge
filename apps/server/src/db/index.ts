import mongoose, { type ConnectOptions } from "mongoose";

export default async function connectDb(uri: string, options: ConnectOptions) {
  const db = await mongoose.connect(uri, options);
  console.log("Connected to MongoDB.");
  return db;
}

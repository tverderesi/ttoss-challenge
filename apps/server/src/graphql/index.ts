import { Application } from "express";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { serverSchemaFor } from "@/graphql/schema/publicVideoSchema";
export async function bindGraphQLServer(app: Application) {
  console.log("Binding GraphQL Server...");
  const apolloServer = new ApolloServer({
    schema: serverSchemaFor(process.env.NODE_ENV),
    introspection: process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test",
  });
  await apolloServer.start();

  app.use("/graphql", expressMiddleware(apolloServer));
  console.log("GraphQL Server is ready.");
}

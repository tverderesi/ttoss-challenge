import { Application } from "express";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { publicBrowseSchema } from "@/graphql/schema/public-browse-schema";
export async function bindGraphQLServer(app: Application) {
  console.log("Binding GraphQL Server...");
  const apolloServer = new ApolloServer({
    schema: publicBrowseSchema,
    introspection: process.env.NODE_ENV !== "production",
  });
  await apolloServer.start();

  app.use("/graphql", expressMiddleware(apolloServer));
  console.log("GraphQL Server is ready.");
}

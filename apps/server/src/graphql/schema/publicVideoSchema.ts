import { GraphQLObjectType, GraphQLSchema } from "graphql";
import { videoQueries } from "@/graphql/queries/videoQueries";
import { schema as localSchema } from "@/graphql/schema/index";

// Without authenticated server-side sessions, production exposes only the
// explicitly public video-reading fields. No generic node lookup or mutation.
const publicVideoSchema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: "Query",
    fields: {
      video: videoQueries.video,
      videos: videoQueries.videos,
      twoRandomVideos: videoQueries.twoRandomVideos,
      videoCount: videoQueries.videoCount,
    },
  }),
});

export function serverSchemaFor(mode: string | undefined) {
  return mode === "development" || mode === "test" ? localSchema : publicVideoSchema;
}

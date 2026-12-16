import { GraphQLError, GraphQLObjectType, GraphQLSchema, GraphQLInputObjectType, GraphQLEnumType, GraphQLString, GraphQLInt, GraphQLNonNull } from "graphql";
import { connectionFromArraySlice, cursorToOffset, globalIdField, connectionDefinitions } from "graphql-relay";
import { VideoModel } from "@/model/video";
import { youtubeEmbedUrl, youtubeVideoId, youtubeWatchUrl } from "@/features/videos/domain/youtube-video";

const video = new GraphQLObjectType<VideoModel>({
  name: "Video",
  fields: {
    id: globalIdField("Video", (item: VideoModel) => item._id.toString()),
    title: { type: GraphQLString },
    rating: { type: GraphQLString },
    url: { type: GraphQLString, resolve: (item) => {
      const id = youtubeVideoId(item.url);
      return id ? youtubeWatchUrl(id) : null;
    } },
    src: { type: GraphQLString, resolve: (item) => {
      const id = youtubeVideoId(item.url);
      return id ? youtubeEmbedUrl(id) : null;
    } },
    createdAt: { type: GraphQLString },
    updatedAt: { type: GraphQLString },
  },
});
const { connectionType } = connectionDefinitions({ name: "Video", nodeType: video });
const equality = new GraphQLEnumType({
  name: "EqualityType", values: { gte: {}, lte: {}, gt: {}, lt: {}, eq: {}, ne: {} },
});
const inputs = (name: string, type: typeof GraphQLString | GraphQLEnumType) =>
  new GraphQLInputObjectType({
    name, fields: { title: { type }, rating: { type }, createdAt: { type }, updatedAt: { type } },
  });

const rankingArgs = {
  first: { type: GraphQLInt },
  last: { type: GraphQLInt },
  before: { type: GraphQLString },
  after: { type: GraphQLString },
  filters: { type: inputs("VideoFilters", GraphQLString) },
  equalityType: { type: inputs("VideoEqualityType", equality) },
  sort: { type: new GraphQLInputObjectType({
    name: "VideoSort", fields: { field: { type: GraphQLString }, order: { type: GraphQLString } },
  }) },
};

type RankingArgs = {
  first?: number | null;
  last?: number | null;
  after?: string | null;
  before?: string | null;
  filters?: object | null;
  equalityType?: object | null;
  sort?: { field?: string; order?: string } | null;
};
const maxPageSize = 20;
const maxRankedVideos = 10_000;

async function rankings(_root: unknown, args: RankingArgs) {
  const size = args.first ?? args.last ?? 10;
  const after = args.after == null ? -1 : cursorToOffset(args.after);
  const before = args.before == null ? null : cursorToOffset(args.before);
  if (size < 1 || size > maxPageSize || (args.first != null && args.last != null) ||
      (args.after != null && (!Number.isSafeInteger(after) || after < 0)) ||
      (before != null && (!Number.isSafeInteger(before) || before < 0)) ||
      args.filters || args.equalityType ||
      (args.sort && (args.sort.field !== "rating" || args.sort.order !== "desc"))) {
    throw new GraphQLError("Invalid rankings page", { extensions: { code: "BAD_USER_INPUT" } });
  }

  const total = Math.min(await VideoModel.countDocuments().maxTimeMS(1500), maxRankedVideos);
  const start = Math.min(total, after + 1);
  const end = Math.max(start, Math.min(total, before ?? total));
  const offset = args.last == null ? start : Math.max(start, end - size);
  const limit = Math.min(size, end - offset);
  const videos = limit > 0
    ? await VideoModel.find().sort({ rating: -1, _id: 1 }).skip(offset).limit(limit).maxTimeMS(1500)
    : [];
  return connectionFromArraySlice(videos, { ...args, first: args.last == null ? size : undefined }, {
    sliceStart: offset, arrayLength: total,
  });
}

export const publicBrowseSchema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: "Query",
    fields: {
      videos: { type: new GraphQLNonNull(connectionType), args: rankingArgs, resolve: rankings },
      videoCount: {
        type: GraphQLInt,
        resolve: async () => Math.min(await VideoModel.countDocuments().maxTimeMS(1500), maxRankedVideos),
      },
    },
  }),
});

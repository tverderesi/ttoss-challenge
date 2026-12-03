import { useMutation, useLazyLoadQuery, useQueryLoader } from "react-relay";
import { VideoCard } from "@/components/logic/VideoCard";
import { twoRandomVideosQuery, videosQuery } from "../../graphql/queries/Videos";
import { AppContext } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import { VideosRandomQuery } from "@/graphql/queries/__generated__/VideosRandomQuery.graphql";
import { useContext } from "react";
import { rateVideosMutation } from "@/graphql/mutations/Videos";

export function RateVideos({ canVote }: { canVote: boolean }) {
  const { twoRandomVideos } = useLazyLoadQuery<VideosRandomQuery>(twoRandomVideosQuery, {}, { fetchPolicy: "network-only" });
  const [_, loadRandomVideosQuery] = useQueryLoader(twoRandomVideosQuery);
  const [__, loadRankedQuery] = useQueryLoader(videosQuery);
  const { pagination, dispatch } = useContext(AppContext);
  const [commit] = useMutation(rateVideosMutation);
  const videos = [twoRandomVideos?.videoA, twoRandomVideos?.videoB].filter((video) => video != null);
  const canVoteOnPair = canVote && videos.length === 2;

  return (
    <div className="gap-8 flex-col flex pt-20 min-h-screen w-full">
      <div className="flex md:flex-row flex-col justify-between items-center gap-y-4 w-full">
        <h1 className="text-4xl font-semibold text-secondary">{canVote ? "Rate Videos" : "Browse Videos"}</h1>
        {canVoteOnPair && (
        <Button
          variant="secondary"
          className="font-semibold shadow ml-0"
          onClick={async () =>
            commit({
              variables: {
                input: {
                  videoAGlobalId: twoRandomVideos?.videoA?.id,
                  videoBGlobalId: twoRandomVideos?.videoB?.id,
                  winner: "DRAW",
                },
              },
              onCompleted() {
                loadRandomVideosQuery({}, { fetchPolicy: "network-only" });
                dispatch({ type: "SET_PAGE", payload: 1 });
                loadRankedQuery({ sort: { field: "rating", order: "desc" }, first: pagination }, { fetchPolicy: "network-only" });
              },
            })
          }
        >
          😑 It's a draw.
        </Button>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 w-full min-h-[75vh]  justify-items-center gap-8">
        {videos.length === 0 && <p className="text-secondary">No videos are available yet.</p>}
        {videos.map((video, position) => (
          <VideoCard
            key={video?.id ?? position}
            video={video}
            canVote={canVoteOnPair}
            commit={commit}
            videoData={twoRandomVideos}
            loadQuery={loadRandomVideosQuery}
            loadRankedQuery={loadRankedQuery}
          />
        ))}
      </div>
    </div>
  );
}

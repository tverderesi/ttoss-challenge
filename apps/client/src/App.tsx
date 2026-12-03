import { Navbar } from "./components/ui/navbar";
import { useQueryLoader } from "react-relay";
import { RateVideos } from "@/components/logic/RateVideos";
import { Suspense, useContext, useEffect } from "react";
import { VideoRanking } from "@/components/logic/Ranking";
import { videosQuery } from "@/graphql/queries/Videos";
import { NewVideoForm } from "@/components/logic/NewVideoForm";
import { RateVideosSkeleton } from "@/components/ui/rate-videos-skeleton";
import { AppContext } from "./context/AppContext";
import { RankingSkeleton } from "./components/ui/ranking-skeleton";
import { useVideoAccess } from "./lib/useVideoAccess";

const App: React.FC = () => {
  const { pagination } = useContext(AppContext);
  const videoAccess = useVideoAccess();
  const canWrite = videoAccess === "writable";
  const [preloadedRankingVideosQuery, loadRankingVideosQuery, disposeRankingVideosQuery] = useQueryLoader(videosQuery);
  useEffect(() => {
    loadRankingVideosQuery({ first: pagination, sort: { field: "rating", order: "desc" } }, { fetchPolicy: "store-or-network" });
  }, [pagination]);
  return (
    <div className="min-h-screen">
      <Navbar />
      <div className="flex flex-col items-center justify-start gap-4 relative pt-20 px-8 ">
        <main className="flex flex-col items-center justify-start gap-16 w-full">
          {videoAccess === "read-only" && (
            <p role="status" className="w-full rounded-md border p-4">Video Battle is read-only. You can browse videos and rankings; voting and uploads are paused.</p>
          )}
          {videoAccess === "unavailable" && (
            <p role="status" className="w-full rounded-md border p-4">Voting and uploads are unavailable while the video service cannot confirm access.</p>
          )}
          <Suspense fallback={<RateVideosSkeleton />}>
            <RateVideos canVote={canWrite} />
          </Suspense>
          {canWrite && (
            <NewVideoForm loadRankingVideosQuery={loadRankingVideosQuery} disposeRankingVideosQuery={disposeRankingVideosQuery} />
          )}
          {preloadedRankingVideosQuery ? (
            <VideoRanking
              preloadedQuery={preloadedRankingVideosQuery}
              loadQuery={loadRankingVideosQuery}
              disposeQuery={disposeRankingVideosQuery}
            />
          ) : (
            <RankingSkeleton />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;

import { Navbar } from "./components/ui/navbar";
import { useQueryLoader } from "react-relay";
import { Suspense, useContext, useEffect } from "react";
import { VideoRanking } from "@/components/logic/Ranking";
import { videosQuery } from "@/graphql/queries/Videos";
import { AppContext } from "./context/AppContext";
import { RankingSkeleton } from "./components/ui/ranking-skeleton";

const App: React.FC = () => {
  const { pagination } = useContext(AppContext);
  const [preloadedRankingVideosQuery, loadRankingVideosQuery, disposeRankingVideosQuery] = useQueryLoader(videosQuery);
  useEffect(() => {
    loadRankingVideosQuery({ first: pagination, sort: { field: "rating", order: "desc" } }, { fetchPolicy: "store-or-network" });
  }, [pagination]);
  return (
    <div className="min-h-screen">
      <Navbar />
      <div className="flex flex-col items-center justify-start gap-4 relative pt-0 px-8 ">
        <main className="flex flex-col items-center justify-start gap-16 w-full">
          <p className="pt-24 w-full text-center" role="status">
            Browse the rankings. Submissions and voting are temporarily paused.
          </p>
          {preloadedRankingVideosQuery ? (
            <Suspense fallback={<RankingSkeleton />}>
              <VideoRanking
                preloadedQuery={preloadedRankingVideosQuery}
                loadQuery={loadRankingVideosQuery}
                disposeQuery={disposeRankingVideosQuery}
              />
            </Suspense>
          ) : (
            <RankingSkeleton />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;

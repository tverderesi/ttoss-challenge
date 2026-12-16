import { updateEloRating } from "@/util/updateEloRating";
describe("updateEloRating", () => {
  it("should return the correct new ratings for the videos for a winning outcome", () => {
    const videoA = 1200;
    const videoB = 1000;
    const outcome = "WIN";

    const result = updateEloRating(videoA, videoB, outcome);

    expect(result.newRatingA).toBeGreaterThan(videoA);
    expect(result.newRatingB).toBeLessThan(videoB);
  });
  it("should return the correct new ratings for the videos for a losing outcome", () => {
    const videoA = 1200;
    const videoB = 1000;
    const outcome = "LOSE";

    const result = updateEloRating(videoA, videoB, outcome);

    expect(result.newRatingA).toBeLessThan(videoA);
    expect(result.newRatingB).toBeGreaterThan(videoB);
  });
  it("should return the correct new ratings for the videos for a draw outcome", () => {
    const videoA = 1200;
    const videoB = 1000;
    const outcome = "DRAW";

    const result = updateEloRating(videoA, videoB, outcome);

    expect(result.newRatingA).toBeCloseTo(1192);
    expect(result.newRatingB).toBeCloseTo(1008);
  });
});

import { createYouTubeLookup } from "@/features/videos/infrastructure/youtube-lookup";
import { videoIdSchema } from "@/features/videos/domain/youtube-video";

describe("YouTube availability adapter", () => {
  const id = videoIdSchema.parse("abcDEF012_-");
  const status = { privacyStatus: "public", uploadStatus: "processed", embeddable: true };

  it("queries only the official provider for the normalized ID", async () => {
    const request = jest.fn(async (_url: URL, _init: RequestInit) =>
      Response.json({ items: [{ id, status }] }));
    const lookup = createYouTubeLookup("unit-test-key", request);
    await expect(lookup(id)).resolves.toBe(true);
    const [endpoint, requestInit] = request.mock.calls[0];
    expect(endpoint.origin).toBe("https://www.googleapis.com");
    expect(endpoint.searchParams.get("id")).toBe(id);
    expect(requestInit.redirect).toBe("error");
  });

  it("rejects non-public, unprocessed or non-embeddable videos", async () => {
    for (const invalidStatus of [
      { ...status, privacyStatus: "unlisted" },
      { ...status, uploadStatus: "uploaded" },
      { ...status, embeddable: false },
    ]) {
      const lookup = createYouTubeLookup("unit-test-key", async () =>
        Response.json({ items: [{ id, status: invalidStatus }] }));
      await expect(lookup(id)).resolves.toBe(false);
    }
  });

  it("fails closed when the service response is unusable", async () => {
    const lookup = createYouTubeLookup("unit-test-key", async () => Response.json({}, { status: 429 }));
    await expect(lookup(id)).rejects.toThrow("YouTube lookup unavailable");
  });
});

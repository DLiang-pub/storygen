export const pictureBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6nQAAAABJRU5ErkJggg==", "base64");
export const audioBytes = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(125, 1)]);
export const image = `data:image/png;base64,${pictureBytes.toString("base64")}`;
export function bookFixture(id = "book-backup-1", now = Date.now()) {
  return { version: 1, id, storyMode: "sam-adventure", title: "Sam and the Empty Boat", creationId: "", creationType: "NONE",
    creationName: "", drawingSummary: "", physicalFeatures: [], drawingHint: "", drawingDataUrl: "", artToken: "secret-art-pass",
    narrationToken: "secret-narration-pass", pageOneAnchorToken: "secret-anchor", vehicleStateToken: "secret-states",
    interests: [], scenario: "ocean", worldId: "ocean", worldName: "Tideglass Bay", badGuy: null, intensity: "ADVENTURE", readingLevel: "age-6",
    narrationGuide: "Warm, quiet reading.", scenePlanVersion: 1, vehicleStatesRequired: false,
    ledgerSummary: "Sam brought a deserted boat back to the sunny beach.", lastPage: 3, expiresAt: now - 10, updatedAt: now, archivedAt: now,
    returnAdventure: { id: "older-boat", title: "The First Boat", worldId: "ocean", summary: "Sam visited the boat at the sunny beach." },
    pages: Array.from({ length: 9 }, (_, index) => ({ title: `Boat page ${index + 1}`, text: "Sam watched the boat float toward the sunny beach.", alt: "Sam beside the boat.", image, illustrationStatus: "ready", mood: "curious", narrationDirection: "With quiet wonder." })) };
}
export function manifestFixture(id = "book-backup-1", now = Date.now()) {
  return { version: 1, story: bookFixture(id, now), favorite: { value: true, updatedAt: now }, feedback: { choice: "loved", updatedAt: now },
    media: [...Array.from({ length: 9 }, (_, index) => ({ name: `image-${index + 1}`, contentType: "image/png", byteLength: pictureBytes.length })),
      { name: "audio-1", contentType: "audio/mpeg", byteLength: audioBytes.length, createdAt: now }] };
}

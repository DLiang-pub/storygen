# Public image review — 1 December 2026

## Corrections

- `public/story/page-2-v2.webp`: replaced the awkward seat with a proper open-top rocket car. Sam sits low in its driver’s seat, with both hands on a visible steering wheel, driving toward the portal. His legs fit naturally inside the footwell.
- `public/story/assets/style/style-anchor.webp`: replaced the duplicate faulty image with the corrected page 2, so new artwork does not inherit the bad reference.
- `public/story/page-8-v2.webp`: removed the disconnected pointing hand entering the lower-left corner and restored the bridge masonry behind it.
- `docs/media/reader.jpg`: captured again from the running app after the source illustration was corrected. The screenshot was not painted or composited.

## Review scope

The earlier review covered 98 raster files using contact sheets, with all nine sample story illustrations, Sam's reference sheet, the README hero, and the social image inspected at full size. Initial corrections removed an extra leg and a disconnected hand. Follow-up feedback identified unnatural seat geometry on page 2, so the car and driving pose were redrawn. The remaining scenic and fantasy-character references showed no other obvious defect at the reviewed scale. This is a visual review, not a claim that generated artwork can be proven flawless.

Inspected both accepted edits again in the actual reader. Original private-family images were not used. Both corrected story pages retain the 1536 × 1024 landscape format. Their final encoded WebP files contain no embedded EXIF, XMP or IPTC data. The style reference is byte-identical to corrected page 2.

## Editing method and accepted prompts

Page 8 was edited with the built-in image generation tool, then encoded to WebP. The final page-2 redraw used the configured OpenAI API through StoryGen’s existing recoverable renderer: `gpt-image-2.6-sunburst`, high quality, medium complexity, 1536 × 1024 WebP at 95 compression. The image job was acknowledged once and its result saved successfully. Direct image-edit requests had disconnected without returning an image. The earlier page-2 correction was replaced because its raised cockpit rim looked like a sofa. The final driving pose was inspected at full size and in the reader.

### Page 2

> Edit this illustration: Sam must be actively DRIVING a believable small open-top red rocket car toward the portal, not sitting in a sofa joined to a car. Rebuild the cockpit and his pose. Turn the car to point toward the blue-and-gold portal on the right. Give the car one low cockpit opening within its body, a small low driver's seat inside, a low blue windshield ahead of Sam, and a visible round steering wheel. Show Sam in three-quarter profile looking forward with BOTH hands naturally gripping the steering wheel. He sits low with his hips, two bent legs and feet within the car's footwell, naturally occluded where appropriate. Remove the huge red circular rim and wraparound sofa back completely. No furniture, no armrests, no seat outside the car, no extra limbs. Retain his face, dark skin, curls, teal glasses, striped shirt and denim overalls. Preserve the playful red rocket design, yellow fins, black wheels, one headlight and side brick compartment, allowing enough room inside for a driver. Keep the original bedroom, toys, floating crayons, glowing portal, watercolor/colored-pencil style, warm lighting and 1536x1024 landscape framing. No text. The vehicle geometry and driving posture must look convincing and coherent.

### Page 8

> Use case: precise-object-edit. Image 1 is the edit target, a children's storybook illustration. Remove the disconnected human pointing hand and forearm entering the LOWER LEFT corner. Reconstruct only that lower-left area with the existing multicolored brick bridge wall and natural background, matching perspective, golden lighting, watercolor and colored-pencil texture. Preserve every existing character and their correct anatomy, including Sam driving the red rocket car with two hands, the toy bear, dinosaur, rabbit and purple companion in cars. Preserve the golden brick and sparkle, car designs, intact bridge, skyline, pennants, original palette and landscape composition. Do not change the rest of the illustration or introduce any new objects, characters, hands, text or watermark. High-quality seamless localized correction.

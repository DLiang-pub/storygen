export function storyDesignFixture() {
  return {
    version: 1,
    ideas: [
      { premise: "Sam enters a pebble-skipping contest with a wonderfully bad stone.", storyType: "playful contest", payoff: "His wobbly stone makes the funniest splash and starts a new game." },
      { premise: "Sam follows a strange tapping sound beneath a quiet wooden pier.", storyType: "small mystery", payoff: "A busy crab reveals what has been knocking against the posts." },
      { premise: "Sam tries to deliver a picnic before a playful breeze carries it away.", storyType: "comic adventure", payoff: "He turns the picnic blanket into a shelter for everyone." },
    ],
    chosenIdea: 0,
    developments: [
      "Sam chooses a lumpy stone while his new friend picks a flat one.",
      "His first throw makes a large splash that surprises them both.",
      "They invent a splash game that makes good use of Sam's unusual stone.",
    ],
    setting: {
      kind: "original",
      name: "Pebble Pocket Beach",
      description: "A small sheltered beach with smooth stones, a wooden pier, and a grassy picnic bank.",
      palette: "pebble grey, sea blue, warm sandy gold",
      locations: [
        { name: "The pebble shore", description: "A shallow strip of water beside a bank of rounded stones." },
        { name: "The grassy bank", description: "A sunny patch of grass safely above the waterline." },
      ],
    },
    cast: [{ name: "Miri", role: "friend", appearance: "A small otter with a pale chin and a red woven satchel.", personality: "Competitive at first, then delighted by unexpected silly games." }],
  };
}

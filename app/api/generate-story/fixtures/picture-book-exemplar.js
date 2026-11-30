export const PICTURE_BOOK_EXEMPLAR = {
  title: "Mara and the Lantern Egg",
  pages: [
    {
      pageNumber: 1,
      title: "Before Moonrise",
      text: `Mara tightened the last paper panel around her Moon Lantern while Copperwing balanced on the worktable. The little bird’s coiled copper tail held warmth whenever Mara wound it, though tonight its amber light barely reached the window. “I want to hang this on Glasshill before the moon rises,” Mara said. “Then Grandmother can find the orchard path home.” She lifted the lantern. Copperwing tucked close, and together they cupped its pale glow between their hands and wings.`,
    },
    {
      pageNumber: 2,
      title: "The Orchard Door",
      text: `Because the lantern had to reach Glasshill, Mara carried it into the moon garden, with Copperwing riding on her shoulder. At the oldest pear tree, a seam of silver light opened between the roots. Beyond it, a path climbed through an orchard where every leaf held a tiny reflection of the sky. Mara stepped across. The air tasted cool and sweet. Copperwing spread both brass wings, and the lantern drew a bright ribbon along the path ahead.`,
    },
    {
      pageNumber: 3,
      title: "Frost Among Stars",
      text: `The orchard made room for them. Star-shaped pears drifted from branch to branch, and glass beetles carried beads of dew like lanterns of their own. Then Mara found a whole row of dark fruit, stiff beneath a skin of frost. Near a fallen bundle of nest twigs, four black claw marks scored the white ground. Copperwing tilted its head. Far above, the path to Glasshill vanished into a bank of ash-colored cloud, although the rest of the sky was clear.`,
    },
    {
      pageNumber: 4,
      title: "The Ash Dragon",
      text: `The Ash Dragon dropped from the cloud and filled the path from hedge to hedge. Its wings shut out Glasshill. Before Mara could step aside, it lifted the Moon Lantern by its handle and backed toward the stone stair. A thin piece of pale eggshell was caught between the scales of one foreleg. “Mine,” the dragon said. Smoke curled around the stolen light. Copperwing raised its brass wings, but the dragon lowered its head and barred every way past.`,
    },
    {
      pageNumber: 5,
      title: "The Obvious Chase",
      text: `Mara ran. Copperwing flew straight for the lantern handle while Mara reached from below. The Ash Dragon climbed faster, dragging the light into the ash cloud. Mara caught the handle for one breath, but her weight pulled a paper panel loose. The lantern dimmed, and the silver path beneath them faded to a thread. The dragon carried it through a high cave opening. A stone door began to close behind its tail, leaving Mara farther from Glasshill and almost out of time.`,
    },
    {
      pageNumber: 6,
      title: "Nothing Left to Hold",
      text: `Mara pushed through the narrowing cave door. The Ash Dragon opened its wings, and hot wind swept the floor away beneath her shoes. She caught a hanging root with both hands. Her arms shook. Breath stayed high in her throat, too small to call Copperwing’s name. For one terrible moment she nearly released the root just to stop the strain. Below, the orchard lights looked like grains of salt. Above, the Moon Lantern disappeared into darkness, and the last fibers under Mara’s fingers began to tear.`,
    },
    {
      pageNumber: 7,
      title: "What the Frost Meant",
      text: `Copperwing pressed against Mara’s wrist. Its coiled copper tail had warmed her sleeve. Mara saw the black claw marks again in her mind: not beside a treasure pile, but beside fallen nest twigs locked in frost. She wound the tail with one trembling hand. Heat spread through the root, making it supple enough to hold. Then she climbed toward the dragon instead of away from it, carrying Copperwing’s warmth openly. Each reach cost courage, but this time she was following the clue rather than the lantern.`,
    },
    {
      pageNumber: 8,
      title: "The Lantern Egg",
      text: `Inside the cave, the Ash Dragon curled around an ice-pale egg. The missing piece of shell matched the fragment between its scales. Deep scratches covered the frozen nest where its claws had tried to lift it. The dragon pressed Mara’s torn lantern against the egg. “Cold,” it said. Copperwing settled beside the shell and unwound the stored warmth from its tail. Color returned beneath the ice. The dragon lowered its wings, repaired the lantern panel with one careful claw, and carried them all toward Glasshill.`,
    },
    {
      pageNumber: 9,
      title: "A Wider Light",
      text: `Mara hung the Moon Lantern on Glasshill just before the moon cleared the pear trees. Its light reached the orchard gate, and Grandmother followed the shining path home. Beside it, the dragon’s egg glowed with a softer light of its own. Later, at the worktable, Mara and Copperwing cupped the lantern between their hands and wings exactly as before, except a warm crescent of eggshell now rested inside their circle. Looking closely can show what grabbing cannot.`,
    },
  ],
};

export const PICTURE_BOOK_EXEMPLAR_TEXT = [
  PICTURE_BOOK_EXEMPLAR.title,
  ...PICTURE_BOOK_EXEMPLAR.pages.map((page) => (
    `Page ${page.pageNumber} — ${page.title}\n${page.text}`
  )),
].join("\n\n");

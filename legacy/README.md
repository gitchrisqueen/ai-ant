# The 2009 source

This is the old program: a Java applet from 2009, the first AI_ANT. It is kept to read.

- It is not built or tested here.
- It does not affect the simulation.
- It does not compile as it is, because many of its classes are missing.
- The licence is the repository's [MIT licence](../LICENSE).

[What the 2009 program did](../docs/2009-behaviour.md) describes what these files show.

## What is here

12 Java files in `src/AI/`. They are unchanged, including the misspelled names and the Windows line endings, with one
exception. The code that runs and draws the animation in `Driver.java` follows an example that was published in the
1990s, and its licence is not known. So the bodies of `run`, `update` and `paint` and the comments that came with them
are out. A note stands in the place of each body.

## What was left out

- 17 source files whose readable source was not recovered: `Action`, `Collidable`, `CollisionArea`, `Display`,
  `DisplayImages`, `DNA`, `Explore`, `Fight`, `Food`, `Goal`, `GoAwayFromEnemy`, `GoTowardEnemy`, `Phenotype`,
  `RespondToDanger`, `Utils/CombinationGenerator`, `Utils/PermutationGenerator` and `Utils/Utils`.
- Images, third-party libraries, compiled classes, build files, editor settings and keys.

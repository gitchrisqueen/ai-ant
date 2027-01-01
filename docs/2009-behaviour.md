# What the 2009 program did

AI_ANT began in 2009 as a Java applet. This page says what its source shows. The files are in
[`legacy/`](../legacy/README.md).

**The simulation in this repository does not repeat this behaviour.** It follows [its own specification](contract.md).
An exact replay of the 2009 program is not planned, because parts of its source were not recovered. See [issue 12](https://github.com/gitchrisqueen/ai-ant/issues/12).

Only part of the source is here, so this page is not the whole program. See
[What the source does not show](#what-the-source-does-not-show).

File names below are in `legacy/src/AI/`.

## Start

| Rule | Where |
|---|---|
| It aims at 50 frames a second, one step of the world per frame | `Driver.init`, and the note that stands in `Driver.run` |
| It starts with 5 pieces of food | `Driver.init`, `Driver.addFood` |
| There is one ant hill for each choice of the colour gene | `Driver.creatAntHills` |
| A hill starts with health 20. It is drawn 20 wide, and its collision size is 40 | `Driver.creatAntHills`, `AntHill.getItemSize` |
| A hill gets a random spot around the centre. It picks again if another hill is less than 40 away | `Driver.createAntHill` |
| 100 ants are made, each in the hill of its colour | `Driver.createAnts` |
| An ant starts at its hill with health 10 and sensing range 100 | `Driver.createAnts` |
| Start directions step by 15 degrees from one ant to the next: 0, 15, 30 and so on | `Driver.createAnts` |
| After each ant it changes the genes with `DNA.deviateStrand`, and resets them when that returns false | `Driver.createAnts` |
| Random numbers in these files come from one generator with seed 1155 | `AIConstatns.randomness` |
| Before the animation starts, the world is stepped until collision checks have begun | `Driver.start` |

## An ant's turn

- A living ant adds 1 to its life span. A dead ant does nothing. (`Ant.simulate`)
- It tries its actions in its own order. It stops after the first action that is not complete. (`Ant.simulate`)
- Then it always moves by its speed in the direction it faces. Each axis step is cut to a whole number. (`Ant.move`,
  `Ant.moveAngle`)
- It cannot leave the screen. At a low edge, 5 or less, it is put at 6. At a high edge, within 10 of the width or
  height, it is put 11 inside. (`Ant.setXPos`, `Ant.setYPos`)
- At an edge it turns by 180 degrees plus a random 0 to 180. (`Ant.setRandomOppositeDirection`)
- An ant is alive while its health is above 0. It is hungry while its health is below 20. (`Ant.isAlive`,
  `Ant.isHungary`)

## Actions

The source of two actions is here.

| Action | Can run when | Does | Complete when | Where |
|---|---|---|---|---|
| Go toward food | The colony knows live food within sensing range | Faces the closest | It is within (ant size + 10) / 2, in whole numbers, or the action cannot run | `GoTowardFood` |
| Follow the nearest ant | The colony has more than 1 ant | Faces the nearest ant of the colony | It is within sensing range, or the action cannot run | `FollolwNearestAnt` |

## Collisions

When an ant collides with something, it goes through its responses in its own order. It stops if a response does not
allow another. (`Ant.doCollisionResponse`) The three responses below all allow another.

| Response | Runs when an ant touches | Does | Where |
|---|---|---|---|
| Find food | Food | Tells the colony about that piece of food | `FindFood.respond` |
| Eat food | Food, while hungry | Adds what the bite gives to its health | `EatFood.respond` |
| Push food | Food | Turns to its hill and tries to move the food closer to it | `PushFoodTowardColony.respond` |

Pushing works like this (`PushFoodTowardColony.respond`, `Ant.anticipateMove`):

1. The distance is twice the food's size plus the ant's speed, but no more than the ant's distance to its hill.
2. The ant turns to face its hill.
3. The new spot is measured from the ant, not from the food.
4. The food moves there only if that spot is closer to the hill than the food is now.

## Colonies

- A colony remembers food and enemies. It keeps the objects, not the places, and each one once.
  (`AntHill.addFoodLocation`, `AntHill.addEnemy`)
- An ant that is attacked loses health, and its colony learns the attacker as an enemy. A colony never lists its own
  ant as an enemy. (`Ant.attackedBy`, `AntHill.addEnemy`)
- On its turn, a living hill forgets enemies and food that are no longer alive. (`AntHill.paint`, `AntHill.simulate`)
- Food that touches a hill adds its health to the hill. The hill then calls `Food.newPea` on that food.
  (`AntHill.colided`)

## What it draws

- A female ant is drawn darker than a male. (`AntDisplayableObject.paint`)
- An ant that was hurt flashes yellow. (`AntDisplayableObject.injure`, `AntDisplayableObject.paint`)
- A hill that got food shows its health for a while. (`AntHill.colided`, `AntHill.paint`)
- The frame number is in the top left. (`Driver.paintFrame`)

## Bugs you can see in the source

- **Dead ants stay in their colony.** The parameter of `AntHill.removeAnts` has the same name as the colony's ant
  list. So the method empties the list of ants to remove, and the colony's list keeps them. Dead ants still count in
  `AntHill.getAntCount` and `AntHill.getNearestAntLocation`.
- **Degrees are used as radians.** `Ant.anticipateMove` passes an angle in degrees to `cos` and `sin`. So a push does
  not reliably aim at the hill.
- **All ants share one `Ant` object.** `AntDisplayableObject.getAnt` loads one ant's genes into it each time. A call
  that looks at another ant can therefore change which ant is loaded.

## What the source does not show

The missing classes hold these, so this page does not describe them:

- the genes, their choices, and the order of each ant's actions and responses
- the other actions, such as exploring and going toward an enemy
- fighting and the reaction to danger
- how food behaves
- the size of the screen, the order of a frame and how collisions are found

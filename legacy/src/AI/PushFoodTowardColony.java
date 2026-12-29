package AI;

import java.awt.Point;

import AI.Utils.Utils;

public class PushFoodTowardColony extends Response {

	public PushFoodTowardColony() {
	}

	@Override
	public void respond() {
		if (doable()) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			Point antColonyLocation = ant.getAnt().getColonyLocation();
			// Dont move food farther from ant Hill or past distance of antHill
			double moveDistance = Math.min(collidedWith().getItemSize() * 2
					+ ant.getAnt().getSpeed(), Utils.instance().getDistance(
					ant.getItemLocation(), antColonyLocation));
			ant.getAnt().setDirection(antColonyLocation);
			Point potentialLocation = ant.getAnt().anticipateMove(moveDistance);
			double currentFoodDistance = Utils.instance().getDistance(
					antColonyLocation, collidedWith().getItemLocation());
			double potentialFoodDistance = Utils.instance().getDistance(
					antColonyLocation, potentialLocation);
			if (potentialFoodDistance < currentFoodDistance) {
				((Food) collidedWith()).setPeaLocation(potentialLocation);
			}
		}
	}

	@Override
	public boolean doable() {
		// If doer is an ant and it collided with Food
		return (doer().getType().equals(CollidableType.Ant) && collidedWith()
				.getType().equals(CollidableType.Food));
	}

	@Override
	public boolean anotherResponseAllowed() {
		return true;
	}

}

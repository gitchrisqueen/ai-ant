package AI;

import AI.Utils.Utils;

public class GoTowardFood extends Action {

	public GoTowardFood() {
	}

	@Override
	public void performAction() {
		AntDisplayableObject ant = ((AntDisplayableObject) doer());
		if (doable()) {
			ant.getAnt().setDirection(ant.getAnt().getClosestFoodLocation());
		}
	}

	private boolean closeToFood(AntDisplayableObject ant) {
		double distance = Utils.instance().getDistance(ant.getItemLocation(),
				ant.getAnt().getClosestFoodLocation());
		double maxDist = (ant.getItemSize() + 10) / 2;
		return distance <= maxDist;
	}

	@Override
	public boolean doable() {
		boolean doable = false;
		// Doable if the doer is an ant and its colony knows location of food
		// that is within the ants sensing range
		if (doer().getType().equals(CollidableType.Ant)) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			if (ant.getAnt().getColony().getFoodLocationsCount() > 0) {
				double distance = Utils.instance().getDistance(
						ant.getAnt().getColony().getClosestFoodLocation(
								ant.getItemLocation()).getItemLocation(),
						ant.getAnt().getLocation());
				doable = (distance <= ant.getAnt().getSensingRange());
			}
		}
		return doable;
	}

	@Override
	public boolean actionCompleted() {
		if (doable()) {
			// Complete if i'm close to food
			return closeToFood((AntDisplayableObject) doer());
		} else {
			// Complete if I cant do action
			return true;
		}
	}

}

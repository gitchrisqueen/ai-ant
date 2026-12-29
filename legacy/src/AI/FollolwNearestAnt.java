package AI;

import java.awt.Point;

import AI.Utils.Utils;

public class FollolwNearestAnt extends Action {

	public FollolwNearestAnt() {
	}

	@Override
	public void performAction() {
		if (doable()) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			ant.getAnt().setDirection(
					ant.getAnt().getColony().getNearestAntLocation(ant));
		}
	}

	@Override
	public boolean doable() {
		boolean doable = false;
		// If doer is ant and its colony's ant count is greater than 1
		if (doer().getType().equals(CollidableType.Ant)) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			doable = (ant.getAnt().getColony().getAntCount() > 1);
		}
		return doable;
	}

	@Override
	public boolean actionCompleted() {
		if (doable()) {
			// Complete if doer is within sensing range of nearest ant
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			Point nearestAntLocation = ant.getAnt().getColony()
					.getNearestAntLocation(ant);
			return (Utils.instance().getDistance(ant.getItemLocation(),
					nearestAntLocation) <= ant.getAnt().getSensingRange());
		} else {
			// Complete if I cant do action
			return true;
		}
	}
}

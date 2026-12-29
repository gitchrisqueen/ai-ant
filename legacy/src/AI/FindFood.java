package AI;

public class FindFood extends Response {

	public FindFood() {
	}

	@Override
	public boolean doable() {
		// Doable if the doer is and ant object and collided with food
		return (doer().getType().equals(CollidableType.Ant) && collidedWith()
				.getType().equals(CollidableType.Food));
	}

	@Override
	public void respond() {
		if (doable()) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			ant.getAnt().getColony().addFoodLocation(collidedWith());
		}
	}

	@Override
	public boolean anotherResponseAllowed() {
		return true;
	}
}
